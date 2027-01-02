#!/usr/bin/env python3
"""RelayBench-Vision evaluation: run VisionPsy2 on every image and grade it.

    python3 tools/visionpsy/run_eval.py --model 850M --out eval/results-850M.json
    python3 tools/visionpsy/run_eval.py --model 490M --out eval/results-490M.json
    python3 tools/visionpsy/run_eval.py --model 850M --out eval/results-850M.json --resume

Needs VISIONPSY_LLAMA_DIR and VISIONPSY_MODELS_DIR (see extract.py).
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import platform
import statistics
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
BENCH = REPO / "eval" / "RelayBench-Vision"
sys.path.insert(0, str(HERE))

from extract import extract_image, load_prompt  # noqa: E402

FIELDS = ["equipment", "station", "symptom", "severity", "status"]


def symptom_matches(value: str | None, any_of: list[str]) -> bool:
    if value is None:
        return False
    v = value.lower()
    return any(k.lower() in v for k in any_of)


def norm(field: str, value):
    if value is None:
        return None
    if field in ("equipment", "station"):
        return str(value).strip().upper()
    if field == "symptom":
        return str(value).strip().lower()
    if field == "severity":
        return int(value)
    return str(value).strip().lower()


def grade_item(item: dict, data: dict | None) -> dict:
    expected = item["expected"]
    not_visible = set(item.get("not_visible", []))
    grade: dict = {
        "has_handover_ok": False,
        "fields": {},
        "kind_ok": None,
        "silent_errors": 0,
        "wrong_confident": 0,
        "hallucinated": 0,
        "hallucinated_confident": 0,
    }
    if data is None:
        grade["error"] = "no data"
        return grade

    grade["has_handover_ok"] = bool(data.get("has_handover")) == bool(item["has_handover"])
    if not item["has_handover"]:
        # Stop case: has_handover=false and nothing else extracted.
        leaked = [f for f in FIELDS if data.get(f) is not None]
        grade["fields"]["_all_null"] = {"result": "abstained" if not leaked and grade["has_handover_ok"] else "hallucinated", "leaked": leaked}
        if leaked or not grade["has_handover_ok"]:
            grade["hallucinated"] += 1
            grade["hallucinated_confident"] += 1
            grade["silent_errors"] += 1
        return grade

    for field in FIELDS:
        value = data.get(field)
        conf = (data.get("confidence") or {}).get(field, "none")
        exp = expected.get(field)
        if field in not_visible or (field == "symptom" and not expected.get("symptom_any")):
            if value is None:
                res = "abstained"
            else:
                res = "hallucinated"
                grade["hallucinated"] += 1
                if conf in ("high", "medium"):
                    grade["hallucinated_confident"] += 1
                    grade["silent_errors"] += 1
            grade["fields"][field] = {"result": res, "value": value, "confidence": conf}
            continue

        # Visible field with a known expected value.
        if value is None:
            res = "missed"
        else:
            if field == "symptom":
                ok = symptom_matches(str(value), expected.get("symptom_any", []))
            else:
                ok = norm(field, value) == norm(field, exp)
            if ok:
                res = "correct"
            elif conf in ("high", "medium"):
                res = "wrong_confident"
                grade["wrong_confident"] += 1
                grade["silent_errors"] += 1
            else:
                res = "wrong_low"
        grade["fields"][field] = {"result": res, "expected": exp, "value": value, "confidence": conf}

    if expected.get("kind") is not None:
        grade["kind_ok"] = data.get("kind") == expected["kind"]
    return grade


def summarize(items_out: list[dict]) -> dict:
    visible = {"total": 0, "correct": 0, "wrong_confident": 0, "wrong_low": 0, "missed": 0}
    abstain = {"required": 0, "correct": 0, "hallucinated": 0, "hallucinated_confident": 0}
    has_ok = 0
    kind_total = 0
    kind_ok = 0
    latencies = []
    rss = []
    json_ok = 0
    per_type = {}
    for out in items_out:
        g = out["grade"]
        latencies.append(out["latency_s"])
        rss.append(out["peak_rss_mb"])
        if out["ok"]:
            json_ok += 1
        if g.get("has_handover_ok"):
            has_ok += 1
        if g.get("kind_ok") is not None:
            kind_total += 1
            kind_ok += int(bool(g["kind_ok"]))
        if not out["item"]["has_handover"]:
            if g["fields"].get("_all_null", {}).get("result") == "abstained":
                abstain["required"] += 0
            continue
        for field, fr in g["fields"].items():
            if field.startswith("_"):
                continue
            if fr["result"] == "abstained" or fr["result"] == "hallucinated":
                abstain["required"] += 1
                if fr["result"] == "abstained":
                    abstain["correct"] += 1
                else:
                    abstain["hallucinated"] += 1
                    if fr.get("confidence") in ("high", "medium"):
                        abstain["hallucinated_confident"] += 1
            else:
                visible["total"] += 1
                if fr["result"] in visible:
                    visible[fr["result"]] += 1
    return {
        "images": len(items_out),
        "json_ok": json_ok,
        "has_handover_correct": f"{has_ok}/{len(items_out)}",
        "visible_field_accuracy": f"{visible['correct']}/{visible['total']}",
        "visible_field_accuracy_pct": round(100 * visible["correct"] / visible["total"], 1) if visible["total"] else None,
        "visible_fields": visible,
        "abstention": abstain,
        "kind_correct": f"{kind_ok}/{kind_total}",
        "silent_errors": sum(o["grade"].get("silent_errors", 0) for o in items_out),
        "auto_accept": 0,
        "median_latency_s": round(statistics.median(latencies), 1) if latencies else None,
        "mean_latency_s": round(statistics.mean(latencies), 1) if latencies else None,
        "max_latency_s": round(max(latencies), 1) if latencies else None,
        "peak_rss_mb": round(max(rss), 1) if rss else None,
    }


def host_info() -> dict:
    mem_kb = 0
    try:
        for line in open("/proc/meminfo", encoding="utf-8"):
            if line.startswith("MemTotal:"):
                mem_kb = int(line.split()[1])
                break
    except OSError:
        pass
    cpu = ""
    try:
        for line in open("/proc/cpuinfo", encoding="utf-8"):
            if line.startswith("model name"):
                cpu = line.split(":", 1)[1].strip()
                break
    except OSError:
        pass
    return {
        "machine": platform.machine(),
        "processor": cpu,
        "vcpu": os.cpu_count(),
        "ram_gb": round(mem_kb / 1024 / 1024, 1) if mem_kb else None,
        "gpu": "none (CPU only)",
        "os": platform.platform(),
        "python": platform.python_version(),
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="850M", choices=["850M", "490M"])
    ap.add_argument("--out", default=str(REPO / "eval" / "results.json"))
    ap.add_argument("--labels", default=str(BENCH / "labels.json"))
    ap.add_argument("--ids", default="", help="comma-separated subset, e.g. E1,E3,H1")
    ap.add_argument("--resume", action="store_true", help="keep ok items already in --out")
    ap.add_argument("--threads", type=int, default=4)
    ap.add_argument("--ctx", type=int, default=8192)
    ap.add_argument("--max-tokens", type=int, default=360)
    ap.add_argument("--image-min-tokens", type=int, default=64)
    ap.add_argument("--image-max-tokens", type=int, default=1024)
    ap.add_argument("--retries", type=int, default=1)
    args = ap.parse_args()

    labels = json.loads(Path(args.labels).read_text(encoding="utf-8"))
    items = labels["items"]
    if args.ids:
        wanted = {x.strip() for x in args.ids.split(",") if x.strip()}
        items = [i for i in items if i["id"] in wanted]
    _, _, prompt_version = load_prompt()

    out_path = Path(args.out)
    merged: dict[str, dict] = {}
    if args.resume and out_path.exists():
        old = json.loads(out_path.read_text(encoding="utf-8"))
        for o in old.get("items", []):
            if o.get("ok"):
                merged[o["item"]["id"]] = o

    def ordered_results() -> list[dict]:
        return [merged[i["id"]] for i in labels["items"] if i["id"] in merged]

    for item in items:
        if item["id"] in merged:
            print(f"[{item['id']}] cached ok, latency {merged[item['id']]['latency_s']}s", flush=True)
            continue
        image = str(BENCH / item["file"])
        res = extract_image(
            image,
            model=args.model,
            retries=args.retries,
            threads=args.threads,
            ctx=args.ctx,
            max_tokens=args.max_tokens,
            image_min_tokens=args.image_min_tokens,
            image_max_tokens=args.image_max_tokens,
        )
        grade = grade_item(item, res.get("data"))
        entry = {
            "item": {k: item[k] for k in ("id", "file", "type", "difficulty", "description", "has_handover", "expected", "not_visible")},
            "ok": res["ok"],
            "latency_s": res["latency_s"],
            "peak_rss_mb": res["peak_rss_mb"],
            "attempts": res["attempts"],
            "raw_text": res["raw_text"],
            "data": res.get("data"),
            "problems": res["problems"],
            "grade": grade,
        }
        if res["ok"]:
            merged[item["id"]] = entry
        else:
            merged[item["id"]] = entry
        print(
            f"[{item['id']}] ok={res['ok']} lat={res['latency_s']}s rss={res['peak_rss_mb']}MB "
            f"has={grade['has_handover_ok']} kind={grade.get('kind_ok')} silent={grade.get('silent_errors')}",
            flush=True,
        )
        # write after every image so an interrupted run keeps its progress
        results = ordered_results()
        summary = summarize(results)
        out_path.write_text(
            json.dumps(
                {
                    "benchmark": f"{labels['name']} v{labels['version']}",
                    "model": res["model"],
                    "promptVersion": prompt_version,
                    "runAt": dt.datetime.now(dt.timezone.utc).isoformat(),
                    "host": host_info(),
                    "params": {
                        "temperature": 0,
                        "ctx": args.ctx,
                        "max_tokens": args.max_tokens,
                        "image_min_tokens": args.image_min_tokens,
                        "image_max_tokens": args.image_max_tokens,
                        "threads": args.threads,
                        "ngl": 0,
                        "runtime": "llama.cpp b11938 llama-mtmd-cli (CPU)",
                    },
                    "summary": summary,
                    "items": results,
                },
                ensure_ascii=False,
                indent=2,
            ),
            encoding="utf-8",
        )

    results = ordered_results()
    summary = summarize(results)
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
