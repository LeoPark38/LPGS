"""임시 앱 아이콘·시작 화면 생성 (디자인 교체 전까지 사용).

실행: python3 scripts/make_icons.py
출력: android/app/src/main/res 의 mipmap-*/ic_launcher*.png, drawable*/splash.png
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

RES = Path(__file__).resolve().parent.parent / 'android/app/src/main/res'
SKY_TOP, SKY_BOTTOM = (143, 211, 255), (217, 242, 255)   # src/config/assets.ts COLORS.sky
GROUND_TOP, GROUND_BOTTOM = (124, 196, 106), (78, 143, 63)
TANK = (255, 107, 107)
BOOM = (255, 217, 61)
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'


def gradient(size, top, bottom):
    w, h = size
    img = Image.new('RGB', size)
    d = ImageDraw.Draw(img)
    for y in range(h):
        k = y / max(1, h - 1)
        d.line([(0, y), (w, y)], fill=tuple(round(a + (b - a) * k) for a, b in zip(top, bottom)))
    return img


def scene_art(s, transparent=False):
    """정사각형 s 크기: 언덕 위 빨간 탱크 + 노란 폭발. 내용은 가운데 66% 안에 둔다(적응형 아이콘 안전 영역)."""
    img = Image.new('RGBA', (s, s), (0, 0, 0, 0)) if transparent else gradient((s, s), SKY_TOP, SKY_BOTTOM).convert('RGBA')
    d = ImageDraw.Draw(img)
    u = s / 100  # 1% 단위
    # 언덕
    hill = gradient((s, s), GROUND_TOP, GROUND_BOTTOM).convert('RGBA')
    mask = Image.new('L', (s, s), 0)
    ImageDraw.Draw(mask).ellipse([-30 * u, 62 * u, 130 * u, 160 * u], fill=255)
    img.paste(hill, (0, 0), mask)
    # 폭발 (별 모양)
    cx, cy, r1, r2 = 66 * u, 34 * u, 15 * u, 7 * u
    import math
    pts = []
    for i in range(16):
        r = r1 if i % 2 == 0 else r2
        a = math.pi * 2 * i / 16 - math.pi / 2
        pts.append((cx + math.cos(a) * r, cy + math.sin(a) * r))
    d.polygon(pts, fill=BOOM + (255,), outline=(0, 0, 0, 255), width=max(1, round(1.2 * u)))
    # 탱크: 포신 + 몸통
    tx, ty, tr = 40 * u, 60 * u, 12 * u
    d.line([(tx, ty), (tx + 16 * u, ty - 14 * u)], fill=(51, 51, 51, 255), width=round(5 * u))
    d.ellipse([tx - tr, ty - tr, tx + tr, ty + tr], fill=TANK + (255,), outline=(0, 0, 0, 255), width=max(1, round(1.2 * u)))
    return img


def save(img, path, size):
    path.parent.mkdir(parents=True, exist_ok=True)
    img.resize((size, size), Image.LANCZOS).save(path)


def round_mask(img):
    s = img.size[0]
    m = Image.new('L', (s, s), 0)
    ImageDraw.Draw(m).ellipse([0, 0, s - 1, s - 1], fill=255)
    out = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    out.paste(img, (0, 0), m)
    return out


def splash(w, h):
    img = gradient((w, h), SKY_TOP, SKY_BOTTOM).convert('RGBA')
    art = round_mask(scene_art(min(w, h) // 2))
    img.paste(art, ((w - art.width) // 2, (h - art.height) // 2 - h // 10), art)
    d = ImageDraw.Draw(img)
    font = ImageFont.truetype(FONT, max(24, h // 9))
    text = 'BoomCrash'
    tw = d.textlength(text, font=font)
    d.text(((w - tw) / 2, h * 0.70), text, font=font, fill=BOOM, stroke_width=max(2, h // 120), stroke_fill=(0, 0, 0))
    return img.convert('RGB')


def main():
    legacy = {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}
    full = scene_art(1024)
    # 적응형 아이콘 전경: 108dp 캔버스 중 가운데 72dp 정도에 그림 (배경은 하늘색 단색)
    fg = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
    inner = scene_art(700, transparent=False)
    fg.paste(round_mask(inner), (162, 162), round_mask(inner))
    for name, px in legacy.items():
        save(full, RES / f'mipmap-{name}/ic_launcher.png', px)
        save(round_mask(full), RES / f'mipmap-{name}/ic_launcher_round.png', px)
        save(fg, RES / f'mipmap-{name}/ic_launcher_foreground.png', round(px * 108 / 48))
    (RES / 'values/ic_launcher_background.xml').write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
        '    <color name="ic_launcher_background">#8FD3FF</color>\n</resources>\n')
    # 시작 화면: 기존 파일과 같은 크기로 교체
    for p in RES.glob('drawable*/splash.png'):
        w, h = Image.open(p).size
        splash(w, h).save(p)


if __name__ == '__main__':
    main()
