"""JSON stdin/stdout entry point.

Exit codes:
    0  a computed result (including infeasible, timeout, repair_not_found)
    2  malformed request
    1  unexpected solver failure
"""

from __future__ import annotations

import json
import sys
from typing import Any

from .astar import repair_response
from .baseline import baseline_response
from .contracts import ContractError, error_envelope, parse_request
from .csp import csp_response
from .repair_baseline import naive_repair_response


def run(data: Any) -> dict:
    request = parse_request(data)
    if request.mode == "repair":
        return repair_response(request)
    if request.mode == "baseline":
        return baseline_response(request)
    if request.mode == "repair_baseline":
        return naive_repair_response(request)
    return csp_response(request)


def main() -> int:
    raw = sys.stdin.read()
    request_id: str | None = None
    try:
        data = json.loads(raw)
        if isinstance(data, dict):
            request_id = data.get("requestId")
        else:
            raise ContractError("request must be a JSON object")
    except json.JSONDecodeError as exc:
        print(json.dumps(error_envelope(request_id, "invalid_request", f"invalid JSON: {exc}")))
        return 2
    except ContractError as exc:
        print(json.dumps(error_envelope(request_id, "invalid_request", str(exc))))
        return 2

    try:
        result = run(data)
    except ContractError as exc:
        print(json.dumps(error_envelope(request_id, "invalid_request", str(exc))))
        return 2
    except Exception as exc:  # pragma: no cover - defensive
        print(
            json.dumps(
                error_envelope(request_id, "solver_error", f"{type(exc).__name__}: {exc}")
            )
        )
        return 1

    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
