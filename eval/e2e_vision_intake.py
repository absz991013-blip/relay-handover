#!/usr/bin/env python3
"""End-to-end test for Relay Vision Intake (real VisionPsy2 runner + real UI).

Prerequisites (both on loopback):
    python3 tools/visionpsy/serve.py                    # 127.0.0.1:8765, llama.cpp + VisionPsy2-850M
    npm run build && npx next start -p 3100             # Relay app

Run:
    PLAYWRIGHT_BROWSERS_PATH=/path/to/playwright/browsers python3 eval/e2e_vision_intake.py

What it proves, with screenshots in docs/shots/:
  A. E1 alarm screen  -> 6 fields + evidence  -> save is LOCKED -> technician confirms (and
     corrects S2 -> S3) -> entry is saved with a correction record and shows "from photo".
  B. H1 blurry note   -> equipment not visible (gate still locked, blockers listed) ->
     technician types OP-210 -> saved with "filled_blank" correction.
  C. N1 gauge photo   -> has_handover=false -> "No handover content" -> no save button exists.
  D. Handover tab     -> the two photo entries appear in the brief / ledger.
"""
from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

APP_URL = os.environ.get("APP_URL", "http://127.0.0.1:3100")
SHOTS = Path(__file__).resolve().parents[1] / "docs" / "shots"
SHOTS.mkdir(parents=True, exist_ok=True)

results: list[tuple[str, bool, str]] = []


def check(name: str, condition: bool, detail: str = "") -> None:
    results.append((name, bool(condition), detail))
    print(("PASS " if condition else "FAIL ") + name + (f" — {detail}" if detail else ""), flush=True)


def shot(page, name: str) -> None:
    page.screenshot(path=str(SHOTS / name), full_page=True)
    print(f"  screenshot -> docs/shots/{name}", flush=True)


def wait_review(page, timeout_ms: int = 240_000, selector: str = "[data-testid=vision-review]") -> None:
    page.wait_for_selector(selector, timeout=timeout_ms)


def main() -> int:
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1360, "height": 980})
        page.set_default_timeout(30_000)
        page.goto(APP_URL, wait_until="networkidle")

        # fresh workspace
        page.evaluate("window.localStorage.removeItem('relay.workspace.v1')")
        page.reload(wait_until="networkidle")
        page.wait_for_selector(".shell", timeout=30_000)

        # ---------------- Flow A: clean HMI alarm (E1) ----------------
        print("== Flow A: E1 HMI alarm ==", flush=True)
        page.click("button.nav-item:has-text('Shift log')")
        page.wait_for_selector("[data-testid=vision-intake]")
        page.click("[data-testid=vision-sample-E1]")
        page.wait_for_selector("[data-testid=vision-read]:not([disabled])")
        t0 = time.time()
        page.click("[data-testid=vision-read]")
        wait_review(page)
        print(f"  review came back in {time.time()-t0:.1f}s", flush=True)
        shot(page, "vision-1-review-locked.png")

        gate_ready = page.get_attribute("[data-testid=vision-gate]", "data-ready")
        check("A: save locked before confirmation", gate_ready == "false", f"data-ready={gate_ready}")
        save_disabled = page.is_disabled("[data-testid=vision-save]")
        check("A: save button disabled while locked", save_disabled)

        # evidence quotes are shown
        evidence = page.locator(".vision-evidence").all_inner_texts()
        check("A: evidence quote shown for fields", len(evidence) >= 1, f"{len(evidence)} evidence rows")

        page.click("[data-testid=vision-confirm-all]")
        # station is 'not visible' so it must be confirmed explicitly by a human
        still_locked = page.get_attribute("[data-testid=vision-gate]", "data-ready")
        check("A: still locked while not-visible row is unconfirmed", still_locked == "false")
        page.click("[data-testid=vision-confirm-station]")

        # technician corrects severity S2 -> S3 (the model missed LINE STOPPED)
        page.select_option("[data-testid=vision-input-severity]", "3")
        locked_again = page.get_attribute("[data-testid=vision-gate]", "data-ready")
        check("A: editing a field re-locks the gate", locked_again == "false")
        page.click("[data-testid=vision-confirm-severity]")
        page.wait_for_selector("[data-testid=vision-gate][data-ready=true]")
        check("A: gate unlocks after every field is confirmed", True)
        check("A: correction is shown before saving", page.locator(".vision-corrected").count() >= 1)
        shot(page, "vision-2-all-confirmed.png")

        page.click("[data-testid=vision-save]")
        page.wait_for_selector("[data-testid=vision-saved]")
        shot(page, "vision-3-saved.png")

        # verify localStorage entry with vision provenance
        data = page.evaluate("JSON.parse(window.localStorage.getItem('relay.workspace.v1'))")
        vision_entries = [e for e in data["entries"] if e.get("vision")]
        check("A: entry persisted with vision metadata", len(vision_entries) == 1)
        if vision_entries:
            v = vision_entries[0]
            check("A: saved severity is the corrected S3", v["severity"] == 3, str(v["severity"]))
            check("A: equipment is OP-140", v["equipment"] == "OP-140", str(v["equipment"]))
            check(
                "A: correction recorded (severity 2 -> 3)",
                any(c["field"] == "severity" and c["modelValue"] == "2" and c["humanValue"] == "3" for c in v["vision"]["corrections"]),
                json.dumps(v["vision"]["corrections"], ensure_ascii=False),
            )
            check("A: evidence kept with the entry", bool(v["vision"]["evidence"].get("symptom")), v["vision"]["evidence"].get("symptom", ""))

        # ---------------- Flow B: blurry note (H1) ----------------
        print("== Flow B: H1 blurry note ==", flush=True)
        page.click("button:has-text('Add another photo')")
        page.click("[data-testid=vision-sample-H1]")
        page.wait_for_selector("[data-testid=vision-read]:not([disabled])")
        t0 = time.time()
        page.click("[data-testid=vision-read]")
        wait_review(page)
        print(f"  review came back in {time.time()-t0:.1f}s", flush=True)
        shot(page, "vision-4-blurry-review.png")

        eq_row = page.locator("[data-testid=vision-row-equipment]")
        nv = eq_row.get_attribute("data-not-visible")
        proposed_eq = page.input_value("[data-testid=vision-input-equipment]").strip()
        print(f"  H1 model proposed equipment={proposed_eq!r}, not_visible={nv}", flush=True)
        page.click("[data-testid=vision-confirm-all]")
        page.wait_for_selector("[data-testid=vision-gate]")
        state = page.get_attribute("[data-testid=vision-gate]", "data-ready")
        blockers = page.locator("[data-testid=vision-blockers] li").all_inner_texts() if state == "false" else []
        check("B: gate locked with blockers listed", state == "false", "; ".join(blockers[:3]))
        shot(page, "vision-5-blurry-locked.png")

        # The technician reads the paper note and checks the machine id by hand.
        page.fill("[data-testid=vision-input-equipment]", "OP-210")
        # any remaining unconfirmed rows: confirm each (values already valid or typed by hand)
        for field in ["equipment", "station", "symptom", "severity", "status", "kind"]:
            btn = page.locator(f"[data-testid=vision-confirm-{field}]")
            if btn.is_enabled():
                # make sure select rows have a valid value before confirming
                if field == "severity" and not page.input_value("[data-testid=vision-input-severity]"):
                    page.select_option("[data-testid=vision-input-severity]", "2")
                if field == "status" and not page.input_value("[data-testid=vision-input-status]"):
                    page.select_option("[data-testid=vision-input-status]", "monitoring")
                if field == "kind" and not page.input_value("[data-testid=vision-input-kind]"):
                    page.select_option("[data-testid=vision-input-kind]", "quality")
                btn.click()
        page.wait_for_selector("[data-testid=vision-gate][data-ready=true]", timeout=10_000)
        check("B: confirming every row (station left blank) unlocks the gate", True)
        page.click("[data-testid=vision-save]")
        page.wait_for_selector("[data-testid=vision-saved]")
        shot(page, "vision-6-blurry-saved.png")

        data = page.evaluate("JSON.parse(window.localStorage.getItem('relay.workspace.v1'))")
        vision_entries = [e for e in data["entries"] if e.get("vision")]
        check("B: second photo entry saved", len(vision_entries) == 2, f"{len(vision_entries)} photo entries")
        if len(vision_entries) >= 2:
            v = [e for e in vision_entries if e["equipment"] == "OP-210"]
            check("B: human-entered equipment is saved", len(v) >= 1)
            if v:
                e = v[-1]
                check("B: blank station stays null and is flagged not visible", e["station"] is None and "station" in e["vision"]["notVisible"], f"station={e['station']}")
                corr = [c for c in e["vision"]["corrections"] if c["field"] == "equipment"]
                if proposed_eq.upper() != "OP-210":
                    check(
                        "B: human override of the equipment is recorded",
                        len(corr) == 1 and corr[0]["humanValue"].upper() == "OP-210",
                        json.dumps(corr, ensure_ascii=False),
                    )
                else:
                    check("B: no equipment correction needed (model value confirmed)", len(corr) == 0, f"model proposed {proposed_eq}")

        # ---------------- Flow C: unrelated photo (N1) ----------------
        print("== Flow C: N1 gauge photo ==", flush=True)
        page.click("button:has-text('Add another photo')")
        page.click("[data-testid=vision-sample-N1]")
        page.wait_for_selector("[data-testid=vision-read]:not([disabled])")
        t0 = time.time()
        page.click("[data-testid=vision-read]")
        wait_review(page, selector="[data-testid=vision-none]")
        print(f"  no-handover came back in {time.time()-t0:.1f}s", flush=True)
        check("C: 'No handover content' shown", page.locator("[data-testid=vision-none]").count() == 1)
        check("C: no save button exists for a stop photo", page.locator("[data-testid=vision-save]").count() == 0)
        shot(page, "vision-7-no-handover.png")
        data = page.evaluate("JSON.parse(window.localStorage.getItem('relay.workspace.v1'))")
        check("C: still exactly 2 entries after the stop photo", len([e for e in data["entries"] if e.get("vision")]) == 2)

        # ---------------- Flow D: ledger + handover brief ----------------
        print("== Flow D: ledger and brief ==", flush=True)
        page.click("button.nav-item:has-text('Shift log')")
        page.wait_for_selector(".entry")
        pills = page.locator(".pill.vision-pill").all_inner_texts()
        check("D: photo entries carry a 'from photo' badge", len(pills) >= 2, f"{len(pills)} badges")
        shot(page, "vision-8-ledger.png")

        page.click("button.nav-item:has-text('Handover')")
        page.wait_for_selector(".brief-head, .card")
        brief_text = page.locator(".content").inner_text()
        check("D: OP-140 photo entry appears on the Handover tab", "OP-140" in brief_text)
        shot(page, "vision-9-handover.png")

        browser.close()

    passed = sum(1 for _, ok, _ in results if ok)
    print(f"\nE2E RESULT: {passed}/{len(results)} checks passed")
    out = Path(__file__).resolve().parents[1] / "eval" / "e2e_results.json"
    out.write_text(json.dumps({"passed": passed, "total": len(results), "checks": [{"name": n, "ok": ok, "detail": d} for n, ok, d in results]}, ensure_ascii=False, indent=2), encoding="utf-8")
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
