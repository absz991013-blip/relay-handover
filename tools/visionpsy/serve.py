#!/usr/bin/env python3
"""Relay Vision Intake — local runner HTTP service (127.0.0.1:8765).

    VISIONPSY_LLAMA_DIR=... VISIONPSY_MODELS_DIR=... python3 tools/visionpsy/serve.py

Endpoints
    GET  /health   -> {"ok": true, "model": "VisionPsy2-850M", "promptVersion": "v1"}
    POST /extract  -> {"imageBase64": "...", "mimeType": "image/png"}
                      -> {"ok": true, "model": ..., "latency_s": ..., "peak_rss_mb": ...,
                          "data": {...normalized extraction...}, "problems": [...]}

Binds to loopback only. One inference runs at a time (the model is ~0.6 GB
and the target machine has 4 GB RAM); a second request waits its turn.
"""
from __future__ import annotations

import argparse
import base64
import json
import re
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from extract import MODEL_FILES, defaults, extract_image, load_prompt  # noqa: E402

ALLOWED_MIME = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp"}
MAX_BODY_BYTES = 16 * 1024 * 1024
ORIGIN_RE = re.compile(r"^http://(localhost|127\.0\.0\.1)(:\d+)?$")
LOCK = threading.Lock()
CONFIG: dict = {}


def cors_headers(origin: str | None) -> dict:
    headers = {"Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type"}
    if origin and ORIGIN_RE.match(origin):
        headers["Access-Control-Allow-Origin"] = origin
        headers["Vary"] = "Origin"
    return headers


class Handler(BaseHTTPRequestHandler):
    server_version = "RelayVisionRunner/1.0"

    def log_message(self, fmt, *args):  # quieter log
        sys.stderr.write("[vision-runner] " + fmt % args + "\n")

    def _send(self, status: int, payload: dict | None) -> None:
        body = b"" if payload is None else json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        for key, value in cors_headers(self.headers.get("Origin")).items():
            self.send_header(key, value)
        self.end_headers()
        if body:
            self.wfile.write(body)

    def do_OPTIONS(self) -> None:  # noqa: N802
        self._send(204, None)

    def do_GET(self) -> None:  # noqa: N802
        if self.path.split("?")[0] != "/health":
            self._send(404, {"ok": False, "error": "not found"})
            return
        _, _, version = load_prompt()
        model = CONFIG.get("model", "850M")
        self._send(
            200,
            {
                "ok": True,
                "model": MODEL_FILES[model][2],
                "promptVersion": version,
                "config": {k: v for k, v in CONFIG.items() if k != "models_dir" and k != "llama_dir"},
                "llamaDir": defaults()["llama_dir"] if not CONFIG.get("llama_dir") else CONFIG["llama_dir"],
                "modelsDir": defaults()["models_dir"] if not CONFIG.get("models_dir") else CONFIG["models_dir"],
                "endpoints": ["/health", "/extract"],
            },
        )

    def do_POST(self) -> None:  # noqa: N802
        if self.path.split("?")[0] != "/extract":
            self._send(404, {"ok": False, "error": "not found"})
            return
        try:
            length = int(self.headers.get("Content-Length") or "0")
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BODY_BYTES:
            self._send(413, {"ok": False, "error": "image too large or empty"})
            return
        try:
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            base64_data = body.get("imageBase64") or ""
            mime = (body.get("mimeType") or "image/png").split(";")[0].strip().lower()
            if mime not in ALLOWED_MIME:
                self._send(415, {"ok": False, "error": f"unsupported image type: {mime}"})
                return
            raw = base64.b64decode(base64_data, validate=True)
        except Exception as err:  # noqa: BLE001
            self._send(400, {"ok": False, "error": f"bad request: {err}"})
            return

        tmp = tempfile.NamedTemporaryFile(suffix=ALLOWED_MIME[mime], delete=False)
        try:
            tmp.write(raw)
            tmp.close()
            with LOCK:
                result = extract_image(
                    tmp.name,
                    model=CONFIG.get("model", "850M"),
                    retries=CONFIG.get("retries", 1),
                    llama_dir=CONFIG.get("llama_dir"),
                    models_dir=CONFIG.get("models_dir"),
                    threads=CONFIG.get("threads", 4),
                    ctx=CONFIG.get("ctx", 8192),
                    max_tokens=CONFIG.get("max_tokens", 360),
                    image_min_tokens=CONFIG.get("image_min_tokens", 64),
                    image_max_tokens=CONFIG.get("image_max_tokens", 1024),
                )
        finally:
            Path(tmp.name).unlink(missing_ok=True)

        payload = {
            "ok": result["ok"],
            "model": result.get("model"),
            "promptVersion": result.get("promptVersion"),
            "latency_s": result.get("latency_s"),
            "peak_rss_mb": result.get("peak_rss_mb"),
            "data": result.get("data"),
            "problems": result.get("problems", []),
            "error": result.get("error"),
        }
        self._send(200, payload)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--model", default="850M", choices=sorted(MODEL_FILES))
    ap.add_argument("--threads", type=int, default=4)
    ap.add_argument("--ctx", type=int, default=8192)
    ap.add_argument("--max-tokens", type=int, default=360)
    ap.add_argument("--image-min-tokens", type=int, default=64)
    ap.add_argument("--image-max-tokens", type=int, default=1024)
    ap.add_argument("--llama-dir", default=None)
    ap.add_argument("--models-dir", default=None)
    args = ap.parse_args()
    if args.host not in ("127.0.0.1", "localhost"):
        raise SystemExit("serve.py binds to loopback only (127.0.0.1) — this is a local model")

    CONFIG.update(
        model=args.model,
        threads=args.threads,
        ctx=args.ctx,
        max_tokens=args.max_tokens,
        image_min_tokens=args.image_min_tokens,
        image_max_tokens=args.image_max_tokens,
        llama_dir=args.llama_dir,
        models_dir=args.models_dir,
        retries=1,
    )
    d = defaults()
    print(f"[vision-runner] model={args.model} llama_dir={args.llama_dir or d['llama_dir']} models_dir={args.models_dir or d['models_dir']}")
    print(f"[vision-runner] listening on http://{args.host}:{args.port}  (ctrl+c to stop)")
    server = ThreadingHTTPServer((args.host, args.port), Handler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[vision-runner] stopped")


if __name__ == "__main__":
    main()
