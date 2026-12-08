#!/usr/bin/env python3
"""
将 Codex CLI 生成的「狂战士」与「阿修罗」4 帧待机像素带归一化为统一单元格与脚底锚点的游戏精灵图集。

输出：
- public/assets/actors/berserker-idle.png : 768×144（4 列 × 1 行，每格 192×144，脚底锚点 (96, 134)）
- public/assets/actors/asura-idle.png     : 768×144（同上）
- <ARTIFACT_DIR>/screenshots/hero-idle-contact.png : 暗底网格 + 红色锚点十字校验图（第 0 行为剑魂 idle 对标身高）
"""

from __future__ import annotations

import os
from collections import deque
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
BRAIN_DIR = Path(r"C:\Users\jtliqiuping\.gemini\antigravity\brain\be413530-d960-4b44-b683-798a7469afe3")
RAW_DIR = BRAIN_DIR / "scratch" / "codex-art"
OUT_DIR = ROOT / "public" / "assets" / "actors"
OUT_CONTACT = Path(os.environ.get("HERO_CONTACT_PATH", str(BRAIN_DIR / "screenshots" / "hero-idle-contact.png")))

CELL_W = 384
CELL_H = 288
ANCHOR_X = 192
ANCHOR_Y = 268

# 2× 高清规格（世界显示缩放到 0.47×，与 192×144 × 0.94 完全同身高）
TARGET_HEIGHT_BY_SHEET = {
    "berserker-idle": 222,
    "berserker-move": 214,
    "asura-idle": 210,
    "asura-move": 202,
}

HEROES = [
    ("berserker-idle", RAW_DIR / "berserker-idle-v2-raw.png"),
    ("berserker-move", RAW_DIR / "berserker-move-raw.png"),
    ("asura-idle", RAW_DIR / "asura-idle-v2-raw.png"),
    ("asura-move", RAW_DIR / "asura-move-raw.png"),
]


def is_slate_bg(r: int, g: int, b: int, bg: tuple[int, int, int]) -> bool:
    """判断是否为扁平灰蓝背景（#181c26 及其轻微编码浮差），保留人物 1px 暗描边。"""
    diff = abs(r - bg[0]) + abs(g - bg[1]) + abs(b - bg[2])
    return diff <= 26


def matte_transparent(src: Image.Image) -> Image.Image:
    """从四条图像边缘 flood-fill 剔除纯色背景，保留内部暗色护甲与发光裂纹/符文。"""
    rgba = src.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()
    bg = px[4, 4][:3]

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
        if a == 0 or is_slate_bg(r, g, b, bg):
            px[x, y] = (0, 0, 0, 0)
            if x > 0 and not visited[idx - 1]:
                q.append((x - 1, y))
            if x + 1 < w and not visited[idx + 1]:
                q.append((x + 1, y))
            if y > 0 and not visited[idx - w]:
                q.append((x, y - 1))
            if y + 1 < h and not visited[idx + w]:
                q.append((x, y + 1))

    # 二次剥离紧邻透明边界的抗锯齿半像素灰边
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            if abs(r - bg[0]) + abs(g - bg[1]) + abs(b - bg[2]) <= 24:
                if px[x - 1, y][3] == 0 or px[x + 1, y][3] == 0 or px[x, y - 1][3] == 0 or px[x, y + 1][3] == 0:
                    px[x, y] = (0, 0, 0, 0)

    return rgba


def bbox_dist(b1: tuple[int, int, int, int], b2: tuple[int, int, int, int]) -> float:
    dx = max(0, b1[0] - b2[2], b2[0] - b1[2])
    dy = max(0, b1[1] - b2[3], b2[1] - b1[3])
    return (dx * dx + dy * dy) ** 0.5


def split_four_frames(rgba: Image.Image) -> list[Image.Image]:
    """全分辨率 8-邻域连通分量提取 4 个主躯干，并将周围火星/波动光点按最近距归入所属帧。"""
    w, h = rgba.size
    alpha = rgba.getchannel("A")
    apx = alpha.load()
    labels = [0] * (w * h)
    comps: list[dict] = []
    cid = 0

    for y in range(h):
        row = y * w
        for x in range(w):
            idx = row + x
            if apx[x, y] < 32 or labels[idx] != 0:
                continue
            cid += 1
            q = deque([(x, y)])
            labels[idx] = cid
            cnt = 0
            sum_x = 0
            x0 = x1 = x
            y0 = y1 = y
            pixels: list[tuple[int, int]] = []
            while q:
                cx, cy = q.popleft()
                cnt += 1
                sum_x += cx
                pixels.append((cx, cy))
                if cx < x0:
                    x0 = cx
                if cx > x1:
                    x1 = cx
                if cy < y0:
                    y0 = cy
                if cy > y1:
                    y1 = cy
                for ny in range(max(0, cy - 1), min(h, cy + 2)):
                    noff = ny * w
                    for nx in range(max(0, cx - 1), min(w, cx + 2)):
                        nidx = noff + nx
                        if labels[nidx] == 0 and apx[nx, ny] >= 32:
                            labels[nidx] = cid
                            q.append((nx, ny))
            comps.append({"id": cid, "count": cnt, "cx": sum_x / cnt, "bbox": (x0, y0, x1, y1), "pixels": pixels})

    comps.sort(key=lambda c: c["count"], reverse=True)
    majors = sorted([c for c in comps if c["count"] >= 4000][:4], key=lambda c: c["cx"])
    if len(majors) < 4:
        raise RuntimeError(f"Expected 4 major hero frames, got {len(majors)}")

    assigned: list[list[dict]] = [[m] for m in majors]
    major_ids = {m["id"] for m in majors}
    for c in comps:
        if c["id"] in major_ids or c["count"] < 6:
            continue
        dists = [bbox_dist(c["bbox"], m["bbox"]) for m in majors]
        nearest = dists.index(min(dists))
        if dists[nearest] < 140:
            assigned[nearest].append(c)

    spx = rgba.load()
    frames: list[Image.Image] = []
    for group in assigned:
        gx0 = min(c["bbox"][0] for c in group)
        gy0 = min(c["bbox"][1] for c in group)
        gx1 = max(c["bbox"][2] for c in group)
        gy1 = max(c["bbox"][3] for c in group)
        cw = gx1 - gx0 + 1
        ch = gy1 - gy0 + 1
        canvas = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
        dpx = canvas.load()
        for c in group:
            for x, y in c["pixels"]:
                dpx[x - gx0, y - gy0] = spx[x, y]
        frames.append(canvas)
    return frames


def boots_center_x(frame: Image.Image) -> int:
    """取单帧底部 14% 区域（靴子）非透明像素的水平中点，防止扛剑/长剑不对称姿势偏移脚底阴影。"""
    w, h = frame.size
    apx = frame.getchannel("A").load()
    y_start = max(0, int(h * 0.86))
    xs = [x for y in range(y_start, h) for x in range(w) if apx[x, y] >= 32]
    if not xs:
        return w // 2
    return (min(xs) + max(xs)) // 2


def normalize_hero(name: str, src_path: Path) -> Image.Image:
    src = Image.open(src_path)
    rgba = matte_transparent(src)
    frames = split_four_frames(rgba)

    max_h = max(f.height for f in frames)
    scale = TARGET_HEIGHT_BY_SHEET[name] / max(1, max_h)

    sheet = Image.new("RGBA", (CELL_W * 4, CELL_H), (0, 0, 0, 0))
    for i, frame in enumerate(frames):
        nw = max(1, round(frame.width * scale))
        nh = max(1, round(frame.height * scale))
        if nw > CELL_W - 24:
            fit = (CELL_W - 24) / nw
            nw = round(nw * fit)
            nh = round(nh * fit)
        resized = frame.resize((nw, nh), Image.Resampling.LANCZOS)
        # 清理 Lanczos 重采样产生的极淡边缘半透明噪点
        rpx = resized.load()
        for ry in range(nh):
            for rx in range(nw):
                if rpx[rx, ry][3] < 20:
                    rpx[rx, ry] = (0, 0, 0, 0)
        local_x = max(8, min(CELL_W - nw - 8, ANCHOR_X - boots_center_x(resized)))
        paste_x = i * CELL_W + local_x
        paste_y = ANCHOR_Y - nh
        sheet.alpha_composite(resized, (paste_x, paste_y))

    out_path = OUT_DIR / f"{name}.png"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path)
    print(f"Saved {out_path} ({sheet.size[0]}x{sheet.size[1]}), frames={[f.size for f in frames]}")
    return sheet


def build_contact_sheet(sheets: list[tuple[str, Image.Image]]) -> None:
    sm_path = OUT_DIR / "swordmaster-c.png"
    rows_data: list[tuple[str, Image.Image]] = []
    if sm_path.exists():
        sm_full = Image.open(sm_path).convert("RGBA")
        sm_idle = sm_full.crop((0, 0, 192 * 4, 144)).resize((CELL_W * 4, CELL_H), Image.Resampling.NEAREST)
        sm_move = sm_full.crop((0, 144, 192 * 4, 288)).resize((CELL_W * 4, CELL_H), Image.Resampling.NEAREST)
        rows_data.append(("swordmaster-idle", sm_idle))
        rows_data.append(("swordmaster-move", sm_move))
    rows_data.extend(sheets)

    cols = 4
    rows = len(rows_data)
    board = Image.new("RGBA", (cols * CELL_W, rows * CELL_H), (20, 24, 34, 255))
    draw = ImageDraw.Draw(board)
    for r, (_, sheet) in enumerate(rows_data):
        board.alpha_composite(sheet, (0, r * CELL_H))
        for c in range(cols):
            x0 = c * CELL_W
            y0 = r * CELL_H
            draw.rectangle([x0, y0, x0 + CELL_W - 1, y0 + CELL_H - 1], outline=(58, 68, 92, 255))
            ax = x0 + ANCHOR_X
            ay = y0 + ANCHOR_Y
            draw.line([(ax - 6, ay), (ax + 6, ay)], fill=(255, 72, 72, 255), width=1)
            draw.line([(ax, ay - 6), (ax, ay + 6)], fill=(255, 72, 72, 255), width=1)
    OUT_CONTACT.parent.mkdir(parents=True, exist_ok=True)
    board.save(OUT_CONTACT)
    print(f"Saved contact sheet: {OUT_CONTACT}")


def main() -> None:
    sheets: list[tuple[str, Image.Image]] = []
    for name, src in HEROES:
        sheets.append((name, normalize_hero(name, src)))
    build_contact_sheet(sheets)


if __name__ == "__main__":
    main()
