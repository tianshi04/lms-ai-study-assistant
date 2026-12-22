"""Isolated runner for Coding Lab submissions (entrypoint of the `sandbox` container).

Runs in a container without any network. The backend reaches it only through a Unix
socket on a shared volume, so the backend never needs access to the Docker daemon.
Standard library only: the file is started directly with `python -I sandbox_runner.py`.

Protocol: one JSON request per connection (terminated by EOF), one JSON response.
"""

import asyncio
import json
import logging
import os
import shutil
import subprocess
import sys
import tempfile
from typing import Any

logger = logging.getLogger("sandbox_runner")

SOCKET_PATH = os.environ.get("SANDBOX_SOCKET_PATH", "/run/sandbox/runner.sock")
MAX_CONCURRENT_RUNS = 2
MAX_REQUEST_BYTES = 4 * 1024 * 1024
MAX_OUTPUT_BYTES = 1024 * 1024
MAX_TIMEOUT_SECONDS = 30.0
UNPRIVILEGED_ID = 65534

# Applied inside the child before any learner code is loaded. Hard limits cannot be raised
# again by an unprivileged process.
_LAUNCHER = """
import resource, runpy, sys
_mem, _out = int(sys.argv[1]), int(sys.argv[2])
resource.setrlimit(resource.RLIMIT_AS, (_mem, _mem))
resource.setrlimit(resource.RLIMIT_FSIZE, (_out, _out))
resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
sys.argv = ["harness.py"]
del _mem, _out
runpy.run_path("harness.py", run_name="__main__")
"""


def run_submission(request: dict[str, Any]) -> dict[str, Any]:
    """Executes one test case as an unprivileged, resource-limited child process."""
    if sys.platform == "win32":
        raise RuntimeError("The sandbox runner only supports Linux containers.")

    timeout = min(float(request["timeout_seconds"]), MAX_TIMEOUT_SECONDS)
    memory_bytes = int(request["memory_limit_mb"]) * 1024 * 1024
    work_dir = tempfile.mkdtemp(prefix="run_")
    try:
        for name in ("user_code.py", "harness.py"):
            path = os.path.join(work_dir, name)
            with open(path, "w", encoding="utf-8") as f:
                f.write(request[name])
            os.chmod(path, 0o644)
        os.chmod(work_dir, 0o755)

        with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
            timed_out = False
            try:
                subprocess.run(
                    [
                        sys.executable,
                        "-I",
                        "-S",
                        "-B",
                        "-X",
                        "utf8",
                        "-c",
                        _LAUNCHER,
                        str(memory_bytes),
                        str(MAX_OUTPUT_BYTES),
                    ],
                    input=str(request.get("stdin", "")).encode("utf-8"),
                    stdout=out,
                    stderr=err,
                    cwd=work_dir,
                    env={},
                    timeout=timeout,
                    user=UNPRIVILEGED_ID,
                    group=UNPRIVILEGED_ID,
                    extra_groups=[],
                    check=False,
                )
            except subprocess.TimeoutExpired:
                timed_out = True
            out.seek(0)
            err.seek(0)
            return {
                "stdout": out.read(MAX_OUTPUT_BYTES).decode("utf-8", "replace"),
                "stderr": err.read(MAX_OUTPUT_BYTES).decode("utf-8", "replace"),
                "timed_out": timed_out,
            }
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)


async def serve() -> None:
    if sys.platform == "win32":
        raise RuntimeError("The sandbox runner only supports Linux containers.")

    slots = asyncio.Semaphore(MAX_CONCURRENT_RUNS)

    async def handle(
        reader: asyncio.StreamReader, writer: asyncio.StreamWriter
    ) -> None:
        try:
            raw = await reader.read(-1)
            if raw:
                if len(raw) > MAX_REQUEST_BYTES:
                    raise ValueError("Submission is too large.")
                async with slots:
                    result = await asyncio.to_thread(run_submission, json.loads(raw))
                writer.write(json.dumps(result).encode("utf-8"))
                await writer.drain()
        except Exception:
            # Closing without a response makes the backend report a sandbox error.
            logger.exception("Sandbox run failed")
        finally:
            writer.close()

    if os.path.exists(SOCKET_PATH):
        os.unlink(SOCKET_PATH)
    server = await asyncio.start_unix_server(handle, path=SOCKET_PATH)
    os.chmod(SOCKET_PATH, 0o600)
    logger.info("Sandbox runner listening on %s", SOCKET_PATH)
    async with server:
        await server.serve_forever()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    asyncio.run(serve())
