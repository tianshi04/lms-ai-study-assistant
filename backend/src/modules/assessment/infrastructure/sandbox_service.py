import ast
import asyncio
import os
import secrets
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from typing import Any

from src.modules.assessment.domain import (
    DEFAULT_PASSING_THRESHOLD_PERCENT,
    DEFAULT_SANDBOX_TIMEOUT_SECONDS,
    MAX_SANDBOX_ERROR_DETAIL_CHARS,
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
    randomized per-run pass sentinels, and optional hardened Docker container isolation.
    """

    def __init__(
        self,
        timeout_seconds: float = DEFAULT_SANDBOX_TIMEOUT_SECONDS,
        use_docker: bool | None = None,
    ) -> None:
        self.timeout_seconds = timeout_seconds
        self.use_docker = (
            settings.SANDBOX_USE_DOCKER if use_docker is None else use_docker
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
            user_code_path = os.path.join(sandbox_dir, "user_code.py")
            harness_path = os.path.join(sandbox_dir, "harness.py")

            container_user_path = (
                "/sandbox/user_code.py" if self.use_docker else user_code_path
            )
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
with open({container_user_path!r}, "r", encoding="utf-8") as _f:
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

            def _write_files(
                u_path: str = user_code_path,
                u_src: str = source_code,
                h_path: str = harness_path,
                h_src: str = harness_script,
            ) -> None:
                with open(u_path, "w", encoding="utf-8") as uf:
                    uf.write(u_src)
                with open(h_path, "w", encoding="utf-8") as hf:
                    hf.write(h_src)

            await asyncio.to_thread(_write_files)

            stdin_bytes = input_val.encode("utf-8") if input_val else None
            container_name = f"lms-sbx-{secrets.token_hex(8)}"

            def _run_sandbox(
                h_path: str = harness_path,
                s_dir: str = sandbox_dir,
                c_name: str = container_name,
                stdin_data: bytes | None = stdin_bytes,
            ) -> subprocess.CompletedProcess[bytes]:
                if self.use_docker:
                    cmd = [
                        "docker",
                        "run",
                        "--rm",
                        "-i",
                        "--name",
                        c_name,
                        "--network=none",
                        "--memory=256m",
                        "--cpus=0.5",
                        "--pids-limit=64",
                        "--read-only",
                        "--user",
                        "65534:65534",
                        "--cap-drop=ALL",
                        "--security-opt=no-new-privileges",
                        "--tmpfs",
                        "/tmp:rw,noexec,nosuid,size=16m",
                        "-v",
                        f"{s_dir}:/sandbox:ro",
                        settings.SANDBOX_DOCKER_IMAGE,
                        "python",
                        "/sandbox/harness.py",
                    ]
                    try:
                        return subprocess.run(
                            cmd,
                            input=stdin_data,
                            capture_output=True,
                            timeout=self.timeout_seconds,
                            check=False,
                        )
                    except subprocess.TimeoutExpired:
                        subprocess.run(
                            ["docker", "rm", "-f", c_name],
                            capture_output=True,
                            timeout=5,
                            check=False,
                        )
                        raise
                return subprocess.run(
                    [sys.executable, h_path],
                    input=stdin_data,
                    capture_output=True,
                    timeout=self.timeout_seconds,
                    env=clean_env,
                    check=False,
                )

            try:
                completed = await asyncio.to_thread(_run_sandbox)
                out_text = completed.stdout.decode("utf-8", errors="replace").strip()
                err_text = _sanitize_sandbox_output(
                    completed.stderr.decode("utf-8", errors="replace").strip(),
                    sandbox_dir,
                )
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
        passed = score_percent >= DEFAULT_PASSING_THRESHOLD_PERCENT

        return SandboxResult(
            score_percent=score_percent,
            passed=passed,
            total_test_cases=total_count,
            passed_test_cases=passed_count,
            test_logs="\n".join(log_lines),
        )
