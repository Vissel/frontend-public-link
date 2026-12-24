#!/usr/bin/env python3
"""
Render PublicLink promo shorts from REAL app screenshots (video_assets/standard-product/).
Three 10-second 9:16 shorts, no person on screen:

  video-3-seller-journey.mp4  - register -> create link -> share QR  ("3 buoc ra don")
  video-4-buyer-order.mp4     - buyer opens link -> orders -> seller sees order
  video-5-minimal-fee.mp4     - 0d trial plan, paid from 3.000d, VietQR activation

Each scene = brand gradient + big Vietnamese headline + the screenshot "extracted"
(cropped to its meaningful region) on a floating white card + caption pill.
Silent (add music in CapCut). Posters: poster-video-3/4/5.png.

Usage:
  python3 render_promo_screens.py preview   # one still per scene + /tmp/prev_sheet.png
  python3 render_promo_screens.py           # encode the three mp4s
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFilter

from render_promo import (ACCENT, BG, BRAND_DARK, BW, BH, INK,
                          OUT_DIR, WHITE, build_video, crop_zoom, font,
                          pill, scene_cta, scene_hook, wrap)

SHOT_DIR = os.path.join(OUT_DIR, "standard-product")

# design space is 1080x1920; scenes are drawn at BWxBH (supersampled)
K = BW / 1080.0


def sc(v):
    return int(round(v * K))


def shot(name):
    return os.path.join(SHOT_DIR, name)


# ---- screenshot extraction -------------------------------------------------

def extract(path, focus=None, max_w=920, max_h=1040, mask=None, stamp=None):
    """Crop the meaningful region of a screenshot and scale it to card size.

    mask  - normalized rects white-outed first (hides tokens / demo urls)
    stamp - (rect, text, size, color) drawn centred, for clean replacement text
    """
    im = Image.open(path).convert("RGB")
    if mask or stamp:
        d = ImageDraw.Draw(im)
        for l, t, r, b in (mask or []):
            d.rectangle([l * im.width, t * im.height, r * im.width, b * im.height],
                        fill=(255, 255, 255))
        for (l, t, r, b), text, size, color in (stamp or []):
            f = font(size)
            w = d.textlength(text, font=f)
            d.text(((l + r) / 2 * im.width - w / 2, t * im.height),
                   text, font=f, fill=color)
    if focus:
        l, t, r, b = focus
        im = im.crop((int(l * im.width), int(t * im.height),
                      int(r * im.width), int(b * im.height)))
    s = min(sc(max_w) / im.width, sc(max_h) / im.height)
    return im.resize((int(im.width * s), int(im.height * s)), Image.LANCZOS)


def scene_shot(headline, sub, shot_img, caption):
    """Gradient bg + headline + floating white card holding the screenshot."""
    img = BG.copy()
    d = ImageDraw.Draw(img)
    # headline block
    f_h = font(sc(70))
    y = sc(104)
    for ln in wrap(d, headline, f_h, BW - sc(130)):
        w = d.textlength(ln, font=f_h)
        d.text(((BW - w) / 2, y), ln, font=f_h, fill=WHITE,
               stroke_width=3, stroke_fill=BRAND_DARK)
        y += sc(88)
    if sub:
        f_s = font(sc(42))
        y += sc(6)
        for ln in wrap(d, sub, f_s, BW - sc(160)):
            w = d.textlength(ln, font=f_s)
            d.text(((BW - w) / 2, y), ln, font=f_s, fill=(226, 238, 248))
            y += sc(54)
    # floating card, vertically centred in 380..1520
    pad = sc(22)
    cw, ch = shot_img.size
    top, bot = sc(380), sc(1520)
    cy = (top + bot) // 2
    box = [BW // 2 - cw // 2 - pad, cy - ch // 2 - pad,
           BW // 2 + cw // 2 + pad, cy + ch // 2 + pad]
    sh = Image.new("L", (BW, BH), 0)
    ds = ImageDraw.Draw(sh)
    ds.rounded_rectangle([box[0] + sc(10), box[1] + sc(16),
                          box[2] + sc(10), box[3] + sc(16)],
                         radius=sc(40), fill=110)
    sh = sh.filter(ImageFilter.GaussianBlur(sc(18)))
    img.paste(Image.new("RGB", (BW, BH), (6, 26, 44)), (0, 0), sh)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle(box, radius=sc(40), fill=WHITE)
    img.paste(shot_img, (BW // 2 - cw // 2, cy - ch // 2))
    # caption pill
    f_c = font(sc(46))
    tw = d.textlength(caption, font=f_c)
    pw = int(tw + sc(96))
    pill(d, [BW // 2 - pw // 2, sc(1590), BW // 2 + pw // 2, sc(1700)],
         caption, fill=ACCENT, tcolor=INK, fsz=sc(46))
    d.text(((BW - d.textlength("share-link.top", font=font(sc(38)))) / 2,
            sc(1780)), "share-link.top", font=font(sc(38)), fill=(226, 238, 248))
    return img


# ---- the three 10s storyboards (durations sum to exactly 10.0s) ------------

def seller_scenes():
    return [
        (scene_hook("B\u00E1n online kh\u00F4ng c\u1EA7n website",
                    "3 b\u01B0\u1EDBc l\u00E0 c\u00F3 trang b\u00E1n h\u00E0ng ri\u00EAng"),
         1.8, 1.02, 1.12, (0, 0)),
        (scene_shot("B\u01B0\u1EDBc 1 \u00B7 T\u1EA1o t\u00E0i kho\u1EA3n",
                    "Mi\u1EC5n ph\u00ED \u00B7 ch\u1EC9 email + m\u1EADt kh\u1EA9u",
                    extract(shot("Screenshot 2026-12-13 at 22.00.25.png")),
                    "\u0110\u0103ng nh\u1EADp l\u00E0 ch\u1ECDn g\u00F3i ngay"),
         2.0, 1.10, 1.02, (0, 0)),
        (scene_shot("B\u01B0\u1EDBc 2 \u00B7 \u0110i\u1EC1n t\u00EAn + gi\u00E1",
                    "Th\u00EAm \u1EA3nh v\u00E0 m\u00F4 t\u1EA3 l\u00E0 x\u1EE9ng",
                    extract(shot("Screenshot 2026-12-13 at 22.08.13.png"),
                            (0.0, 0.30, 1.0, 1.0)),
                    "B\u1EA5m Ti\u1EBFp \u2192 c\u00F3 link b\u00E1n h\u00E0ng"),
         2.4, 1.02, 1.10, (0, 0)),
        (scene_shot("B\u01B0\u1EDBc 3 \u00B7 Chia s\u1EBB link + m\u00E3 QR",
                    "D\u00E1n l\u00EAn Zalo, Facebook ho\u1EB7c in ra qu\u1EA7y",
                    extract(shot("Screenshot 2026-11-28 at 15.46.28.png"),
                            mask=[(0.04, 0.640, 0.96, 0.800)],
                            stamp=[((0.04, 0.668, 0.96, 0.760),
                                    "share-link.top/publink/com-khoi-block-a",
                                    40, (120, 134, 150))]),
                    "Kh\u00E1ch qu\u00E9t m\u00E3 l\u00E0 v\u00E0o trang b\u00E1n"),
         2.0, 1.10, 1.02, (0, 0)),
        (scene_cta("3.000\u0111",
                   "G\u00F3i 0\u0111 d\u00F9ng th\u1EED 5 ng\u00E0y \u2022 Kh\u00F4ng c\u1EA7n website"),
         1.8, 1.02, 1.14, (0, 0)),
    ]


def buyer_scenes():
    return [
        (scene_hook("Kh\u00E1ch m\u1EDF link l\u00E0 \u0111\u1EB7t \u0111\u01B0\u1EE3c ngay",
                    "Kh\u00F4ng app \u2022 Kh\u00F4ng \u0111\u0103ng nh\u1EADp"),
         1.6, 1.02, 1.12, (0, 0)),
        (scene_shot("Trang b\u00E1n \u0111\u1EB9p nh\u01B0 web ri\u00EAng",
                    "\u1EA2nh, gi\u00E1 v\u00E0 m\u00F4 t\u1EA3 r\u00F5 r\u00E0ng",
                    extract(shot("Screenshot 2026-12-13 at 22.08.33.png"),
                            (0.08, 0.69, 0.78, 1.0)),
                    "Kh\u00E1ch xem m\u00F3n l\u00E0 th\u00E8m ngay"),
         2.0, 1.10, 1.02, (0, 0)),
        (scene_shot("Kh\u00E1ch \u0111i\u1EC1n t\u00EAn \u2192 \u0110\u1EB7t h\u00E0ng",
                    "S\u1ED1 l\u01B0\u1EE3ng v\u00E0 ghi ch\u00FA tu\u1EF3 ch\u1ECDn",
                    extract(shot("Screenshot 2026-12-13 at 22.10.10.png"),
                            (0.02, 0.0, 0.72, 1.0)),
                    "3 ch\u1EA1m l\u00E0 x\u01A1ng"),
         2.0, 1.02, 1.10, (0, 0)),
        (scene_shot("Xong!", "Kh\u00E1ch nh\u1EADn x\u00E1c nh\u1EADn t\u1EE9c th\u00EC",
                    extract(shot("Screenshot 2026-12-13 at 22.10.47.png"),
                            max_w=760, max_h=420),
                    "Kh\u00F4ng ph\u1EA3i ch\u1EDDi tin nh\u1EAFn"),
         1.2, 1.06, 1.02, (0, 0)),
        (scene_shot("Ng\u01B0\u1EDDi b\u00E1n th\u1EA5y \u0111\u01A1n ngay",
                    "Th\u00F4ng b\u00E1o + b\u1EA3ng \u0111\u01A1n, xu\u1EA5t Excel \u0111\u01B0\u1EE3c",
                    extract(shot("Screenshot 2026-12-13 at 22.11.04.png"),
                            (0.40, 0.0, 1.0, 1.0)),
                    "Ch\u1ED1t \u0111\u01A1n kh\u00F4ng s\u1ED5 tay"),
         1.6, 1.10, 1.02, (0, 0)),
        (scene_cta("3.000\u0111",
                   "G\u00F3i 0\u0111 d\u00F9ng th\u1EED 5 ng\u00E0y \u2022 Ti\u1EC1n v\u1EC1 th\u1EB3ng t\u00E0i kho\u1EA3n"),
         1.6, 1.02, 1.14, (0, 0)),
    ]


def fee_scenes():
    return [
        (scene_hook("B\u00E1n online t\u1ED1n bao nhi\u00EAu?",
                    "PublicLink: g\u1EA7n nh\u01B0 mi\u1EC5n ph\u00ED"),
         1.8, 1.02, 1.12, (0, 0)),
        (scene_shot("G\u00F3i 0\u0111 \u00B7 5 ng\u00E0y d\u00F9ng th\u1EED",
                    "Ch\u1ECDn l\u00E0 ho\u1EA1t, kh\u00F4ng c\u1EA7n chuy\u1EC3n kho\u1EA3n",
                    extract(shot("Screenshot 2026-12-13 at 22.00.48.png"),
                            (0.03, 0.10, 0.66, 0.46)),
                    "Kh\u00F4ng th\u1EBB ng\u00E2n h\u00E0ng, kh\u00F4ng gi\u1EEF ti\u1EC1n"),
         2.4, 1.10, 1.02, (0, 0)),
        (scene_shot("G\u00F3i tr\u1EA3 ph\u00ED ch\u1EC9 t\u1EEB 3.000\u0111",
                    "1 ng\u00E0y \u00B7 1 link b\u00E1n h\u00E0ng",
                    extract(shot("Screenshot 2026-12-13 at 22.02.15.png"),
                            (0.0, 0.52, 1.0, 0.90)),
                    "R\u1EBB h\u01A1n m\u1ED9t ly tr\u00E0 \u0111\u00E1"),
         2.0, 1.02, 1.10, (0, 0)),
        (scene_shot("Qu\u00E9t VietQR l\u00E0 k\u00EDch ho\u1EA1t",
                    "X\u00E1c nh\u1EADn thanh to\u00E1n t\u1EF1 \u0111\u1ED9ng",
                    extract(shot("Screenshot 2026-12-13 at 22.02.26.png"),
                            (0.10, 0.0, 0.90, 1.0)),
                    "B\u00E1n ngay trong v\u00E0i ph\u00FAt"),
         2.0, 1.10, 1.02, (0, 0)),
        (scene_cta("0\u0111 \u2192 3.000\u0111",
                   "D\u00F9ng th\u1EED 5 ng\u00E0y \u2022 Ph\u00ED ch\u1EC9 t\u1EEB 3.000\u0111/ng\u00E0y"),
         1.8, 1.02, 1.14, (0, 0)),
    ]


def preview():
    boards = []
    for tag, fn in (("v3", seller_scenes), ("v4", buyer_scenes),
                    ("v5", fee_scenes)):
        for i, (base, dur, z0, z1, pan) in enumerate(fn()):
            frame = crop_zoom(base, (z0 + z1) / 2, 0, 0)
            frame.save("/tmp/prev_%s_%d.png" % (tag, i))
            boards.append((tag, i, frame))
    tw, th = 360, 640
    cols = 6
    rows = (len(boards) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * tw, rows * (th + 26)), (25, 25, 25))
    d = ImageDraw.Draw(sheet)
    for i, (tag, si, fr) in enumerate(boards):
        t = fr.resize((tw, th), Image.LANCZOS)
        sheet.paste(t, ((i % cols) * tw, (i // cols) * (th + 26) + 26))
        d.text(((i % cols) * tw + 6, (i // cols) * (th + 26) + 4),
               "%s scene %d" % (tag, si), font=font(18), fill=(255, 220, 120))
    sheet.save("/tmp/prev_sheet.png")
    print("preview sheet -> /tmp/prev_sheet.png")


def build_all():
    for scenes, mp4, poster in (
            (seller_scenes(), "video-3-seller-journey.mp4", "poster-video-3.png"),
            (buyer_scenes(), "video-4-buyer-order.mp4", "poster-video-4.png"),
            (fee_scenes(), "video-5-minimal-fee.mp4", "poster-video-5.png")):
        build_video(scenes, os.path.join(OUT_DIR, mp4),
                    os.path.join(OUT_DIR, poster))


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "preview":
        preview()
    else:
        print("Output dir:", OUT_DIR)
        build_all()
        print("DONE")
