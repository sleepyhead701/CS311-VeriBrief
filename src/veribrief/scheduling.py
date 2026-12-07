"""Opt-in local schedules. Merely creating a schedule does not start a daemon."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta

from .models import RunOptions, utcnow


def add_schedule(workbench, profile_id: str, interval_hours: float = 168, dataset: str = "demo") -> dict:
    workbench.store.profile(profile_id)
    if interval_hours < 1:
        raise ValueError("Minimum schedule interval is one hour")
    RunOptions(dataset=dataset)
    schedule = {
        "id": "schedule_" + uuid.uuid4().hex[:12],
        "profile_id": profile_id,
        "interval_hours": interval_hours,
        "dataset": dataset,
        "next_run_at": utcnow().isoformat(),
        "enabled": True,
        "last_run_id": None,
        "last_error": None,
    }
    workbench.store.save_schedule(schedule)
    return schedule


def run_due(workbench) -> list[dict]:
    results = []
    now = utcnow()
    for schedule in workbench.store.schedules():
        if not schedule["enabled"] or datetime.fromisoformat(schedule["next_run_at"]) > now:
            continue
        try:
            result = workbench.generate(
                schedule["profile_id"], {"dataset": schedule["dataset"], "mode": "auto"}
            )
            if result["status"] != "completed":
                raise RuntimeError(result.get("error") or "Scheduled pipeline failed")
            paths = workbench.export(result["run_id"])
            schedule["last_run_id"] = result["run_id"]
            schedule["last_error"] = None
            results.append({"schedule_id": schedule["id"], "run_id": result["run_id"], "exports": paths})
            schedule["next_run_at"] = (now + timedelta(hours=schedule["interval_hours"])).isoformat()
        except (ValueError, RuntimeError) as exc:
            schedule["last_error"] = str(exc)
            # Retry on the next worker poll, without erasing the failure or postponing a week.
            results.append({"schedule_id": schedule["id"], "error": str(exc)})
        workbench.store.save_schedule(schedule)
    return results
