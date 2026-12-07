"""Local-only publication artifacts; HTML contains escaped, source-linked evidence."""

from __future__ import annotations

import html
import json
import re
from pathlib import Path

from .models import DigestRun
from .text import safe_link


def atomic_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(text, encoding="utf-8")
    temp.replace(path)


def export_run(run: DigestRun, directory: Path) -> dict[str, str]:
    if not re.fullmatch(r"run_[a-f0-9]{16}", run.run_id):
        raise ValueError("Invalid run identifier")
    if run.status != "completed":
        raise ValueError("Only completed runs can be exported")
    dest = directory / run.run_id
    badge = "SYNTHETIC CLASSROOM DEMO" if run.options.dataset == "demo" else "COLLECTED SOURCES"
    header = f"VeriBrief — {run.profile.name}"
    md = [
        f"# {header}",
        f"\n**{badge}** · {run.created_at.isoformat()}",
        f"\nGeneration: {run.mode}; ranking: {run.backend}; verifier: {run.verification_backend}.",
        "\nSource checking assesses consistency with cited documents, not independent real-world truth.",
    ]
    body = []
    for index, item in enumerate(run.items, start=1):
        md.extend(
            [f"\n## {index}. {item.title}", f"\nSource: <{item.url}> · {item.content_kind} · {item.status}"]
        )
        claims = []
        for claim in item.claims:
            quotes = []
            md.append(f"\n- {claim.text} [{claim.verdict}]")
            for e in claim.evidence:
                md.append(f"  - Evidence ({e.article_id}, sentence {e.sentence_id}): {e.quote} <{e.url}>")
                quotes.append(
                    f'<blockquote>{html.escape(e.quote)}<cite><a href="{safe_link(e.url)}" '
                    f'rel="noopener noreferrer">{html.escape(e.article_id)} · sentence {e.sentence_id}</a></cite></blockquote>'
                )
            claims.append(
                f'<div class="claim"><p>{html.escape(claim.text)}</p><small>{html.escape(claim.verdict)} · '
                f"{html.escape(claim.verifier)}</small><details><summary>Source evidence</summary>{''.join(quotes)}"
                f"<p>{html.escape(claim.reason)}</p></details></div>"
            )
        if item.what_changed:
            md.append(f"\n### Historical context\n{item.what_changed}")
            for old in item.background:
                md.append(f"\n- {old['title']} ({old['published_at']}): <{old['url']}>")
        if item.translation:
            md.append("\n### Bản dịch bổ sung (chưa kiểm chứng song ngữ độc lập)\n" + item.translation)
        context = ""
        if item.background:
            context = (
                "<aside><b>From the archive</b><p>"
                + html.escape(item.what_changed)
                + "</p>"
                + "".join(
                    f'<a href="{safe_link(old["url"])}" rel="noopener noreferrer">{html.escape(old["title"])}</a><br>'
                    for old in item.background
                )
                + "</aside>"
            )
        translation = (
            f'<aside lang="vi">Bản dịch bổ sung, chưa kiểm chứng song ngữ: {html.escape(item.translation)}</aside>'
            if item.translation
            else ""
        )
        body.append(
            f"<article><small>{html.escape(item.source)} · {html.escape(item.content_kind)} · "
            f'{html.escape(item.status)}</small><h2><a href="{safe_link(item.url)}" rel="noopener noreferrer">'
            f"{html.escape(item.title)}</a></h2>{''.join(claims) or '<p>Story withheld: insufficient supported claims.</p>'}"
            f"{context}{translation}</article>"
        )
    warnings = "".join(f"<li>{html.escape(w)}</li>" for w in run.warnings)
    page = f"""<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{html.escape(header)}</title><style>
body{{background:#f3f6fb;color:#14223b;font:17px/1.7 system-ui,sans-serif;max-width:900px;margin:auto;padding:30px 20px}}
header{{border-bottom:3px solid #2455df;padding:20px 0}}h1{{font:52px Georgia,serif;letter-spacing:-2px;margin:8px 0}}h2{{font:28px Georgia,serif}}
a{{color:#234bc2;text-decoration:none}}a:hover{{text-decoration:underline}}article{{background:white;border:1px solid #dce3ed;padding:28px;margin:22px 0;border-radius:12px}}
small{{color:#4f607b}}.claim{{border-top:1px solid #e7ebf2;padding:12px 0}}details{{margin-top:8px}}summary{{cursor:pointer;color:#2455df}}
blockquote{{border-left:3px solid #2455df;margin:15px 0;padding-left:18px}}cite{{display:block;font:14px system-ui}}aside{{background:#edf2fb;padding:16px;margin-top:16px}}
footer{{font-size:14px;color:#52617a}}@media print{{body{{background:white}}article{{break-inside:avoid}}details{{display:block}}}}
</style><header><small>VERIBRIEF / CS311 RESEARCH EDITION · {badge}</small><h1>Read less. Verify more.</h1><p>{html.escape(run.profile.name)}</p>
<small>{run.created_at.isoformat()} · {html.escape(run.backend)} / verifier: {html.escape(run.verification_backend)}</small></header>
{"".join(body)}<footer><p>Source checking is consistency with cited documents, not independent real-world truth.</p><ul>{warnings}</ul>
<p>Run {run.run_id}. Generated locally; no email was sent.</p></footer></html>"""
    paths = {"html": dest / "brief.html", "markdown": dest / "brief.md", "json": dest / "run.json"}
    atomic_text(paths["html"], page)
    atomic_text(paths["markdown"], "\n".join(md) + "\n")
    atomic_text(paths["json"], json.dumps(run.model_dump(mode="json"), ensure_ascii=False, indent=2))
    return {k: str(v.resolve()) for k, v in paths.items()}
