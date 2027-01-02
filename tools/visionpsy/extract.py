#!/usr/bin/env python3
"""Relay Vision Intake — local VisionPsy2 extraction runner (llama.cpp, CPU).

    python3 tools/visionpsy/extract.py --image eval/RelayBench-Vision/images/E1_hmi_overheat.png

Runs `llama-mtmd-cli` (llama.cpp b11938, CPU only, greedy, non-thinking) with
the prompt in `tools/visionpsy/prompt.md` and prints one JSON result:

    {"ok": true, "data": {...}, "latency_s": 51.2, "peak_rss_mb": 935, ...}

Environment (or flags):
    VISIONPSY_LLAMA_DIR   dir holding llama-mtmd-cli and its shared libraries
    VISIONPSY_MODELS_DIR  dir holding 850M/ and 490M/ GGUF folders
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import threading
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path.insert(0, str(HERE))

from validate import parse_json_answer, validate  # noqa: E402

MODEL_FILES = {
    "850M": ("VisionPsy2-850M-q4_k_m-imat.gguf", "mmproj-VisionPsy2-850M-q8.gguf", "VisionPsy2-850M"),
    "490M": ("VisionPsy2-490M-q4_k_m-imat.gguf", "mmproj-VisionPsy2-490M-q8.gguf", "VisionPsy2-490M"),
}


def load_prompt() -> tuple[str, str, str]:
    """Return (system, user, version) parsed from prompt.md."""
    md = (HERE / "prompt.md").read_text(encoding="utf-8")
    blocks = re.findall(r"```text\n(.*?)\n```", md, flags=re.S)
    if len(blocks) < 2:
        raise RuntimeError("prompt.md must contain a SYSTEM and a USER ```text block")
    m = re.search(r"prompt v(\d+)", md)
    version = f"v{m.group(1)}" if m else "v1"
    return blocks[0].strip(), blocks[1].strip(), version


def defaults() -> dict:
    llama_dir = os.environ.get("VISIONPSY_LLAMA_DIR") or str(REPO / "llama.cpp" / "build_cpu" / "bin")
    models_dir = os.environ.get("VISIONPSY_MODELS_DIR") or str(REPO / "models")
    return {"llama_dir": llama_dir, "models_dir": models_dir}


def build_command(
    image_path: str,
    model: str = "850M",
    llama_dir: str | None = None,
    models_dir: str | None = None,
    threads: int = 4,
    ctx: int = 8192,
    max_tokens: int = 360,
    image_min_tokens: int = 64,
    image_max_tokens: int = 1024,
) -> list[str]:
    d = defaults()
    llama_dir = llama_dir or d["llama_dir"]
    models_dir = models_dir or d["models_dir"]
    lm_name, mm_name, _ = MODEL_FILES[model]
    cli = Path(llama_dir) / "llama-mtmd-cli"
    lm = Path(models_dir) / model / lm_name
    mm = Path(models_dir) / model / mm_name
    for path, hint in ((cli, "llama-mtmd-cli binary"), (lm, "language-model GGUF"), (mm, "mmproj GGUF")):
        if not Path(path).exists():
            raise FileNotFoundError(f"{hint} not found: {path} (set VISIONPSY_LLAMA_DIR / VISIONPSY_MODELS_DIR)")
    system, user, _ = load_prompt()
    return [
        str(cli),
        "-m", str(lm),
        "--mmproj", str(mm),
        "--image", str(image_path),
        "-p", system + "\n\n" + user,
        "-n", str(max_tokens),
        "-c", str(ctx),
        "--temp", "0",
        "-t", str(threads),
        "--image-min-tokens", str(image_min_tokens),
        "--image-max-tokens", str(image_max_tokens),
        "--jinja",
        "-ngl", "0",
    ]


def _read_hwm_mb(pid: int) -> float:
    try:
        with open(f"/proc/{pid}/status", "r", encoding="utf-8") as fh:
            for line in fh:
                if line.startswith("VmHWM:"):
                    return int(line.split()[1]) / 1024.0
    except OSError:
        pass
    return 0.0


def run_cli(cmd: list[str], llama_dir: str, timeout: int = 600) -> dict:
    env = os.environ.copy()
    lib_path = f"{llama_dir}:/workspace/.local/lib"
    env["LD_LIBRARY_PATH"] = lib_path + (":" + env["LD_LIBRARY_PATH"] if env.get("LD_LIBRARY_PATH") else "")
    t0 = time.time()
    proc = subprocess.Popen(cmd, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    peak = {"mb": 0.0}
    done = threading.Event()

    def watch() -> None:
        while not done.is_set():
            peak["mb"] = max(peak["mb"], _read_hwm_mb(proc.pid))
            done.wait(0.05)

    watcher = threading.Thread(target=watch, daemon=True)
    watcher.start()
    try:
        out, err = proc.communicate(timeout=timeout)
    finally:
        done.set()
        watcher.join(timeout=1)
    wall = time.time() - t0
    return {"returncode": proc.returncode, "stdout": out, "stderr": err, "wall_s": round(wall, 2), "peak_rss_mb": round(peak["mb"], 1)}


def extract_image(
    image_path: str,
    model: str = "850M",
    retries: int = 1,
    llama_dir: str | None = None,
    models_dir: str | None = None,
    threads: int = 4,
    ctx: int = 8192,
    max_tokens: int = 360,
    image_min_tokens: int = 64,
    image_max_tokens: int = 1024,
) -> dict:
    d = defaults()
    llama_dir = llama_dir or d["llama_dir"]
    _, _, version = load_prompt()
    _, _, model_name = MODEL_FILES[model]
    cmd = build_command(image_path, model, llama_dir, models_dir, threads, ctx, max_tokens, image_min_tokens, image_max_tokens)

    attempts = []
    raw_text = ""
    for attempt in range(retries + 1):
        run = run_cli(cmd, llama_dir)
        raw_text = re.sub(r"\x1b\[[0-9;?]*[A-Za-z]", "", run["stdout"]).strip()
        parsed = parse_json_answer(raw_text) if run["returncode"] == 0 else None
        attempts.append(
            {
                "attempt": attempt + 1,
                "returncode": run["returncode"],
                "wall_s": run["wall_s"],
                "peak_rss_mb": run["peak_rss_mb"],
                "json": parsed is not None,
            }
        )
        if run["returncode"] == 0 and parsed is not None:
            data, problems = validate(parsed)
            return {
                "ok": True,
                "model": model_name,
                "promptVersion": version,
                "image": str(image_path),
                "latency_s": attempts[-1]["wall_s"],
                "peak_rss_mb": attempts[-1]["peak_rss_mb"],
                "attempts": attempts,
                "raw_text": raw_text[:4000],
                "data": data,
                "problems": problems,
            }
        if run["returncode"] != 0:
            attempts[-1]["stderr_tail"] = run["stderr"][-600:]

    return {
        "ok": False,
        "error": "model_failed" if attempts[-1]["returncode"] != 0 else "not_json",
        "model": model_name,
        "promptVersion": version,
        "image": str(image_path),
        "latency_s": attempts[-1]["wall_s"],
        "peak_rss_mb": attempts[-1]["peak_rss_mb"],
        "attempts": attempts,
        "raw_text": raw_text[:4000],
        "data": None,
        "problems": ["model did not return valid JSON — manual entry required"],
    }


def main() -> None:
    ap = argparse.ArgumentParser(description="Run VisionPsy2 (llama.cpp CPU) on one image and print JSON.")
    ap.add_argument("--image", required=True)
    ap.add_argument("--model", default="850M", choices=sorted(MODEL_FILES))
    ap.add_argument("--threads", type=int, default=4)
    ap.add_argument("--ctx", type=int, default=8192)
    ap.add_argument("--max-tokens", type=int, default=360)
    ap.add_argument("--image-min-tokens", type=int, default=64)
    ap.add_argument("--image-max-tokens", type=int, default=1024)
    ap.add_argument("--retries", type=int, default=1)
    ap.add_argument("--llama-dir", default=None)
    ap.add_argument("--models-dir", default=None)
    ap.add_argument("--out", default=None, help="write the full result JSON here")
    args = ap.parse_args()

    result = extract_image(
        args.image,
        model=args.model,
        retries=args.retries,
        llama_dir=args.llama_dir,
        models_dir=args.models_dir,
        threads=args.threads,
        ctx=args.ctx,
        max_tokens=args.max_tokens,
        image_min_tokens=args.image_min_tokens,
        image_max_tokens=args.image_max_tokens,
    )
    if args.out:
        Path(args.out).write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False, indent=2))
    sys.exit(0 if result["ok"] else 1)


if __name__ == "__main__":
    main()
