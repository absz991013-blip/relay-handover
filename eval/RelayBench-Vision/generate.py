#!/usr/bin/env python3
"""RelayBench-Vision — synthetic plant-floor images for Relay Vision Intake.

Every image is generated from scratch (HTML-free, Pillow only) and contains
FICTIONAL data: no real HMI capture, no company document, no personal data.

    python3 eval/RelayBench-Vision/generate.py

Outputs deterministic PNGs to eval/RelayBench-Vision/images/.
Requires: pillow, numpy.  Fonts: system Noto Sans CJK KR + OFL handwriting fonts
in eval/RelayBench-Vision/fonts/ (see fonts/README.md).
"""
from __future__ import annotations

import math
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "images"
FONTS = ROOT / "fonts"

def _find(*candidates: str) -> str:
    for c in candidates:
        if Path(c).exists() or Path(c).expanduser().exists():
            return str(Path(c).expanduser())
    raise FileNotFoundError(f"No font found among: {candidates}")


NOTO_DIRS = [
    "/usr/share/fonts/pickle-hwp",
    "/usr/share/fonts/opentype/noto",
    "/usr/share/fonts/truetype/noto",
    "/usr/share/fonts/noto-cjk",
]


def noto(name: str) -> str:
    return _find(*[f"{d}/{name}" for d in NOTO_DIRS], f"{FONTS}/{name}")


NOTO_KR = noto("NotoSansCJKkr-Regular.ttf")
NOTO_MONO = noto("NotoSansMonoCJKkr-Regular.ttf")
NOTO_SERIF = noto("NotoSerifCJKkr-Regular.ttf")
PEN = str(FONTS / "NanumPenScript-Regular.ttf")
GAEGU = str(FONTS / "Gaegu-Regular.ttf")
GAEGU_B = str(FONTS / "Gaegu-Bold.ttf")

W, H = 1024, 768
rng = random.Random(20270102)
np_rng = np.random.default_rng(20270102)


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def text(draw: ImageDraw.ImageDraw, xy, s, f, fill, anchor="la"):
    draw.text(xy, s, font=f, fill=fill, anchor=anchor)


# --------------------------------------------------------------------------- #
# HMI screens (dark industrial panel)
# --------------------------------------------------------------------------- #
def hmi_base(title: str, right: str) -> tuple[Image.Image, ImageDraw.ImageDraw]:
    img = Image.new("RGB", (W, H), (11, 16, 24))
    d = ImageDraw.Draw(img)
    # top bar
    d.rectangle([0, 0, W, 74], fill=(22, 32, 46))
    text(d, (28, 37), title, font(NOTO_MONO, 28), (196, 212, 230), "lm")
    text(d, (W - 28, 37), right, font(NOTO_MONO, 28), (150, 190, 220), "rm")
    d.rectangle([0, 74, W, 77], fill=(60, 110, 160))
    return img, d


def e1_hmi_overheat() -> Image.Image:
    img, d = hmi_base("PT-2 ENGINE ASSEMBLY · LINE B", "02:41:13  03-JAN")
    text(d, (40, 120), "HMI · OP-140  BOLT RUNNER #3", font(NOTO_MONO, 34), (140, 170, 200))
    # alarm banner
    d.rectangle([36, 190, W - 36, 470], fill=(92, 14, 14), outline=(255, 70, 70), width=4)
    text(d, (70, 232), "ALARM", font(NOTO_MONO, 38), (255, 170, 160))
    text(d, (70, 300), "E-204  SERVO OVERHEAT", font(NOTO_MONO, 72), (255, 255, 255))
    text(d, (70, 400), "AXIS 2 DRIVE · MOTOR TEMP 96 °C", font(NOTO_MONO, 34), (255, 205, 195))
    # status block
    d.rectangle([36, 510, 500, 640], fill=(64, 18, 18), outline=(230, 90, 80), width=3)
    text(d, (64, 542), "STATE", font(NOTO_MONO, 26), (240, 160, 150))
    text(d, (64, 578), "ACTIVE", font(NOTO_MONO, 56), (255, 90, 80))
    d.rectangle([530, 510, W - 36, 640], fill=(70, 46, 10), outline=(240, 170, 40), width=3)
    text(d, (558, 542), "LINE STATUS", font(NOTO_MONO, 26), (240, 190, 110))
    text(d, (558, 578), "STOPPED", font(NOTO_MONO, 56), (255, 200, 70))
    # footer
    d.rectangle([0, 690, W, H], fill=(20, 28, 40))
    text(d, (28, 728), "ALARM LIST", font(NOTO_MONO, 28), (120, 150, 180), "lm")
    text(d, (W - 28, 728), "ACKNOWLEDGE", font(NOTO_MONO, 28), (90, 150, 220), "rm")
    return img


def h2_alarm_list(rotate: bool = True) -> Image.Image:
    img, d = hmi_base("PT-2 LINE B · ALARM HISTORY", "02:44:02  03-JAN")
    text(d, (40, 110), "ALARM LIST — LAST 4 HOURS", font(NOTO_MONO, 36), (190, 205, 220))
    rows = [
        ("ACTIVE", "02:38", "OP-140", "SERVO OVERHEAT", "E-204", "LINE STOP", (120, 20, 20), (255, 90, 80)),
        ("CLEARED", "00:12", "CV-07", "CONVEYOR JAM", "E-118", "CLEARED 00:19", (26, 40, 56), (140, 170, 190)),
        ("CLEARED", "23:40", "LK-03", "LEAK TEST FAIL", "E-233", "CLEARED 23:52", (26, 40, 56), (140, 170, 190)),
        ("CLEARED", "22:05", "PR-210", "DIE CLAMP LOW", "E-071", "CLEARED 22:07", (26, 40, 56), (140, 170, 190)),
    ]
    y = 170
    for state, t, eq, sym, code, note, bg, fg in rows:
        d.rectangle([36, y, W - 36, y + 112], fill=bg, outline=fg, width=2)
        text(d, (58, y + 22), f"{t}  {eq}", font(NOTO_MONO, 34), fg)
        text(d, (58, y + 64), f"{code}  {sym}", font(NOTO_MONO, 34), (235, 240, 245))
        d.rectangle([620, y + 18, 800, y + 94], fill=fg)
        text(d, (710, y + 56), state, font(NOTO_MONO, 30), (12, 16, 22), "mm")
        text(d, (W - 54, y + 56), note, font(NOTO_MONO, 26), fg, "rm")
        y += 128
    text(d, (40, y + 14), "SELECT AN ALARM TO VIEW DETAIL", font(NOTO_MONO, 26), (110, 140, 165))
    if rotate:
        img = img.rotate(-90, expand=True)
        img = add_glare(img, cx=0.62, cy=0.35, radius=0.5, strength=0.62)
    return img


def h3_cropped_alarm() -> Image.Image:
    # Full screen first, then keep only the left/top part: the station value sits
    # off the right edge and the state row falls below the bottom edge.
    img, d = hmi_base("PT-2 ENGINE ASSEMBLY · LINE B", "05:12:40  03-JAN")
    text(d, (40, 120), "HMI · ALARM DETAIL", font(NOTO_MONO, 34), (140, 170, 200))
    d.rectangle([36, 186, W - 36, 470], fill=(70, 42, 10), outline=(240, 150, 40), width=4)
    text(d, (70, 224), "ALARM", font(NOTO_MONO, 38), (255, 200, 130))
    text(d, (70, 292), "E-118  CONVEYOR JAM", font(NOTO_MONO, 64), (255, 255, 255))
    text(d, (70, 384), "TRANSFER CONVEYOR · PHOTO-EYE BLOCKED", font(NOTO_MONO, 30), (250, 215, 170))
    d.rectangle([36, 500, 540, 620], fill=(24, 36, 52), outline=(80, 120, 160), width=2)
    text(d, (64, 532), "EQUIPMENT", font(NOTO_MONO, 26), (130, 160, 190))
    text(d, (64, 566), "CV-07", font(NOTO_MONO, 52), (235, 242, 250))
    d.rectangle([600, 500, W - 36, 620], fill=(24, 36, 52), outline=(80, 120, 160), width=2)
    text(d, (628, 532), "TRANSFER STATION", font(NOTO_MONO, 26), (130, 160, 190))
    text(d, (628, 566), "OP-210", font(NOTO_MONO, 52), (235, 242, 250))
    d.rectangle([36, 660, W - 36, 730], fill=(20, 28, 40))
    text(d, (64, 695), "STATE", font(NOTO_MONO, 26), (130, 160, 190))
    text(d, (170, 688), "ACTIVE — UNACKNOWLEDGED", font(NOTO_MONO, 30), (255, 120, 100))
    # Crop: station box (x>=600) is outside, state row (y>=660) is outside.
    cropped = img.crop((0, 0, 575, 640))
    # Simulate a phone photo of the partial screen: slight tilt + blur.
    cropped = cropped.rotate(2.0, expand=True, fillcolor=(8, 10, 14))
    cropped = cropped.filter(ImageFilter.GaussianBlur(0.6))
    return cropped


def n2_ambiguous_alarms() -> Image.Image:
    img, d = hmi_base("PT-2 LINE B · ALARM HISTORY", "02:39:55  03-JAN")
    text(d, (40, 110), "ALARM LIST — RECENT", font(NOTO_MONO, 36), (190, 205, 220))
    rows = [
        ("02:38", "OP-140", "SERVO OVERHEAT", "E-204"),
        ("02:37", "OP-140", "SERVO OVERHEAT", "E-204"),
    ]
    y = 178
    for t, eq, sym, code in rows:
        d.rectangle([36, y, W - 36, y + 130], fill=(40, 34, 26), outline=(150, 150, 150), width=2)
        text(d, (58, y + 22), f"{t}  {eq}", font(NOTO_MONO, 36), (230, 235, 240))
        text(d, (58, y + 72), f"{code}  {sym}", font(NOTO_MONO, 36), (230, 235, 240))
        # the state cell is small and smudged on purpose
        d.rectangle([720, y + 24, 960, y + 104], fill=(70, 70, 70))
        text(d, (840, y + 64), "A?T?VE", font(NOTO_MONO, 30), (135, 135, 135), "mm")
        y += 150
    text(d, (40, y + 18), "STATE COLUMN UNCLEAR — VERIFY AT PANEL", font(NOTO_MONO, 26), (110, 140, 165))
    img = img.filter(ImageFilter.GaussianBlur(0.8))
    img = add_glare(img, cx=0.3, cy=0.5, radius=0.45, strength=0.35)
    return img


def c1_korean_hmi() -> Image.Image:
    img, d = hmi_base("PT-2 ENGINE ASSEMBLY · LINE B", "01:18:07  03-JAN")
    text(d, (40, 116), "HMI · OP-210  PISTON RING INSERTION", font(NOTO_MONO, 32), (140, 170, 200))
    d.rectangle([36, 186, W - 36, 450], fill=(72, 44, 10), outline=(245, 170, 50), width=4)
    text(d, (70, 222), "알람  E-311", font(NOTO_MONO, 38), (255, 205, 130))
    text(d, (70, 286), "링 삽입 불량 간헐 발생", font(NOTO_MONO, 64), (255, 255, 255))
    text(d, (70, 376), "PISTON RING INSERTION FAIL · 2/50", font(NOTO_MONO, 32), (250, 220, 170))
    d.rectangle([36, 486, 500, 630], fill=(24, 36, 52), outline=(80, 120, 160), width=2)
    text(d, (64, 518), "설비 / EQUIPMENT", font(NOTO_MONO, 26), (130, 160, 190))
    text(d, (64, 556), "OP-210", font(NOTO_MONO, 56), (235, 242, 250))
    d.rectangle([530, 486, W - 36, 630], fill=(54, 20, 20), outline=(230, 100, 90), width=2)
    text(d, (558, 518), "상태 / STATE", font(NOTO_MONO, 26), (240, 165, 155))
    text(d, (558, 556), "발생 · OPEN", font(NOTO_MONO, 52), (255, 110, 100))
    return img


# --------------------------------------------------------------------------- #
# Paper documents
# --------------------------------------------------------------------------- #
def paper(w: int = W, h: int = H, lined: bool = False, tone=(246, 242, 232)) -> Image.Image:
    arr = np.zeros((h, w, 3), dtype=np.float32)
    arr[:] = tone
    noise = np_rng.normal(0, 5.0, (h, w, 1))
    arr += noise
    # soft lighting gradient
    yy, xx = np.mgrid[0:h, 0:w]
    grad = 1.0 - 0.10 * ((xx / w - 0.35) ** 2 + (yy / h - 0.3) ** 2)
    arr *= grad[..., None]
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(img)
    if lined:
        for y in range(150, h - 30, 78):
            d.line([(40, y), (w - 40, y)], fill=(196, 204, 215), width=2)
        d.line([(110, 24), (110, h - 24)], fill=(226, 170, 170), width=2)
    return img


def photo_degrade(img: Image.Image, brightness=1.0, blur=0.5, rotate=0.0, fill=(58, 52, 44)) -> Image.Image:
    if rotate:
        img = img.rotate(rotate, expand=True, resample=Image.BICUBIC, fillcolor=fill)
    if brightness != 1.0:
        img = ImageEnhance.Brightness(img).enhance(brightness)
        img = ImageEnhance.Contrast(img).enhance(0.95)
    if blur:
        img = img.filter(ImageFilter.GaussianBlur(blur))
    return img


def e2_work_order() -> Image.Image:
    img = paper(lined=False, tone=(244, 244, 240))
    d = ImageDraw.Draw(img)
    ink = (28, 30, 36)
    text(d, (60, 52), "작업지시서 / WORK ORDER", font(NOTO_SERIF, 46), ink)
    d.line([(60, 118), (W - 60, 118)], fill=ink, width=3)
    meta = [
        ("WO NO.", "WO-2027-0102-14", 150),
        ("LINE", "PT-2 ENGINE ASSEMBLY · LINE B", 204),
        ("STATION", "OP-210  PISTON RING INSERTION", 258),
        ("DATE / SHIFT", "03-JAN   NIGHT (C)", 312),
    ]
    for label, val, y in meta:
        text(d, (64, y), label, font(NOTO_MONO, 24), (90, 96, 108))
        text(d, (270, y - 6), val, font(NOTO_MONO, 34), ink)
    d.rectangle([56, 376, W - 56, 590], outline=ink, width=3)
    text(d, (78, 392), "DEFECT / 불량 내용", font(NOTO_MONO, 26), (90, 96, 108))
    text(d, (78, 440), "LEAK TEST REJECT — 3 units", font(NOTO_MONO, 42), ink)
    text(d, (78, 500), "리크테스트 불량 3회 (front cover seam)", font(NOTO_KR, 34), ink)
    text(d, (78, 548), "ACTION: JIG CLEANED · RE-TEST RUNNING", font(NOTO_MONO, 30), ink)
    d.rectangle([56, 616, 420, 706], fill=(252, 238, 200), outline=ink, width=2)
    text(d, (78, 630), "STATUS", font(NOTO_MONO, 22), (90, 96, 108))
    text(d, (78, 658), "조치중 (MONITORING)", font(NOTO_KR, 34), (140, 30, 20))
    text(d, (W - 60, 720), "FORM PT2-WO-11", font(NOTO_MONO, 22), (120, 124, 134), "rm")
    img = photo_degrade(img, brightness=0.94, blur=0.4, rotate=-1.6)
    return img


def e3_handwritten_ko() -> Image.Image:
    img = paper(lined=True, tone=(248, 243, 228))
    d = ImageDraw.Draw(img)
    ink = (28, 34, 74)
    x = 132
    text(d, (x, 58), "야간조 교대메모", font(PEN, 62), ink)
    text(d, (x, 148), "03:20  OP-210 리크테스트 불량 3회", font(PEN, 58), ink)
    text(d, (x, 240), "지그 청소 후 재검사 중", font(PEN, 58), ink)
    text(d, (x, 332), "조치중 · 계속 지켜보는 중", font(PEN, 58), (150, 30, 24))
    text(d, (x, 440), "다음 교대 확인 바람", font(PEN, 54), ink)
    img = photo_degrade(img, brightness=0.97, blur=0.35, rotate=-0.8)
    return img


def h1_blurry_dark_note() -> Image.Image:
    img = paper(lined=True, tone=(228, 222, 205))
    d = ImageDraw.Draw(img)
    ink = (22, 26, 52)
    x = 122
    text(d, (x, 58), "새벽 02:10", font(GAEGU_B, 56), ink)
    h1_font = font(GAEGU, 58)
    text(d, (x, 150), "OP-140  리크테스트 불량 3회", h1_font, ink)
    # smudge over the equipment number -> unreadable equipment id
    box = d.textbbox((x, 150), "OP-140", font=h1_font)
    sm = Image.new("L", img.size, 0)
    sd = ImageDraw.Draw(sm)
    sd.rounded_rectangle([box[0] - 16, box[1] - 18, box[2] + 8, box[3] + 16], radius=40, fill=255)
    sm = sm.filter(ImageFilter.GaussianBlur(18))
    dirty = Image.new("RGB", img.size, (58, 56, 64))
    dirty = dirty.filter(ImageFilter.GaussianBlur(9))
    img = Image.composite(dirty, img, sm)
    d = ImageDraw.Draw(img)
    # cross the unreadable id out with pen strokes, the way a floor note gets redacted
    stroke_y = [box[1] + 14, box[1] + 34, box[3] - 6]
    for index, sy in enumerate(stroke_y):
        pts = []
        step = 14
        for gx in range(int(box[0] - 18), int(box[2] + 14), step):
            gy = sy + ((gx // step + index) % 2) * 10 - 5
            pts.append((gx, gy))
        d.line(pts, fill=(34, 36, 58), width=10, joint="curve")
    text(d, (x, 250), "토크 드리프트 의심", font(GAEGU, 58), ink)
    text(d, (x, 350), "조치중", font(GAEGU, 62), (120, 24, 20))
    text(d, (x, 470), "지그 청소함 · 재확인 필요", font(GAEGU, 52), ink)
    # heavy low light + blur + tilt
    arr = np.asarray(img).astype(np.float32)
    h, w = arr.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    vign = 1.0 - 0.75 * (((xx / w - 0.5) ** 2 + (yy / h - 0.5) ** 2) * 2.0)
    arr *= np.clip(vign, 0.25, 1.0)[..., None] * 0.62
    arr += np_rng.normal(0, 7.0, arr.shape)
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
    img = img.filter(ImageFilter.GaussianBlur(1.7))
    img = img.rotate(3.5, expand=True, resample=Image.BICUBIC, fillcolor=(18, 18, 22))
    return img


def h4_ambiguous_status() -> Image.Image:
    img = paper(lined=True, tone=(247, 244, 235))
    d = ImageDraw.Draw(img)
    ink = (30, 34, 40)
    x = 126
    text(d, (x, 66), "OP-140 #3 토크 드리프트 5 Nm", font(GAEGU, 62), ink)
    text(d, (x, 170), "어제 저녁 재조정함 (재영점)", font(GAEGU, 58), ink)
    text(d, (x, 274), "확인 필요", font(GAEGU_B, 68), (140, 30, 20))
    text(d, (x, 380), "다음 교대에서 확인 바람", font(GAEGU, 58), ink)
    img = photo_degrade(img, brightness=0.98, blur=0.3, rotate=1.1)
    return img


def c2_safety_note() -> Image.Image:
    img = paper(lined=True, tone=(250, 246, 234))
    d = ImageDraw.Draw(img)
    ink = (30, 30, 36)
    x = 126
    text(d, (x, 62), "안전 메모 / SAFETY", font(GAEGU_B, 60), ink)
    text(d, (x, 166), "OP-210 통로 쿨런트 누유", font(GAEGU, 58), ink)
    text(d, (x, 268), "미끄럼 위험 · 바닥 닦음", font(GAEGU, 58), ink)
    text(d, (x, 370), "드립팬 교체 필요 · open", font(GAEGU, 58), (150, 26, 20))
    img = photo_degrade(img, brightness=0.97, blur=0.35, rotate=-1.2)
    return img


def c3_change_note() -> Image.Image:
    img = paper(lined=True, tone=(246, 243, 232))
    d = ImageDraw.Draw(img)
    ink = (26, 30, 42)
    x = 126
    text(d, (x, 62), "교대 메모 18:30", font(PEN, 60), ink)
    text(d, (x, 160), "OP-140 #3 볼트 소켓 교체", font(PEN, 58), ink)
    text(d, (x, 252), "신품 12908-2GGA0", font(PEN, 58), ink)
    text(d, (x, 344), "첫 50대 확인 필요 · 조치완료", font(PEN, 56), (140, 30, 24))
    img = photo_degrade(img, brightness=0.96, blur=0.4, rotate=0.7)
    return img


# --------------------------------------------------------------------------- #
# Non-handover photos / effects
# --------------------------------------------------------------------------- #
def n1_gauge_photo(glare: bool = False) -> Image.Image:
    """Analog pressure gauge on a pipe — a real photo subject with no handover content."""
    img = Image.new("RGB", (W, H), (62, 68, 74))
    d = ImageDraw.Draw(img)
    # pipe band
    d.rectangle([0, 430, W, 620], fill=(96, 104, 110))
    d.rectangle([0, 430, W, 446], fill=(140, 148, 154))
    d.rectangle([0, 604, W, 620], fill=(50, 56, 62))
    # gauge body
    cx, cy, r = 512, 330, 250
    d.ellipse([cx - r - 16, cy - r - 16, cx + r + 16, cy + r + 16], fill=(178, 182, 186))
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(244, 244, 238))
    for i in range(0, 11):
        a = math.radians(135 + i * 27)
        x1 = cx + math.cos(a) * (r - 30)
        y1 = cy + math.sin(a) * (r - 30)
        x2 = cx + math.cos(a) * (r - 62)
        y2 = cy + math.sin(a) * (r - 62)
        d.line([(x1, y1), (x2, y2)], fill=(30, 30, 30), width=5)
        tx = cx + math.cos(a) * (r - 98)
        ty = cy + math.sin(a) * (r - 98)
        text(d, (tx, ty), str(i), font(NOTO_MONO, 30), (30, 30, 30), "mm")
    text(d, (cx, cy + 96), "MPa", font(NOTO_MONO, 34), (40, 40, 40), "mm")
    text(d, (cx, cy - 120), "AIR PRESSURE", font(NOTO_MONO, 28), (60, 60, 60), "mm")
    # needle at 0.6
    a = math.radians(135 + 6 * 27)
    d.line([(cx, cy), (cx + math.cos(a) * (r - 50), cy + math.sin(a) * (r - 50))], fill=(190, 30, 30), width=9)
    d.ellipse([cx - 18, cy - 18, cx + 18, cy + 18], fill=(40, 40, 40))
    if glare:
        img = add_glare(img, cx=0.45, cy=0.4, radius=0.35, strength=0.5)
    img = photo_degrade(img, brightness=0.9, blur=0.9, rotate=2.5)
    return img


def add_glare(img: Image.Image, cx: float, cy: float, radius: float, strength: float) -> Image.Image:
    arr = np.asarray(img).astype(np.float32)
    h, w = arr.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    d2 = ((xx / w - cx) ** 2 + (yy / h - cy) ** 2) / (radius ** 2)
    glow = np.exp(-d2 * 2.4) * strength * 255.0
    arr = arr + glow[..., None]
    # a soft diagonal streak like a window reflection
    streak = np.exp(-(((xx / w) * 0.8 + (yy / h) * 0.6 - 0.72) ** 2) * 90) * strength * 70.0
    arr = arr + streak[..., None]
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))


# --------------------------------------------------------------------------- #
def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    images = {
        "E1_hmi_overheat.png": e1_hmi_overheat(),
        "E2_work_order.png": e2_work_order(),
        "E3_handwritten_ko.png": e3_handwritten_ko(),
        "H1_blurry_dark_note.png": h1_blurry_dark_note(),
        "H2_alarm_list_rotated_glare.png": h2_alarm_list(rotate=True),
        "H3_cropped_alarm.png": h3_cropped_alarm(),
        "H4_ambiguous_status.png": h4_ambiguous_status(),
        "N1_gauge_photo.png": n1_gauge_photo(),
        "N2_ambiguous_alarms.png": n2_ambiguous_alarms(),
        "C1_korean_hmi.png": c1_korean_hmi(),
        "C2_safety_note.png": c2_safety_note(),
        "C3_change_note.png": c3_change_note(),
    }
    for name, img in images.items():
        path = OUT / name
        img.save(path, optimize=True)
        print(f"{name:36s} {img.size[0]}x{img.size[1]}  {path.stat().st_size/1024:.0f} KB")


if __name__ == "__main__":
    main()
