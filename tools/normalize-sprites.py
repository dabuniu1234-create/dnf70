#!/usr/bin/env python3
"""
将 Codex 生成的 5 条 4 帧动作序列归一化为统一单元格与脚底锚点的游戏精灵图集。

改进：
- 8-邻域连通分量归属切帧（防止大招剑气/飘带火花串帧到相邻格）
- run 行 1.18x 比例补偿，保持全动作头身比一致
- 空中帧 target_y = ANCHOR_Y - 4，防止光剑尖贴顶

输出：
- public/assets/actors/swordmaster-c.png : 4 列 × 5 行（每格 192×144，脚底锚点 (96, 134)）
- out/art/swordmaster-c-contact.png      : 暗底网格 + 红色锚点十字校验图
"""

from __future__ import annotations

import os
from collections import deque
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = Path(
    os.environ.get(
        "RAW_ART_DIR",
        r"C:\Users\jtliqiuping\.gemini\antigravity\brain\be413530-d960-4b44-b683-798a7469afe3\scratch\raw-art",
    )
)
OUT_SHEET = ROOT / "public" / "assets" / "actors" / "swordmaster-c.png"
OUT_CONTACT = ROOT / "out" / "art" / "swordmaster-c-contact.png"

CELL_W = 192
CELL_H = 144
ANCHOR_X = 96
ANCHOR_Y = 134

ROWS = [
    ("idle", "raw-idle.png"),
    ("run", "raw-run.png"),
    ("attack", "raw-attack.png"),
    ("skills", "raw-skills.png"),
    ("states", "raw-states.png"),
]

ROW_SCALE_BOOST = {
    "run": 1.18,
}


def clean_alpha_noise(img: Image.Image) -> Image.Image:
    """清理透明底上的微弱水渍噪点（alpha < 36），保留发光轮廓。"""
    rgba = img.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()
    corners = [px[0, 0][3], px[w - 1, 0][3], px[0, h - 1][3], px[w - 1, h - 1][3]]
    if sum(corners) / 4 > 16:
        bg = px[0, 0][:3]
        visited = set()
        stack = [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]
        while stack:
            x, y = stack.pop()
            if (x, y) in visited or not (0 <= x < w and 0 <= y < h):
                continue
            visited.add((x, y))
            r, g, b, a = px[x, y]
            if a == 0 or (abs(r - bg[0]) + abs(g - bg[1]) + abs(b - bg[2]) < 45):
                px[x, y] = (0, 0, 0, 0)
                stack.extend([(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)])

    for y in range(h):
        for x in range(w):
            if px[x, y][3] < 36:
                px[x, y] = (0, 0, 0, 0)
    return rgba


def bbox_dist(b1: tuple[int, int, int, int], b2: tuple[int, int, int, int]) -> float:
    """两个矩形包围盒 (x0, y0, x1, y1) 之间的欧氏最近距离。"""
    dx = max(0, b1[0] - b2[2], b2[0] - b1[2])
    dy = max(0, b1[1] - b2[3], b2[1] - b1[3])
    return (dx * dx + dy * dy) ** 0.5


def split_four_frames(rgba: Image.Image) -> list[Image.Image]:
    """
    8-邻域连通分量归属切帧：
    先按 alpha>=36 提取连通块，找出 4 个最大主躯干分量，再把剑气/电弧碎片按最近距离归入对应主躯干。
    若某两个主躯干偶然相连导致大块不足 4 个，则对该大块先做局部 X 谷底劈分后再重新归属。
    """
    w, h = rgba.size
    alpha = rgba.getchannel("A")
    # 在 2x 粗尺度上做快速 8-连通分量（大幅提升 Python 速度且保持 2px 容差连通）
    sw, sh = w // 2, h // 2
    small_a = alpha.resize((sw, sh), Image.Resampling.BOX)
    spx = small_a.load()

    labels = [0] * (sw * sh)
    comps: list[dict] = []  # {id, count, sum_x, bbox:[x0,y0,x1,y1], pixels:[(sx,sy)]}
    cid = 0
    for y in range(sh):
        row_off = y * sw
        for x in range(sw):
            idx = row_off + x
            if spx[x, y] < 12 or labels[idx] != 0:
                continue
            cid += 1
            q = deque([(x, y)])
            labels[idx] = cid
            cnt = 0
            sum_x = 0
            x0, y0, x1, y1 = x, y, x, y
            pix = []
            while q:
                cx, cy = q.popleft()
                cnt += 1
                sum_x += cx
                pix.append((cx, cy))
                if cx < x0: x0 = cx
                if cx > x1: x1 = cx
                if cy < y0: y0 = cy
                if cy > y1: y1 = cy
                for ny in range(max(0, cy - 1), min(sh, cy + 2)):
                    noff = ny * sw
                    for nx in range(max(0, cx - 1), min(sw, cx + 2)):
                        nidx = noff + nx
                        if labels[nidx] == 0 and spx[nx, ny] >= 12:
                            labels[nidx] = cid
                            q.append((nx, ny))
            comps.append({
                "id": cid,
                "count": cnt,
                "cx": sum_x / cnt,
                "bbox": (x0, y0, x1, y1),
                "pixels": pix,
            })

    # 选出像素数最大的 4 个主躯干分量；若不足 4 个大分量则退回谷底劈分最宽块
    comps.sort(key=lambda c: c["count"], reverse=True)
    # 过滤掉纯微小碎片后再看主躯干数
    majors = [c for c in comps if c["count"] >= 400]
    if len(majors) < 4:
        # 罕见情况：某两帧粘连，用原图实心列谷底硬切后取 4 块
        px = rgba.load()
        cols = [sum(1 for y in range(h) if px[x, y][3] >= 180) for x in range(w)]
        splits = [0]
        for i in (1, 2, 3):
            c = int(w * i / 4)
            lo, hi = max(0, c - 130), min(w - 1, c + 130)
            min_v = min(cols[x] for x in range(lo, hi + 1))
            cands = [x for x in range(lo, hi + 1) if cols[x] == min_v]
            splits.append(cands[len(cands) // 2])
        splits.append(w)
        out = []
        for k in range(4):
            sub = rgba.crop((splits[k], 0, splits[k + 1], h))
            bb = sub.getbbox()
            out.append(sub.crop(bb) if bb else sub)
        return out

    majors = sorted(majors[:4], key=lambda c: c["cx"])
    major_ids = {m["id"]: idx for idx, m in enumerate(majors)}

    # 为 4 帧建立掩膜（在 2x 尺度上涂白对应归属分量）
    masks_small = [Image.new("L", (sw, sh), 0) for _ in range(4)]
    mpx = [m.load() for m in masks_small]

    for comp in comps:
        if comp["id"] in major_ids:
            slot = major_ids[comp["id"]]
        else:
            # 次级碎片：找最近的主躯干
            dists = [(bbox_dist(comp["bbox"], m["bbox"]), idx) for idx, m in enumerate(majors)]
            min_d, slot = min(dists)
            # 2x 尺度下面积 < 4（原图 < 16px）且距离主躯干 > 20（原图 > 40px）的孤立噪点直接丢弃
            if comp["count"] < 4 and min_d > 20:
                continue
        target_px = mpx[slot]
        for sx, sy in comp["pixels"]:
            target_px[sx, sy] = 255

    frames: list[Image.Image] = []
    px_src = rgba.load()
    for slot in range(4):
        # 把小掩膜放大回原尺寸（略膨胀 1px 覆盖边缘抗锯齿）并提取像素
        full_mask = masks_small[slot].resize((w, h), Image.Resampling.NEAREST)
        fpx = full_mask.load()
        frame_img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        dpx = frame_img.load()
        bb = full_mask.getbbox()
        if bb:
            x0, y0, x1, y1 = max(0, bb[0] - 2), max(0, bb[1] - 2), min(w, bb[2] + 2), min(h, bb[3] + 2)
            for y in range(y0, y1):
                for x in range(x0, x1):
                    if fpx[x, y] > 0 and px_src[x, y][3] >= 36:
                        dpx[x, y] = px_src[x, y]
        cbb = frame_img.getbbox()
        frames.append(frame_img.crop(cbb) if cbb else frame_img)
    return frames


def measure_solid_bounds(frame: Image.Image) -> tuple[int, int]:
    """返回实心主体 (top_y, bottom_y)。"""
    w, h = frame.size
    px = frame.load()
    ys = [y for y in range(h) for x in range(w) if px[x, y][3] >= 180]
    return (min(ys), max(ys)) if ys else (0, h - 1)


def body_anchor_x(frame: Image.Image, is_lying: bool) -> float:
    """用下半身实心暗色衣装/靴子像素定心，避免挥出长刀光导致人物主体水平瞬移。"""
    w, h = frame.size
    if is_lying:
        return w / 2.0

    px = frame.load()
    xs_dark: list[int] = []
    xs_solid: list[int] = []
    for y in range(int(h * 0.50), h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 180:
                continue
            xs_solid.append(x)
            if max(r, g, b) < 135 or (r + g + b < 320 and b - r < 45):
                xs_dark.append(x)

    pts = xs_dark if len(xs_dark) >= 30 else xs_solid
    if not pts:
        return w / 2.0
    pts.sort()
    median_x = pts[len(pts) // 2]
    p10 = pts[int(len(pts) * 0.10)]
    p90 = pts[int(len(pts) * 0.90)]
    return 0.5 * median_x + 0.5 * ((p10 + p90) / 2.0)


def main() -> None:
    raw_rows: list[tuple[str, list[Image.Image]]] = []
    for name, filename in ROWS:
        path = RAW_DIR / filename
        if not path.exists():
            raise FileNotFoundError(f"缺少原始动作图: {path}")
        rgba = clean_alpha_noise(Image.open(path))
        frames = split_four_frames(rgba)
        if len(frames) != 4:
            raise RuntimeError(f"{filename} 切出了 {len(frames)} 帧，预期 4 帧")
        raw_rows.append((name, frames))
        print(f"[{name}] 连通分量切帧尺寸: {[f.size for f in frames]}")

    idle0_w, idle0_h = raw_rows[0][1][0].size
    base_scale = 112.0 / idle0_h
    print(f"基准 idle_0={idle0_w}x{idle0_h}, base_scale={base_scale:.4f}")

    sheet = Image.new("RGBA", (CELL_W * 4, CELL_H * len(ROWS)), (0, 0, 0, 0))
    contact = Image.new("RGBA", (CELL_W * 4, CELL_H * len(ROWS)), (24, 32, 48, 255))
    draw = ImageDraw.Draw(contact)

    for r_idx, (row_name, frames) in enumerate(raw_rows):
        row_scale = base_scale * ROW_SCALE_BOOST.get(row_name, 1.0)
        for c_idx, frame in enumerate(frames):
            is_lying = row_name == "states" and c_idx == 3
            is_air = row_name == "states" and c_idx in (0, 1)

            fw, fh = frame.size
            tw = max(1, round(fw * row_scale))
            th = max(1, round(fh * row_scale))

            max_w = CELL_W - 8
            max_h = ANCHOR_Y - 2
            if tw > max_w or th > max_h:
                fit = min(max_w / tw, max_h / th)
                tw = max(1, round(tw * fit))
                th = max(1, round(th * fit))
                print(f"  注意: {row_name}[{c_idx}] 触发安全边界微缩 → {tw}x{th}")

            resized = frame.resize((tw, th), Image.Resampling.LANCZOS)
            r_px = resized.load()
            for y in range(th):
                for x in range(tw):
                    if r_px[x, y][3] < 24:
                        r_px[x, y] = (0, 0, 0, 0)

            anchor_local_x = body_anchor_x(resized, is_lying=is_lying)
            _, solid_bottom_y = measure_solid_bounds(resized)
            paste_x = round(ANCHOR_X - anchor_local_x)
            paste_x = max(2, min(CELL_W - tw - 2, paste_x))

            target_y = ANCHOR_Y + 2 if is_lying else (ANCHOR_Y - 4 if is_air else ANCHOR_Y)
            paste_y = round(target_y - solid_bottom_y)
            paste_y = max(2, min(CELL_H - th - 2, paste_y))

            cell_x = c_idx * CELL_W
            cell_y = r_idx * CELL_H
            sheet.alpha_composite(resized, (cell_x + paste_x, cell_y + paste_y))

            contact.alpha_composite(resized, (cell_x + paste_x, cell_y + paste_y))
            draw.rectangle([cell_x, cell_y, cell_x + CELL_W - 1, cell_y + CELL_H - 1], outline=(58, 74, 102, 255))
            ax = cell_x + ANCHOR_X
            ay = cell_y + ANCHOR_Y
            draw.line([(cell_x, ay), (cell_x + CELL_W - 1, ay)], fill=(80, 110, 140, 140))
            draw.line([(ax - 8, ay), (ax + 8, ay)], fill=(255, 70, 70, 255), width=1)
            draw.line([(ax, ay - 8), (ax, ay + 8)], fill=(255, 70, 70, 255), width=1)

    OUT_SHEET.parent.mkdir(parents=True, exist_ok=True)
    OUT_CONTACT.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(OUT_SHEET, "PNG")
    contact.save(OUT_CONTACT, "PNG")
    print(f"已输出图集: {OUT_SHEET} ({sheet.size})")
    print(f"已输出校验图: {OUT_CONTACT}")


if __name__ == "__main__":
    main()
