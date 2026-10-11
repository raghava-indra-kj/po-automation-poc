"""Exercise the real PowerShell launcher with isolated, deterministic tool shims."""

import os
import shutil
import socket
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
POWERSHELL = shutil.which("powershell") or shutil.which("pwsh")
pytestmark = pytest.mark.skipif(os.name != "nt" or not POWERSHELL, reason="Windows PowerShell launcher")


@pytest.fixture
def launcher(tmp_path: Path):
    powershell = POWERSHELL
    assert powershell is not None
    workspace = tmp_path / "project with spaces"
    workspace.mkdir()
    # Isolate the connectivity probe from an application already running on 5003.
    # The server command and advertised URLs retain the real port.
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        probe_port = probe.getsockname()[1]
    script = (ROOT / "start.ps1").read_text().replace("::Loopback, 5003)", f"::Loopback, {probe_port})")
    (workspace / "start.ps1").write_text(script)
    (workspace / "backend/env").mkdir(parents=True)
    (workspace / "backend/env/.env").write_text("APP_DATABASE_URL=mysql+pymysql://test/test\n")
    (workspace / "backend/env/.env.example").write_text("APP_DATABASE_URL=configure-me\n")
    (workspace / "frontend/dist").mkdir(parents=True)
    (workspace / "frontend/dist/index.html").write_text("built frontend")
    tool_dir = tmp_path / "tools"
    tool_dir.mkdir()
    log = tmp_path / "steps.log"
    for tool in ("uv", "pnpm"):
        (tool_dir / f"{tool}.cmd").write_text(
            "@echo off\n"
            f'echo {tool} %* >> "%START_TEST_LOG%"\n'
            'echo cwd=%CD% >> "%START_TEST_LOG%"\n'
            'echo api=%VITE_API_BASE_URL% >> "%START_TEST_LOG%"\n'
            'echo frontend=%APP_FRONTEND_DIST% >> "%START_TEST_LOG%"\n'
            'echo callback=%APP_GMAIL_REDIRECT_URI% >> "%START_TEST_LOG%"\n'
            'if "%START_TEST_FAIL%"=="%~1" exit /b 7\n'
            'if "%START_TEST_FAIL%"=="migration" if "%~3"=="alembic" exit /b 7\n'
            "exit /b 0\n"
        )
    (tool_dir / "node.cmd").write_text("@echo off\necho v24.21.0\n")
    environment = {
        key: value for key, value in os.environ.items() if not key.startswith(("APP_", "VITE_", "START_TEST_"))
    }
    environment.update(
        PATH=f"{tool_dir};{environment['PATH']}",
        START_TEST_LOG=str(log),
        APP_GMAIL_REDIRECT_URI="https://po-automation.vivekaa.space/api/v1/gmail/callback",
    )

    def run(*, fail: str = "", occupy_port: bool = False):
        environment["START_TEST_FAIL"] = fail
        with socket.socket() as listener:
            if occupy_port:
                listener.bind(("127.0.0.1", probe_port))
                listener.listen()
            result = subprocess.run(
                [powershell, "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(workspace / "start.ps1")],
                cwd=tmp_path,
                env=environment,
                capture_output=True,
                text=True,
                timeout=30,
            )
        return result, log.read_text() if log.exists() else ""

    return workspace, tool_dir, run


def test_launcher_runs_all_steps_in_order_from_any_directory(launcher) -> None:
    workspace, _, run = launcher
    result, log = run()
    assert result.returncode == 0, result.stdout + result.stderr
    steps = [line for line in log.splitlines() if line.startswith(("uv ", "pnpm "))]
    assert steps == [
        "uv sync --locked ",
        "pnpm install --frozen-lockfile ",
        "pnpm run build ",
        "uv run --locked alembic -c alembic.ini upgrade head ",
        "uv run --locked uvicorn po_automation.main:app --host 127.0.0.1 --port 5003 ",
    ]
    assert f"cwd={workspace / 'backend'} " in log
    assert f"cwd={workspace / 'frontend'} " in log
    assert "api=/api/v1 " in log
    assert f"frontend={workspace / 'frontend/dist'} " in log
    assert "callback=https://po-automation.vivekaa.space/api/v1/gmail/callback " in log
    assert (workspace / "backend/env/.env").read_text() == "APP_DATABASE_URL=mysql+pymysql://test/test\n"


@pytest.mark.parametrize("fail", ["sync", "install", "run", "migration"])
def test_failed_install_build_or_migration_never_starts_server(launcher, fail: str) -> None:
    _, _, run = launcher
    result, log = run(fail=fail)
    assert result.returncode == 1
    assert "failed (exit code 7)" in result.stdout
    assert "uvicorn" not in log


def test_missing_config_creates_example_and_stops_before_migrations(launcher) -> None:
    workspace, _, run = launcher
    (workspace / "backend/env/.env").unlink()
    result, log = run()
    assert result.returncode == 1
    assert "Configure its MySQL connection" in result.stdout
    assert (workspace / "backend/env/.env").read_text() == "APP_DATABASE_URL=configure-me\n"
    assert not log


def test_unsupported_node_version_fails_before_installation(launcher) -> None:
    _, tool_dir, run = launcher
    (tool_dir / "node.cmd").write_text("@echo off\necho v22.0.0\n")
    result, log = run()
    assert result.returncode == 1
    assert "requires Node.js" in result.stdout
    assert not log


def test_occupied_port_stops_before_installation_or_migration(launcher) -> None:
    _, _, run = launcher
    result, log = run(occupy_port=True)
    assert result.returncode == 1
    assert "Port 5003 is already in use" in result.stdout
    assert not log


def test_build_without_index_does_not_run_migrations(launcher) -> None:
    workspace, _, run = launcher
    (workspace / "frontend/dist/index.html").unlink()
    result, log = run()
    assert result.returncode == 1
    assert "did not produce dist" in result.stdout
    assert "alembic" not in log
    assert "uvicorn" not in log
