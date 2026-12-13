"""Timing and search counters."""

from __future__ import annotations

import time
from dataclasses import dataclass, field


@dataclass
class SearchTimer:
    started: float = field(default_factory=time.monotonic)
    limit_ms: int = 5_000

    @property
    def elapsed_ms(self) -> int:
        return int((time.monotonic() - self.started) * 1000)

    def expired(self) -> bool:
        return self.elapsed_ms >= self.limit_ms
