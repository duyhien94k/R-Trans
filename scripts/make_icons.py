#!/usr/bin/env python3
"""Tạo logo/icon R-Trans từ file gốc Lily gửi.

Đầu vào (3 file PNG nền trắng):
  logo ngang  : dấu R + chữ R-Trans / Dictionary & Translation
  icon sáng   : icon vuông nền trắng (giao diện sáng)
  icon tối    : icon vuông nền xanh đậm (giao diện tối + icon app)

Xuất: public/logo-{light,dark}.png, public/icon-{light,dark}.png,
public/icons/* (PWA), src-tauri/icons/* (PC), mipmap Android.
Logo tối: đổi phần chữ sang trắng, giữ nguyên dấu R xanh.
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
NAVY = (13, 27, 62, 255)


def trim_white(im: Image.Image, pad: int = 8) -> Image.Image:
    gray = im.convert("L")
    mask = gray.point(lambda v: 255 if v < 248 else 0)
    bbox = mask.getbbox()
    if not bbox:
        return im
    x0, y0, x1, y1 = bbox
    return im.crop((max(0, x0 - pad), max(0, y0 - pad),
                    min(im.width, x1 + pad), min(im.height, y1 + pad)))


def white_to_alpha(im: Image.Image) -> Image.Image:
    im = im.convert("RGBA")
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, _ = px[x, y]
            m = min(r, g, b)
            a = max(0, min(255, int((250 - m) / 28 * 255)))
            px[x, y] = (r, g, b, a)
    return im


def logo_dark(im: Image.Image) -> Image.Image:
    """Chữ navy/xám (phần bên phải dấu R) -> trắng/xám sáng."""
    im = im.copy()
    px = im.load()
    text_x = int(im.width * 0.30)
    for y in range(im.height):
        for x in range(text_x, im.width):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            if max(r, g, b) - min(r, g, b) < 60:  # chữ navy/xám, không phải dấu R xanh
                lum = (r + g + b) / 3
                v = 255 if lum < 90 else 205
                px[x, y] = (v, v, v, a)
    return im


def square_icon(im: Image.Image) -> Image.Image:
    """Cắt viền trắng thừa quanh bo góc, góc ngoài trong suốt."""
    im = trim_white(im.convert("RGB"), pad=0)
    size = max(im.width, im.height)
    canvas = Image.new("RGB", (size, size), (255, 255, 255))
    canvas.paste(im, ((size - im.width) // 2, (size - im.height) // 2))
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, size - 1, size - 1], radius=int(size * 0.225), fill=255)
    out = canvas.convert("RGBA")
    out.putalpha(mask)
    return out


def resize(im: Image.Image, size: int) -> Image.Image:
    return im.resize((size, size), Image.LANCZOS)


def save(im: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    im.save(path)
    print("OK", path.relative_to(ROOT), im.size)


def main() -> None:
    logo_src, light_src, dark_src = (Image.open(p) for p in sys.argv[1:4])

    logo = white_to_alpha(trim_white(logo_src.convert("RGB")))
    logo_light = logo.resize((1200, round(1200 * logo.height / logo.width)), Image.LANCZOS)
    save(logo_light, ROOT / "public/logo-light.png")
    save(logo_dark(logo_light), ROOT / "public/logo-dark.png")

    icon_light = square_icon(light_src)
    icon_dark = square_icon(dark_src)
    save(resize(icon_light, 512), ROOT / "public/icon-light.png")
    save(resize(icon_dark, 512), ROOT / "public/icon-dark.png")

    # PWA: icon chính bản xanh đậm; maskable nền xanh full-bleed, icon trong vùng an toàn.
    for size in (128, 192, 256, 512):
        save(resize(icon_dark, size), ROOT / f"public/icons/icon-{size}.png")
    margin = int(min(icon_dark.width, icon_dark.height) * 0.085)
    cropped = icon_dark.crop((margin, margin, icon_dark.width - margin, icon_dark.height - margin))
    maskable = resize(cropped, 512).convert("RGB")
    save(maskable, ROOT / "public/icons/icon-maskable-512.png")

    # PC (Tauri): png + ico + icns từ bản xanh đậm.
    icons = ROOT / "src-tauri/icons"
    save(resize(icon_dark, 32), icons / "32x32.png")
    save(resize(icon_dark, 128), icons / "128x128.png")
    save(resize(icon_dark, 256), icons / "128x128@2x.png")
    save(resize(icon_dark, 512), icons / "icon.png")
    resize(icon_dark, 256).save(
        icons / "icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48),
                                   (64, 64), (128, 128), (256, 256)])
    print("OK src-tauri/icons/icon.ico")
    resize(icon_dark, 1024).save(icons / "icon.icns")
    print("OK src-tauri/icons/icon.icns")

    # Android: legacy + round + foreground adaptive (icon trong vùng an toàn).
    res = ROOT / "src-tauri/gen/android/app/src/main/res"
    for density, legacy, fg in [("mdpi", 48, 108), ("hdpi", 72, 162),
                                ("xhdpi", 96, 216), ("xxhdpi", 144, 324),
                                ("xxxhdpi", 192, 432)]:
        folder = res / f"mipmap-{density}"
        save(resize(icon_dark, legacy), folder / "ic_launcher.png")
        round_mask = Image.new("L", (legacy, legacy), 0)
        ImageDraw.Draw(round_mask).ellipse([0, 0, legacy - 1, legacy - 1], fill=255)
        round_icon = resize(icon_dark, legacy)
        round_icon.putalpha(round_mask)
        save(round_icon, folder / "ic_launcher_round.png")
        foreground = Image.new("RGBA", (fg, fg), (0, 0, 0, 0))
        inner = resize(icon_dark, round(fg * 0.72))
        foreground.alpha_composite(inner, ((fg - inner.width) // 2,) * 2)
        save(foreground, folder / "ic_launcher_foreground.png")


if __name__ == "__main__":
    main()
