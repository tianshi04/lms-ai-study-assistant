import ast
import asyncio
import json
import os
import secrets
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from typing import Any

from src.modules.assessment.domain import (
    DEFAULT_SANDBOX_MEMORY_LIMIT_MB,
    DEFAULT_SANDBOX_TIMEOUT_SECONDS,
    MAX_SANDBOX_ERROR_DETAIL_CHARS,
    SANDBOX_QUEUE_TIMEOUT_SECONDS,
)
from src.shared.config import settings


def _sanitize_sandbox_output(text: str, sandbox_dir: str) -> str:
    """Masks host temp paths (including Windows 8.3/realpath/escaped) and truncates long output."""
    if not text:
        return ""
    sanitized = text
    candidates = {sandbox_dir, os.path.realpath(sandbox_dir)}
    for path in sorted(candidates, key=len, reverse=True):
        if not path:
            continue
        sanitized = sanitized.replace(path, "<sandbox>")
        escaped = path.replace("\\", "\\\\")
        if escaped != path:
            sanitized = sanitized.replace(escaped, "<sandbox>")
    if len(sanitized) > MAX_SANDBOX_ERROR_DETAIL_CHARS:
        sanitized = f"{sanitized[:MAX_SANDBOX_ERROR_DETAIL_CHARS]}... [truncated]"
    return sanitized


# Strict allow-list of pure algorithmic/standard library modules safe for Coding Labs
ALLOWED_MODULES: frozenset[str] = frozenset(
    {
        "abc",
        "array",
        "bisect",
        "cmath",
        "collections",
        "copy",
        "dataclasses",
        "datetime",
        "decimal",
        "enum",
        "fractions",
        "functools",
        "heapq",
        "itertools",
        "json",
        "math",
        "operator",
        "random",
        "re",
        "statistics",
        "string",
        "typing",
    }
)

FORBIDDEN_BUILTINS: frozenset[str] = frozenset(
    {
        "eval",
        "exec",
        "compile",
        "__import__",
        "open",
        "getattr",
        "setattr",
        "delattr",
        "globals",
        "locals",
        "vars",
        "dir",
        "breakpoint",
        "memoryview",
        "type",
        "help",
    }
)

FORBIDDEN_TRACEBACK_ATTRS: frozenset[str] = frozenset(
    {
        "tb_frame",
        "tb_next",
        "f_builtins",
        "f_globals",
        "f_locals",
        "f_back",
        "f_code",
        "gi_frame",
        "cr_frame",
        "ag_frame",
    }
)


def validate_code_security(source_code: str) -> tuple[bool, str]:
    """Perform AST static analysis with strict module allow-list and private/dunder attribute blocking."""
    try:
        tree = ast.parse(source_code)
    except SyntaxError:
        return True, ""  # Syntax errors will be reported cleanly by the runner

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                mod_base = alias.name.split(".")[0]
                if mod_base not in ALLOWED_MODULES:
                    return (
                        False,
                        f"Security Violation: Module import '{alias.name}' is not allowed in sandbox",
                    )
        elif isinstance(node, ast.ImportFrom):
            if not node.module or node.level > 0:
                return (
                    False,
                    "Security Violation: Relative imports are not allowed in sandbox",
                )
            mod_base = node.module.split(".")[0]
            if mod_base not in ALLOWED_MODULES:
                return (
                    False,
                    f"Security Violation: Module import '{node.module}' is not allowed in sandbox",
                )
        elif (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Name)
            and node.func.id in FORBIDDEN_BUILTINS
        ):
            return (
                False,
                f"Security Violation: Forbidden function call '{node.func.id}()'",
            )
        elif isinstance(node, ast.Attribute) and (
            node.attr.startswith("_") or node.attr in FORBIDDEN_TRACEBACK_ATTRS
        ):
            return (
                False,
                f"Security Violation: Forbidden attribute access '{node.attr}'",
            )
        elif isinstance(node, ast.Name) and node.id.startswith("__"):
            return (
                False,
                f"Security Violation: Forbidden identifier '{node.id}'",
            )

    return True, ""


@dataclass
class SandboxResult:
    score_percent: float
    passed: bool
    total_test_cases: int
    passed_test_cases: int
    test_logs: str


class PythonCodeSandboxExecutor:
    """Async Sandbox Executor for Auto-Graded Labs.

    Executes Python source code with strict AST allow-list checks, separated user/harness files,
    and randomized per-run pass sentinels. When a runner socket is configured (production),
    code only ever runs inside the network-less `sandbox` container; there is no fallback to
    local execution if that container is unavailable.
    """

    def __init__(
        self,
        timeout_seconds: float = DEFAULT_SANDBOX_TIMEOUT_SECONDS,
        socket_path: str | None = None,
    ) -> None:
        self.timeout_seconds = timeout_seconds
        self.socket_path = (
            settings.SANDBOX_SOCKET_PATH if socket_path is None else socket_path
        )

    async def _run_isolated(
        self, source_code: str, harness_script: str, stdin: str
    ) -> tuple[str, str]:
        """Runs one test case in the sandbox container and returns (stdout, stderr)."""
        if sys.platform == "win32":
            raise RuntimeError("The sandbox container is only reachable from Linux.")
        reader, writer = await asyncio.open_unix_connection(self.socket_path)
        try:
            writer.write(
                json.dumps(
                    {
                        "user_code.py": source_code,
                        "harness.py": harness_script,
                        "stdin": stdin,
                        "timeout_seconds": self.timeout_seconds,
                        "memory_limit_mb": DEFAULT_SANDBOX_MEMORY_LIMIT_MB,
                    }
                ).encode("utf-8")
            )
            writer.write_eof()
            raw = await asyncio.wait_for(
                reader.read(-1), timeout=SANDBOX_QUEUE_TIMEOUT_SECONDS
            )
        finally:
            writer.close()
        if not raw:
            raise RuntimeError("Sandbox runner returned no result.")
        result = json.loads(raw)
        if result["timed_out"]:
            raise subprocess.TimeoutExpired("sandbox", self.timeout_seconds)
        return result["stdout"], result["stderr"]

    async def _run_local(
        self,
        source_code: str,
        harness_script: str,
        stdin: str,
        sandbox_dir: str,
        env: dict[str, str],
    ) -> tuple[str, str]:
        """Development-only execution as a plain subprocess of the backend."""

        def _run() -> subprocess.CompletedProcess[bytes]:
            for name, content in (
                ("user_code.py", source_code),
                ("harness.py", harness_script),
            ):
                with open(os.path.join(sandbox_dir, name), "w", encoding="utf-8") as f:
                    f.write(content)
            return subprocess.run(
                [sys.executable, os.path.join(sandbox_dir, "harness.py")],
                input=stdin.encode("utf-8"),
                capture_output=True,
                timeout=self.timeout_seconds,
                cwd=sandbox_dir,
                env=env,
                check=False,
            )

        completed = await asyncio.to_thread(_run)
        return (
            completed.stdout.decode("utf-8", errors="replace"),
            completed.stderr.decode("utf-8", errors="replace"),
        )

    async def execute_python(
        self, source_code: str, test_cases: list[dict[str, Any]]
    ) -> SandboxResult:
        # 1. AST Security Validation
        is_safe, sec_err = validate_code_security(source_code)
        if not is_safe:
            return SandboxResult(
                score_percent=0.0,
                passed=False,
                total_test_cases=len(test_cases) or 1,
                passed_test_cases=0,
                test_logs=f"[FAIL] {sec_err}",
            )

        if not test_cases:
            test_cases = [
                {"input": "", "expected_output": "", "assertion_code": "assert True"}
            ]

        passed_count = 0
        total_count = len(test_cases)
        log_lines: list[str] = []

        # 2. Clean environment stripping host secrets (.env, DB credentials)
        clean_env = {
            "PATH": os.environ.get("PATH", ""),
            "SYSTEMROOT": os.environ.get("SYSTEMROOT", ""),
            "PYTHONPATH": "",
        }

        for idx, tc in enumerate(test_cases, start=1):
            assertion = tc.get("assertion_code", "")
            input_val = tc.get("input", "")
            expected = tc.get("expected_output", "")

            indented_assertion = (
                "\n    ".join(assertion.splitlines()) if assertion else "pass"
            )

            pass_sentinel = f"__SBX_PASS_{secrets.token_hex(16)}__"
            fail_sentinel = f"__SBX_FAIL_{secrets.token_hex(16)}__"
            err_sentinel = f"__SBX_ERR_{secrets.token_hex(16)}__"

            # Separate user_code.py from harness.py so user code cannot inspect pass_sentinel
            sandbox_dir = tempfile.mkdtemp(prefix="lms_sbx_")
            test_code_str = (
                "try:\n"
                f"    {indented_assertion}\n"
                f'    print("{pass_sentinel}")\n'
                "except AssertionError as _ae:\n"
                f'    print(f"{fail_sentinel}: {{_ae}}")\n'
                "except Exception as _ee:\n"
                f'    print(f"{err_sentinel}: {{_ee}}")\n'
            )
            harness_script = f"""
_ns = {{}}
with open("user_code.py", "r", encoding="utf-8") as _f:
    _user_src = _f.read()
try:
    exec(compile(_user_src, "solution.py", "exec"), _ns)
except Exception as _e:
    print(f"{err_sentinel}: {{_e}}")
    raise SystemExit(0)

# Test Case #{idx}
_test_code = {test_code_str!r}
exec(compile(_test_code, "test_case.py", "exec"), _ns)
"""

            try:
                if self.socket_path:
                    stdout, stderr = await self._run_isolated(
                        source_code, harness_script, input_val
                    )
                else:
                    stdout, stderr = await self._run_local(
                        source_code, harness_script, input_val, sandbox_dir, clean_env
                    )
                out_text = stdout.strip()
                err_text = _sanitize_sandbox_output(stderr.strip(), sandbox_dir)
                out_lines = [line.strip() for line in out_text.splitlines()]

                if pass_sentinel in out_lines:
                    passed_count += 1
                    log_lines.append(
                        f"[PASS] Test Case #{idx}: Passed ({assertion or 'Input test'})"
                    )
                elif any(line.startswith(fail_sentinel) for line in out_lines):
                    exp_msg = f" (Expected: {expected})" if expected != "" else ""
                    log_lines.append(
                        f"[FAIL] Test Case #{idx}: Failed ({assertion}) - Assertion Error{exp_msg}"
                    )
                elif any(line.startswith(err_sentinel) for line in out_lines):
                    err_line = next(
                        line for line in out_lines if line.startswith(err_sentinel)
                    )
                    detail = _sanitize_sandbox_output(
                        err_line.removeprefix(err_sentinel).lstrip(": "),
                        sandbox_dir,
                    )
                    log_lines.append(
                        f"[FAIL] Test Case #{idx}: Runtime Error: {detail}"
                    )
                elif err_text:
                    log_lines.append(
                        f"[FAIL] Test Case #{idx}: Syntax/Runtime Error: {err_text}"
                    )
                else:
                    log_lines.append(
                        f"[FAIL] Test Case #{idx}: No output or failed condition."
                    )
            except subprocess.TimeoutExpired:
                log_lines.append(
                    f"[TIMEOUT] Test Case #{idx}: Execution exceeded {self.timeout_seconds}s limit."
                )
            except Exception as e:  # noqa: BLE001
                safe_err = _sanitize_sandbox_output(str(e), sandbox_dir)
                log_lines.append(
                    f"[ERROR] Test Case #{idx}: Internal sandbox error: {safe_err}"
                )
            finally:
                shutil.rmtree(sandbox_dir, ignore_errors=True)

        score_percent = (
            round((passed_count / total_count) * 100.0, 2) if total_count > 0 else 0.0
        )
        passed = total_count > 0 and passed_count == total_count

        return SandboxResult(
            score_percent=score_percent,
            passed=passed,
            total_test_cases=total_count,
            passed_test_cases=passed_count,
            test_logs="\n".join(log_lines),
        )
