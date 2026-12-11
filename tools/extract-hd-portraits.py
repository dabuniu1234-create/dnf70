#!/usr/bin/env python3
"""
从 docs/design/concepts/class-roster/{sword,gun,mage,fighter,priest}.png
提取 5 大基础职业的高清立绘，经过外背景剔除 + 2-pass 边界去灰边（color unmixing）后
输出为 512×600 RGBA 透明 WebP 到 public/assets/actors/portraits/{id}.webp。
"""

from __future__ import annotations

import os
from collections import deque
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
CONCEPT_DIR = ROOT / "docs" / "design" / "concepts" / "class-roster"
OUT_DIR = ROOT / "public" / "assets" / "actors" / "portraits"
SCRATCH_DIR = Path(
    os.environ.get(
        "SCRATCH_DIR",
        r"C:\Users\jtliqiuping\.gemini\antigravity\brain\d3a8d792-a294-45d8-8b04-89ebe408b85c\scratch",
    )
)

CANVAS_W = 512
CANVAS_H = 600
ANCHOR_Y = 572

SPECS: dict[str, tuple[int, int, int, int]] = {
    "sword": (0, 0, 495, 1024),
    "gun": (0, 0, 512, 495),
    "mage": (0, 0, 512, 470),
    "fighter": (0, 0, 512, 495),
    "priest": (0, 0, 512, 495),
}


def sample_corner_bg(rgba: Image.Image) -> tuple[int, int, int]:
    w, h = rgba.size
    px = rgba.load()
    samples = [px[4, 4][:3], px[w - 5, 4][:3], px[4, h - 5][:3], px[w - 5, h - 5][:3]]
    return (
        round(sum(c[0] for c in samples) / 4),
        round(sum(c[1] for c in samples) / 4),
        round(sum(c[2] for c in samples) / 4),
    )


def l1_dist(c1: tuple[int, int, int], c2: tuple[int, int, int]) -> int:
    return abs(c1[0] - c2[0]) + abs(c1[1] - c2[1]) + abs(c1[2] - c2[2])


def strip_floor_baseline(rgba: Image.Image, bg: tuple[int, int, int]) -> None:
    """清除立绘脚底左右的水平地面基准线，避免连带或残留。"""
    w, h = rgba.size
    px = rgba.load()
    # 先临时看非背景行
    fg_rows = [y for y in range(h) if any(l1_dist(px[x, y][:3], bg) > 28 for x in range(w))]
    if not fg_rows:
        return
    bottom_y = max(fg_rows)
    band_top = max(0, bottom_y - 22)
    check_top = max(0, band_top - 48)
    for x in range(w):
        has_body_above = any(l1_dist(px[x, y][:3], bg) > 32 for y in range(check_top, band_top))
        if not has_body_above:
            for y in range(band_top, bottom_y + 1):
                px[x, y] = (0, 0, 0, 0)


def filter_main_figure(rgba: Image.Image) -> None:
    """只保留最大主人物连通块及其 70px 内的附属部件（刀鞘/飘带/法杖），丢弃邻格渗入的杂块与孤立地面线。"""
    w, h = rgba.size
    px = rgba.load()
    vis = bytearray(w * h)
    comps: list[tuple[tuple[int, int, int, int], list[tuple[int, int]]]] = []
    for y in range(h):
        for x in range(w):
            idx = y * w + x
            if vis[idx] or px[x, y][3] == 0:
                continue
            pts: list[tuple[int, int]] = []
            q: deque[tuple[int, int]] = deque([(x, y)])
            vis[idx] = 1
            x0 = x1 = x
            y0 = y1 = y
            while q:
                cx, cy = q.popleft()
                pts.append((cx, cy))
                if cx < x0: x0 = cx
                if cx > x1: x1 = cx
                if cy < y0: y0 = cy
                if cy > y1: y1 = cy
                for ny in range(max(0, cy - 1), min(h, cy + 2)):
                    for nx in range(max(0, cx - 1), min(w, cx + 2)):
                        nidx = ny * w + nx
                        if not vis[nidx] and px[nx, ny][3] > 0:
                            vis[nidx] = 1
                            q.append((nx, ny))
            comps.append(((x0, y0, x1, y1), pts))

    if not comps:
        return
    comps.sort(key=lambda item: len(item[1]), reverse=True)
    main_box = comps[0][0]
    for box, pts in comps[1:]:
        dx = max(0, box[0] - main_box[2], main_box[0] - box[2])
        dy = max(0, box[1] - main_box[3], main_box[1] - box[3])
        bw, bh = box[2] - box[0] + 1, box[3] - box[1] + 1
        is_thin_floor = bh <= 5 and bw >= 24
        if len(pts) < 18 or is_thin_floor or (dx * dx + dy * dy) ** 0.5 > 65:
            for px_x, px_y in pts:
                px[px_x, px_y] = (0, 0, 0, 0)


def extract_matte(src: Image.Image) -> Image.Image:
    rgba = src.convert("RGBA")
    w, h = rgba.size
    bg = sample_corner_bg(rgba)
    strip_floor_baseline(rgba, bg)
    px = rgba.load()

    # 1. 外部背景 flood-fill (L1 <= 28)
    visited = bytearray(w * h)
    q: deque[tuple[int, int]] = deque()
    for x in range(w):
        q.append((x, 0))
        q.append((x, h - 1))
    for y in range(h):
        q.append((0, y))
        q.append((w - 1, y))

    while q:
        x, y = q.popleft()
        idx = y * w + x
        if visited[idx]:
            continue
        visited[idx] = 1
        r, g, b, a = px[x, y]
        if a == 0 or l1_dist((r, g, b), bg) <= 28:
            px[x, y] = (0, 0, 0, 0)
            if x > 0 and not visited[idx - 1]:
                q.append((x - 1, y))
            if x + 1 < w and not visited[idx + 1]:
                q.append((x + 1, y))
            if y > 0 and not visited[idx - w]:
                q.append((x, y - 1))
            if y + 1 < h and not visited[idx + w]:
                q.append((x, y + 1))

    # 2. 保守内部孔洞（腿间 / 臂间 / 武器环）: L1 <= 22 且紧邻深色描边
    pocket_visited = bytearray(w * h)
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            idx = y * w + x
            if pocket_visited[idx]:
                continue
            r, g, b, a = px[x, y]
            if a == 0 or l1_dist((r, g, b), bg) > 22:
                continue
            comp: list[tuple[int, int]] = []
            pq: deque[tuple[int, int]] = deque([(x, y)])
            pocket_visited[idx] = 1
            adjacent_to_dark = False
            while pq:
                cx, cy = pq.popleft()
                comp.append((cx, cy))
                for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                    if not (0 <= nx < w and 0 <= ny < h):
                        continue
                    nidx = ny * w + nx
                    nr, ng, nb, na = px[nx, ny]
                    if na == 0:
                        continue
                    if l1_dist((nr, ng, nb), bg) <= 22:
                        if not pocket_visited[nidx]:
                            pocket_visited[nidx] = 1
                            pq.append((nx, ny))
                    elif max(nr, ng, nb) < 95:
                        adjacent_to_dark = True
            if adjacent_to_dark and len(comp) >= 6:
                for px_x, px_y in comp:
                    px[px_x, px_y] = (0, 0, 0, 0)

    # 3. 清除游离碎点、邻格残留及孤立细地面线
    filter_main_figure(rgba)

    # 3.5 清除底部残余薄横线（厚度 <= 4px 的水平阴影线，且下方不再有鞋底像素）
    fg_y = [y for y in range(h) if any(px[x, y][3] > 0 for x in range(w))]
    if fg_y:
        yb = max(fg_y)
        for x in range(w):
            for y in range(max(0, yb - 12), yb + 1):
                if px[x, y][3] == 0:
                    continue
                col_h = sum(1 for yy in range(max(0, y - 5), min(h, y + 6)) if px[x, yy][3] > 40)
                if col_h <= 4:
                    px[x, y] = (0, 0, 0, 0)

    # 4. 2-pass 边界去灰边（color unmixing）：只处理距 alpha==0 <= 2px 且接近背景色的抗锯齿像素
    dist_map = [99] * (w * h)
    bq: deque[tuple[int, int]] = deque()
    for y in range(h):
        for x in range(w):
            if px[x, y][3] == 0:
                dist_map[y * w + x] = 0
                bq.append((x, y))
    while bq:
        cx, cy = bq.popleft()
        cd = dist_map[cy * w + cx]
        if cd >= 2:
            continue
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h:
                nidx = ny * w + nx
                if dist_map[nidx] > cd + 1:
                    dist_map[nidx] = cd + 1
                    bq.append((nx, ny))

    for y in range(h):
        for x in range(w):
            d = dist_map[y * w + x]
            if d not in (1, 2):
                continue
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            ld = l1_dist((r, g, b), bg)
            if ld < 110:
                soft_a = min(1.0, max(0.0, (ld - 30.0) / 80.0))
                if soft_a < 0.14:
                    px[x, y] = (0, 0, 0, 0)
                    continue
                inv_a = max(soft_a, 0.25)
                fr = round(max(0, min(255, (r - (1.0 - soft_a) * bg[0]) / inv_a)))
                fg = round(max(0, min(255, (g - (1.0 - soft_a) * bg[1]) / inv_a)))
                fb = round(max(0, min(255, (b - (1.0 - soft_a) * bg[2]) / inv_a)))
                if d == 1 and soft_a < 0.9:
                    fr = round(fr * 0.45)
                    fg = round(fg * 0.45)
                    fb = round(fb * 0.45)
                px[x, y] = (fr, fg, fb, round(soft_a * 255))

    return rgba


def trim_and_place(cid: str, matte: Image.Image) -> Image.Image:
    bbox = matte.getchannel("A").point(lambda a: 255 if a > 20 else 0).getbbox()
    trimmed = matte.crop(bbox) if bbox else matte
    tw, th = trimmed.size

    # sword 原高约 695px 缩至 535px；其余四职原高 ~425-445px，温和放大不超过 1.12x（保持锐利不糊）
    if cid == "sword":
        scale = 535.0 / th
    else:
        scale = min(1.12, 490.0 / th)
    nw = max(1, round(tw * scale))
    nh = max(1, round(th * scale))
    if nw > CANVAS_W - 24:
        fit = (CANVAS_W - 24) / nw
        nw = max(1, round(nw * fit))
        nh = max(1, round(nh * fit))

    resized = trimmed.resize((nw, nh), Image.Resampling.LANCZOS)
    # 轻微锐化 RGB 通道增强线稿清晰度，保持 alpha 不动
    r, g, b, a = resized.split()
    rgb = Image.merge("RGB", (r, g, b)).filter(ImageFilter.UnsharpMask(radius=0.7, percent=45, threshold=2))
    sr, sg, sb = rgb.split()
    sharpened = Image.merge("RGBA", (sr, sg, sb, a))

    # 缩放后对紧邻透明边缘的半透明灰毛边再压实/清理一遍
    spx = sharpened.load()
    for y in range(nh):
        for x in range(nw):
            r0, g0, b0, a0 = spx[x, y]
            if a0 == 0:
                continue
            if a0 < 40:
                spx[x, y] = (0, 0, 0, 0)
            elif a0 < 190 and (r0 + g0 + b0) / 3 > 95:
                spx[x, y] = (round(r0 * 0.35), round(g0 * 0.35), round(b0 * 0.35), a0)

    # 基于底部 12% 脚部确定水平居中
    apx = a.load()
    foot_xs = [x for y in range(max(0, nh - max(12, nh // 8)), nh) for x in range(nw) if apx[x, y] >= 48]
    foot_cx = ((min(foot_xs) + max(foot_xs)) // 2) if foot_xs else (nw // 2)

    canvas = Image.new("RGBA", (CANVAS_W, CANVAS_H), (0, 0, 0, 0))
    px_x = max(8, min(CANVAS_W - nw - 8, CANVAS_W // 2 - foot_cx))
    px_y = max(8, ANCHOR_Y - nh)
    canvas.alpha_composite(sharpened, (px_x, px_y))
    return canvas


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    SCRATCH_DIR.mkdir(parents=True, exist_ok=True)
    portraits: list[tuple[str, Image.Image]] = []

    for cid, crop_box in SPECS.items():
        sheet = Image.open(CONCEPT_DIR / f"{cid}.png")
        cell = sheet.crop(crop_box)
        matte = extract_matte(cell)
        out = trim_and_place(cid, matte)
        out_path = OUT_DIR / f"{cid}.webp"
        out.save(out_path, format="WEBP", quality=96, method=6)

        px = out.get_flattened_data() if hasattr(out, "get_flattened_data") else out.getdata()
        semi = sum(1 for _, _, _, a in px if 10 <= a <= 230)
        bright_semi = sum(1 for r, g, b, a in px if 10 <= a <= 230 and (r + g + b) / 3 > 90)
        print(f"{cid}.webp -> {out.size} semi={semi} bright_semi={bright_semi} size={out_path.stat().st_size}B")
        portraits.append((cid, out))

    # 渲染暗背景检视拼图 + sword 头部 2x 放大细节
    cw, ch = 340, 420
    pad = 16
    board = Image.new("RGBA", (cw * 6 + pad * 7, ch + 48), (23, 20, 32, 255))
    draw = ImageDraw.Draw(board)
    for idx, (cid, im) in enumerate(portraits):
        x = pad + idx * (cw + pad)
        scaled = im.resize((round(CANVAS_W * 0.66), round(CANVAS_H * 0.66)), Image.Resampling.LANCZOS)
        board.alpha_composite(scaled, (x + (cw - scaled.width) // 2, 36 + ch - scaled.height))
        draw.rectangle([x, 36, x + cw, 36 + ch], outline=(90, 75, 110, 180))
        draw.text((x + 10, 12), f"{cid}.webp", fill=(246, 223, 180, 255))

    # 第 6 格放 sword 头部/肩部原像素放大切片用于边缘检查
    x5 = pad + 5 * (cw + pad)
    sword_im = portraits[0][1]
    crop_detail = sword_im.crop((145, 25, 345, 245)).resize((cw - 20, ch - 20), Image.Resampling.NEAREST)
    board.alpha_composite(crop_detail, (x5 + 10, 46))
    draw.rectangle([x5, 36, x5 + cw, 36 + ch], outline=(130, 221, 235, 200))
    draw.text((x5 + 10, 12), "sword edge check", fill=(130, 221, 235, 255))

    check_path = SCRATCH_DIR / "hd-portraits-check.png"
    board.save(check_path)
    print(f"Saved inspection board: {check_path}")


if __name__ == "__main__":
    main()
