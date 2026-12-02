"""Typeset the shared player's frames into an offline contact sheet."""
import json
import math
import sys
from pathlib import Path
from PIL import Image, ImageColor, ImageDraw, ImageFont

data = json.load(sys.stdin)
target = Path(sys.argv[1])
paper, ink, muted, rule = "#f6f2e7", "#233d36", "#50655a", "#babfae"
width, height = 1280, 800


def face(size, serif=False):
    names = ("Georgia.ttf", "DejaVuSerif.ttf") if serif else ("Arial.ttf", "DejaVuSans.ttf")
    for name in names:
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default(size=size)


def fit(draw, text, size, font):
    if draw.textlength(text, font=font) <= size:
        return text
    while text and draw.textlength(text + "…", font=font) > size:
        text = text[:-1]
    return text + "…"


palette = [ImageColor.getrgb(c) for c in data["palette"]]
prints = {}
for panel in data["art"]:
    art = Image.new("RGB", (64, 64))
    art.putdata([palette[i] for i in panel["pixels"]])
    prints[panel["id"]] = (panel, art)

max_count = max(1, *(f["count"] for f in data["frames"]))
cols = max(3, math.ceil(math.sqrt(max_count * 1.65)))
rows = math.ceil(max_count / cols)
cw, ch = (width - 80) // cols, 555 // rows
side = max(12, min(cw - 36, ch - 59))
header, body, small = face(48, True), face(21), face(15)
label = face(min(22, max(13, cw // 12)), True)
for i, frame in enumerate(data["frames"]):
    image = Image.new("RGB", (width, height), paper)
    draw = ImageDraw.Draw(image)
    draw.text((40, 22), "Shader Wall", font=header, fill=ink)
    draw.text((width - 40, 49), "WALL REPLAY", font=small, anchor="ra", fill=muted)
    draw.line((40, 99, width - 40, 99), fill=rule)
    draw.text((40, 116), frame["caption"], font=body, fill=ink)
    draw.text((width - 40, 120), frame["date"], font=small, anchor="ra", fill=muted)
    cards = [(prints[id][0], prints[id][1]) for id in frame["art"]]
    cards.extend((old, None) for old in frame["former"])
    for j, (panel, art) in enumerate(cards):
        x, y = 40 + (j % cols) * cw, 165 + (j // cols) * ch
        left = x + (cw - side) // 2
        draw.rectangle((x + 3, y, x + cw - 5, y + side + 12), fill="#e8e9dc", outline=rule)
        if art:
            image.paste(art.resize((side, side), Image.Resampling.NEAREST), (left, y + 6))
        else:
            draw.rectangle((left, y + 6, left + side, y + 6 + side), outline=muted, width=2)
            draw.text((left + side / 2, y + side / 2), "Former print", anchor="mm", font=small, fill=muted)
        draw.text((x + 3, y + side + 16), fit(draw, panel["title"], cw - 12, label), font=label, fill=ink)
        credit = f'{panel["id"].upper()} · {panel["byline"]}'
        draw.text((x + 4, y + side + 42), fit(draw, credit, cw - 12, small), font=small, fill=muted)
    draw.line((40, 730, width - 40, 730), fill=rule)
    draw.text((40, 748), f'{frame["count"]} print' + ("" if frame["count"] == 1 else "s"), font=body, fill=ink)
    draw.text((width - 40, 754), "Loopfunder  /  Shader Wall", anchor="ra", font=small, fill=muted)
    image.save(target / f"{i:05}.jpg", quality=94)
