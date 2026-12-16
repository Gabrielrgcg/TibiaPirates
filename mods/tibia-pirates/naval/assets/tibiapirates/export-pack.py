"""Export imagegen sources without repainting: nearest-neighbor scaling and padding.

Usage: py export-pack.py --source-dir <directory containing generated source PNGs>
Generation receipts name source files; prompts.json contains the exact art briefs.
"""

import argparse
import hashlib
import html
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps


ROOT = Path(__file__).resolve().parent
BG = (17, 43, 51)
CREAM = (244, 228, 192)


def read_json(name):
    return json.loads((ROOT / name).read_text(encoding="utf-8"))


def save_json(name, value):
    (ROOT / name).write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def export_asset(asset, receipt, source_dir):
    source = source_dir / receipt["sourceFile"]
    with Image.open(source) as raw:
        raw.load()
        image = raw.convert("RGBA")
    size = (asset["width"], asset["height"])
    if asset["transparent"]:
        alpha = image.getchannel("A")
        if alpha.getextrema() != (0, 255):
            raise ValueError(f"{asset['id']}: expected genuine transparent and opaque pixels")
        image = image.crop(alpha.getbbox())
        pad = 32 if asset["category"] == "brand" else 16 if asset["category"] == "portraits" else 4
        fitted = ImageOps.contain(image, (size[0] - pad * 2, size[1] - pad * 2), Image.Resampling.NEAREST)
        result = Image.new("RGBA", size)
        result.paste(fitted, ((size[0] - fitted.width) // 2, (size[1] - fitted.height) // 2))
    else:
        result = Image.new("RGBA", image.size, BG + (255,))
        result.alpha_composite(image)
        result = ImageOps.fit(result.convert("RGB"), size, method=Image.Resampling.NEAREST)
    target = ROOT / asset["file"]
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.suffix == ".webp":
        result.save(target, "WEBP", lossless=True, method=4)
    else:
        result.save(target, "PNG", optimize=True)
    return {
        "id": asset["id"], "category": asset["category"], "file": asset["file"],
        "purpose": asset["purpose"], "width": size[0], "height": size[1],
        "transparent": asset["transparent"], "bytes": target.stat().st_size,
        "sha256": digest(target), "sourceFile": source.name, "sourceSha256": digest(source),
        "promptFile": "prompts.json", "promptId": asset["id"],
        "referenceIds": receipt.get("referenceIds", []),
        **({"caption": asset["caption"]} if "caption" in asset else {}),
    }


def font(size=14):
    return ImageFont.load_default(size=size)


def paste_fit(sheet, path, rect):
    x, y, width, height = rect
    with Image.open(path) as image:
        fitted = ImageOps.contain(image.convert("RGBA"), (width, height), Image.Resampling.NEAREST)
        sheet.paste(fitted, (x + (width - fitted.width) // 2, y + (height - fitted.height) // 2), fitted)


def contact_sheet(assets):
    sheet = Image.new("RGB", (1440, 2300), BG)
    draw = ImageDraw.Draw(sheet)
    draw.text((24, 12), "TIBIAPIRATES / SOLO GAMEPLAY ART / 36 ASSETS", fill=CREAM, font=font(22))
    logo = next(a for a in assets if a["category"] == "brand")
    paste_fit(sheet, ROOT / logo["file"], (24, 45, 1392, 215))
    y = 280
    groups = [("portraits", 5, 270), ("warnings", 8, 155), ("repairs", 8, 155), ("introduction", 3, 295), ("tutorial", 4, 230)]
    for category, columns, cell_height in groups:
        draw.text((16, y), category.upper(), fill=CREAM, font=font(18))
        y += 30
        group = [a for a in assets if a["category"] == category]
        cell_width = 1440 // columns
        for i, asset in enumerate(group):
            x, top = (i % columns) * cell_width, y + (i // columns) * cell_height
            if category in ("warnings", "repairs"):
                rect = (x + (cell_width - 96) // 2, top + 4, 96, 96)
            else:
                rect = (x + 8, top, cell_width - 16, cell_height - 42)
            paste_fit(sheet, ROOT / asset["file"], rect)
            label = asset["id"].replace(category.rstrip("s") + "-", "").replace("tutorial-", "").replace("intro-", "").replace("repair-", "").replace("warning-", "")
            draw.text((x + 8, top + cell_height - 32), label, fill=CREAM, font=font(13))
        y += ((len(group) + columns - 1) // columns) * cell_height + 12
    sheet.crop((0, 0, 1440, min(y, sheet.height))).save(ROOT / "contact-sheet.webp", "WEBP", quality=90, method=4)


def icon_review(assets):
    icons = [a for a in assets if a["category"] in ("warnings", "repairs")]
    sheet = Image.new("RGB", (1440, 760), BG)
    draw = ImageDraw.Draw(sheet)
    draw.text((16, 10), "NATIVE ICON REVIEW / 96px + 48px + 32px", fill=CREAM, font=font(20))
    for i, asset in enumerate(icons):
        x, y = (i % 4) * 360 + 12, (i // 4) * 175 + 48
        with Image.open(ROOT / asset["file"]) as image:
            for size, offset in ((96, 0), (48, 116), (32, 184)):
                small = image.convert("RGBA").resize((size, size), Image.Resampling.NEAREST)
                sheet.paste(small, (x + offset, y + (96 - size) // 2), small)
                draw.text((x + offset, y + 101), str(size), fill=CREAM, font=font(12))
        draw.text((x, y + 125), asset["id"], fill=CREAM, font=font(13))
    sheet.save(ROOT / "icons-review.webp", "WEBP", lossless=True, method=4)


def gallery(assets):
    cards = []
    for asset in assets:
        title = html.escape(asset["id"])
        path = html.escape(asset["file"], quote=True)
        purpose = html.escape(asset["purpose"])
        caption = html.escape(asset.get("caption", ""))
        cards.append(f'<article class="{asset["category"]}"><a href="{path}"><img src="{path}" alt="{purpose}" loading="lazy"></a><h2>{title}</h2><p>{purpose}</p><small>{asset["width"]} × {asset["height"]} · {asset["bytes"]:,} bytes</small><p>{caption}</p></article>')
    document = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TibiaPirates · Solo art pack</title><style>body{margin:24px;background:#112b33;color:#f4e4c0;font:16px/1.5 system-ui}h1{margin:0}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:20px}article{padding:18px;background:#183943;border:1px solid #52706c;border-radius:10px}h2{font-size:16px;overflow-wrap:anywhere}img{width:100%;height:220px;object-fit:contain;image-rendering:pixelated}article.warnings img,article.repairs img{width:96px;height:96px}.brand{grid-column:1/-1}a{color:#e9bd65}small{color:#b7cbc4}</style><h1>TibiaPirates</h1><p>36 original images · painted pixel art · solo sea exploration</p><p><a href="contact-sheet.webp">Contact sheet</a> · <a href="icons-review.webp">Icons at 96, 48 and 32 pixels</a> · <a href="manifest.json">Manifest</a> · <a href="prompts.json">Exact prompts</a></p><main>' + ''.join(cards) + '</main></html>\n'
    (ROOT / "index.html").write_text(document, encoding="utf-8")


def validate(assets):
    if len(assets) != 36 or len({a["id"] for a in assets}) != 36:
        raise ValueError("Expected 36 unique assets")
    if len({a["sha256"] for a in assets}) != 36:
        raise ValueError("Expected 36 distinct exported images")
    issues = []
    for asset in assets:
        path = ROOT / asset["file"]
        with Image.open(path) as image:
            image.load()
            if image.size != (asset["width"], asset["height"]):
                issues.append(asset["id"] + ": size mismatch")
            if asset["transparent"]:
                alpha = image.convert("RGBA").getchannel("A")
                if alpha.getextrema() != (0, 255):
                    issues.append(asset["id"] + ": missing transparency")
                if any(alpha.getpixel(p) for p in ((0, 0), (image.width - 1, 0), (0, image.height - 1), (image.width - 1, image.height - 1))):
                    issues.append(asset["id"] + ": occupied transparent corner")
        if digest(path) != asset["sha256"]:
            issues.append(asset["id"] + ": hash mismatch")
    if issues:
        raise ValueError("\n".join(issues))
    return {"assets": len(assets), "dimensions": "pass", "transparency": "pass", "hashes": "pass", "totalBytes": sum(a["bytes"] for a in assets)}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source-dir", type=Path)
    parser.add_argument("--validate-only", action="store_true")
    args = parser.parse_args()
    if args.validate_only:
        print(json.dumps(validate(read_json("manifest.json")["assets"])))
        return
    if args.source_dir is None:
        parser.error("--source-dir is required for export")
    briefs = read_json("prompts.json")["assets"]
    receipts = {a["id"]: a for a in read_json("generation.json")["assets"]}
    assets = [export_asset(asset, receipts[asset["id"]], args.source_dir) for asset in briefs]
    result = validate(assets)
    save_json("manifest.json", {"pack": "TibiaPirates solo gameplay", "version": 1, "mode": "built-in image_gen", "assetCount": 36, "assets": assets})
    save_json("tutorial-copy.json", {"language": "en", "steps": [{"id": a["id"], "image": a["file"], "title": a["purpose"], "text": a["caption"]} for a in assets if "caption" in a]})
    contact_sheet(assets)
    icon_review(assets)
    gallery(assets)
    print(json.dumps(result))


if __name__ == "__main__":
    main()
