"""Command-line entry points. No API calls or scheduling start on import."""

from __future__ import annotations

import argparse
import csv
import json
import sys
import time

from .experiments import ablations, compare_backends
from .scheduling import add_schedule, run_due
from .service import Workbench


def main(argv: list[str] | None = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="VeriBrief CS311 local workbench")
    parser.add_argument("--data-dir", default=None, help="SQLite and local exports directory (default: data)")
    sub = parser.add_subparsers(dest="command", required=True)
    serve = sub.add_parser("serve", help="Launch local Gradio UI")
    serve.add_argument("--host", default="127.0.0.1")
    serve.add_argument("--port", type=int, default=7860)
    demo = sub.add_parser("demo", help="Seed fictional data, generate and export without API calls")
    demo.add_argument("--profile", default="llm-student")
    collect = sub.add_parser("collect", help="Collect real articles from configured feeds/APIs")
    collect.add_argument(
        "--sources", default="huggingface,python,cloudflare,github-fastapi,github-langgraph,arxiv"
    )
    collect.add_argument("--limit", type=int, default=10)
    collect.add_argument("--days", type=int, default=7)
    generate = sub.add_parser("generate")
    generate.add_argument("--profile", default="llm-student")
    generate.add_argument("--dataset", choices=["demo", "live"], default="demo")
    generate.add_argument("--mode", choices=["auto", "demo", "live"], default="auto")
    generate.add_argument(
        "--backend", choices=["auto", "local", "llm", "cross_encoder", "jev"], default="auto"
    )
    generate.add_argument("--embedding", choices=["lsa", "sentence_transformer"], default="lsa")
    generate.add_argument("--top-k", type=int, default=10)
    generate.add_argument("--days", type=int, default=7)
    for flag in ["verify", "history", "deduplicate", "routing", "multi-agent"]:
        generate.add_argument("--no-" + flag, action="store_true")
    generate.add_argument("--translate", action="store_true")
    ev = sub.add_parser("evaluate")
    ev.add_argument("--annotations", action="store_true")
    comp = sub.add_parser("compare")
    comp.add_argument("--backends", default="local,llm,cross_encoder,jev")
    comp.add_argument("--max-samples", type=int, default=100)
    ab = sub.add_parser("ablate")
    ab.add_argument("--profile", default="llm-student")
    ab.add_argument("--dataset", choices=["demo", "live"], default="demo")
    sub.add_parser("label-export")
    sub.add_parser("status")
    sub.add_parser("sources")
    sub.add_parser("probe")
    imp = sub.add_parser("import-articles")
    imp.add_argument("path")
    labels = sub.add_parser("label-import")
    labels.add_argument("path")
    exp = sub.add_parser("export")
    exp.add_argument("run_id")
    schedule = sub.add_parser("schedule-add")
    schedule.add_argument("--profile", default="llm-student")
    schedule.add_argument("--hours", type=float, default=168)
    schedule.add_argument("--dataset", choices=["demo", "live"], default="demo")
    sub.add_parser("schedule-list")
    worker = sub.add_parser("worker")
    worker.add_argument("--once", action="store_true")
    args = parser.parse_args(argv)
    if args.command == "serve":
        from .ui import launch

        launch(data_dir=args.data_dir, host=args.host, port=args.port)
        return 0
    workbench = Workbench(args.data_dir)
    result = None
    try:
        if args.command == "demo":
            workbench.seed_demo()
            run = workbench.generate(args.profile, {"mode": "demo", "backend": "local"})
            result = {"run": run, "exports": workbench.export(run["run_id"])}
        elif args.command == "collect":
            result = workbench.collect(args.sources.split(","), args.limit, args.days)
        elif args.command == "generate":
            options = {
                "dataset": args.dataset,
                "mode": args.mode,
                "backend": args.backend,
                "embedding": args.embedding,
                "top_k": args.top_k,
                "days": args.days,
                "translate": args.translate,
            }
            for key in ["verify", "history", "deduplicate", "routing", "multi_agent"]:
                options[key] = not getattr(args, "no_" + key)
            result = workbench.generate(args.profile, options)
            if result["status"] != "completed":
                print(json.dumps(result, ensure_ascii=False, indent=2))
                return 1
            result = {"run": result, "exports": workbench.export(result["run_id"])}
        elif args.command == "evaluate":
            result = workbench.evaluate_annotations() if args.annotations else workbench.evaluate_demo()
        elif args.command == "compare":
            result = compare_backends(workbench, args.backends.split(","), max_samples=args.max_samples)
        elif args.command == "ablate":
            result = ablations(workbench, args.profile, args.dataset)
        elif args.command == "status":
            result = workbench.dashboard()
        elif args.command == "sources":
            result = workbench.sources()
        elif args.command == "probe":
            result = workbench.probe()
        elif args.command == "export":
            result = workbench.export(args.run_id)
        elif args.command == "import-articles":
            result = workbench.import_articles(args.path)
        elif args.command == "label-export":
            result = workbench.export_annotations()
        elif args.command == "label-import":
            count = 0
            with open(args.path, encoding="utf-8-sig", newline="") as f:
                for row in csv.DictReader(f):
                    if row.get("label", "").strip():
                        workbench.save_annotation(
                            row["task_id"], row["annotator"], row["label"], row.get("notes", "")
                        )
                        count += 1
            result = {"imported": count}
        elif args.command == "schedule-add":
            result = add_schedule(workbench, args.profile, args.hours, args.dataset)
        elif args.command == "schedule-list":
            result = workbench.store.schedules()
        elif args.command == "worker":
            if args.once:
                result = run_due(workbench)
            else:
                print(
                    "Local schedule worker started. Ctrl+C to stop. Exports files only; no emails are sent.",
                    flush=True,
                )
                while True:
                    done = run_due(workbench)
                    if done:
                        print(json.dumps(done, ensure_ascii=False), flush=True)
                    time.sleep(30)
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0
    except (ValueError, RuntimeError) as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        return 130


if __name__ == "__main__":
    raise SystemExit(main())
