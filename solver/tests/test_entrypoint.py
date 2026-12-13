import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIXTURES = Path(__file__).resolve().parent / "fixtures"


def run_cli(payload: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, "-m", "aeris_solver"],
        input=payload,
        capture_output=True,
        text=True,
        cwd=ROOT,
        timeout=60,
    )


def test_cli_solves_a_feasible_fixture():
    payload = (FIXTURES / "csp_feasible.json").read_text(encoding="utf-8")
    completed = run_cli(payload)
    assert completed.returncode == 0, completed.stderr
    result = json.loads(completed.stdout)
    assert result["status"] == "feasible"
    assert len(result["assignments"]) == 2
    assert result["metrics"]["statesExplored"] > 0


def test_cli_repairs_a_conflict_fixture():
    payload = (FIXTURES / "repair_conflict.json").read_text(encoding="utf-8")
    completed = run_cli(payload)
    assert completed.returncode == 0, completed.stderr
    result = json.loads(completed.stdout)
    assert result["status"] == "repaired"
    assert result["changes"]


def test_cli_rejects_malformed_json():
    completed = run_cli("{")
    assert completed.returncode == 2
    result = json.loads(completed.stdout)
    assert result["status"] == "invalid_request"
    assert result["error"]["code"] == "invalid_request"


def test_cli_rejects_a_contract_violation():
    payload = json.dumps({"requestId": "bad", "horizon": {}})
    completed = run_cli(payload)
    assert completed.returncode == 2
    result = json.loads(completed.stdout)
    assert result["status"] == "invalid_request"
