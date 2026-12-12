#!/usr/bin/env python3
"""
提取 25 个职业立绘参考图、生成动作排版模板，并将生成的 3×4（或 1×4）动作图归一化为
1536×288（4 列 × 1 行，每格 384×288，脚底锚点 (192, 268)）透明 RGBA 精灵图集。

用法：
  python tools/normalize-roster-sprites.py --extract-refs
  python tools/normalize-roster-sprites.py --ids sword
  python tools/normalize-roster-sprites.py --ids soul-bender,ghostblade --contact-name sword
  python tools/normalize-roster-sprites.py --all
"""

from __future__ import annotations

import argparse
import os
import statistics
from collections import deque
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
ARTIFACT_DIR = Path(
    os.environ.get(
        "ARTIFACT_DIR",
        r"C:\Users\jtliqiuping\.gemini\antigravity\brain\fec93222-3ebc-486f-92be-731c23cae424",
    )
)
CONCEPT_DIR = ROOT / "docs" / "design" / "concepts" / "class-roster"
OUT_DIR = ROOT / "public" / "assets" / "actors"
REF_DIR = ARTIFACT_DIR / "scratch" / "class-refs"
RAW_DIR = ARTIFACT_DIR / "scratch" / "raw-motions"
CONTACT_DIR = ARTIFACT_DIR / "screenshots"

NEUTRAL_BG = (136, 142, 150)  # #888e96
CELL_W = 384
CELL_H = 288
ANCHOR_X = 192
ANCHOR_Y = 268

CONCEPT_SHEETS: list[tuple[str, str, list[list[str]]]] = [
    ("sword", "sword.png", [["sword", "soul-bender", "ghostblade"]]),
    ("gun", "gun.png", [["gun", "ranger", "launcher"], ["mechanic", "spitfire", "paramedic"]]),
    ("mage", "mage.png", [["mage", "elementalist", "summoner"], ["battle-mage", "witch", "enchantress"]]),
    ("fighter", "fighter.png", [["fighter", "nen-master", "striker"], ["brawler", "grappler"]]),
    ("priest", "priest.png", [["priest", "crusader", "infighter"], ["exorcist", "avenger"]]),
]

PROFESSION_GROUPS: dict[str, list[str]] = {
    prof: [cid for row in grid for cid in row] for prof, _, grid in CONCEPT_SHEETS
}
ALL_IDS: list[str] = [cid for _, _, grid in CONCEPT_SHEETS for row in grid for cid in row]

TARGET_HEIGHT_BY_ID: dict[str, int] = {
    # 鬼剑士
    "sword": 212,
    "sword-female": 210,
    "soul-bender": 236,
    "ghostblade": 212,
    # 神枪手（女 / 男）
    "gun": 208,
    "gun-male": 218,
    "ranger": 208,
    "launcher": 214,
    "mechanic": 208,
    "spitfire": 208,
    "paramedic": 208,
    # 魔法师（女 / 男）
    "mage": 204,
    "mage-male": 246,
    "elementalist": 246,
    "summoner": 246,
    "battle-mage": 256,
    "witch": 246,
    "enchantress": 216,
    # 格斗家（男）
    "fighter": 214,
    "fighter-female": 208,
    "nen-master": 214,
    "striker": 202,
    "brawler": 214,
    "grappler": 202,
    # 圣职者（男 / 女）
    "priest": 250,
    "priest-female": 248,
    "crusader": 250,
    "infighter": 250,
    "exorcist": 250,
    "avenger": 250,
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


def color_dist(c1: tuple[int, int, int], c2: tuple[int, int, int]) -> int:
    return abs(c1[0] - c2[0]) + abs(c1[1] - c2[1]) + abs(c1[2] - c2[2])


def matte_transparent(src: Image.Image, outer_tol: int = 30, pocket_tol: int = 24) -> Image.Image:
    """
    先从边缘 flood-fill 剔除外部背景，再对封闭内孔（腿间、臂间、武器环圈）做保守背景剔除：
    仅当封闭连通块颜色高度接近背景（L1 <= pocket_tol）且内部色彩方差极低时才剔除，避免误伤象牙白/浅灰护甲。
    """
    rgba = src.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()
    bg = sample_corner_bg(rgba)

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
        if a == 0 or color_dist((r, g, b), bg) <= outer_tol:
            px[x, y] = (0, 0, 0, 0)
            if x > 0 and not visited[idx - 1]:
                q.append((x - 1, y))
            if x + 1 < w and not visited[idx + 1]:
                q.append((x + 1, y))
            if y > 0 and not visited[idx - w]:
                q.append((x, y - 1))
            if y + 1 < h and not visited[idx + w]:
                q.append((x, y + 1))

    # 保守清理内部闭合背景孔洞（两腿之间、手臂与躯干之间）
    pocket_visited = bytearray(w * h)
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            idx = y * w + x
            if pocket_visited[idx]:
                continue
            r, g, b, a = px[x, y]
            if a == 0 or color_dist((r, g, b), bg) > pocket_tol:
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
                    if color_dist((nr, ng, nb), bg) <= pocket_tol:
                        if not pocket_visited[nidx]:
                            pocket_visited[nidx] = 1
                            pq.append((nx, ny))
                    elif max(nr, ng, nb) < 95:
                        adjacent_to_dark = True
            if adjacent_to_dark and len(comp) >= 6:
                for px_x, px_y in comp:
                    px[px_x, px_y] = (0, 0, 0, 0)

    # 二次剥离紧邻透明边界的抗锯齿灰边
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            if color_dist((r, g, b), bg) <= outer_tol:
                if px[x - 1, y][3] == 0 or px[x + 1, y][3] == 0 or px[x, y - 1][3] == 0 or px[x, y + 1][3] == 0:
                    px[x, y] = (0, 0, 0, 0)

    defringe_rgba(rgba, bg)
    return rgba


def defringe_rgba(rgba: Image.Image, bg: tuple[int, int, int] = NEUTRAL_BG) -> None:
    """2-pass 边界去灰边（color unmixing）：清理距透明边界 <=2px 且接近中性灰底色的半透明抗锯齿晕边。"""
    w, h = rgba.size
    px = rgba.load()
    dist_map = [99] * (w * h)
    bq: deque[tuple[int, int]] = deque()
    for y in range(h):
        for x in range(w):
            if px[x, y][3] <= 12:
                if px[x, y][3] > 0:
                    px[x, y] = (0, 0, 0, 0)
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
            ld = color_dist((r, g, b), bg)
            if ld < 96:
                soft_a = min(1.0, max(0.0, (ld - 24.0) / 72.0))
                if soft_a < 0.16:
                    px[x, y] = (0, 0, 0, 0)
                    continue
                inv_a = max(soft_a, 0.25)
                fr = round(max(0, min(255, (r - (1.0 - soft_a) * bg[0]) / inv_a)))
                fg = round(max(0, min(255, (g - (1.0 - soft_a) * bg[1]) / inv_a)))
                fb = round(max(0, min(255, (b - (1.0 - soft_a) * bg[2]) / inv_a)))
                if d == 1 and soft_a < 0.88:
                    fr = round(fr * 0.45)
                    fg = round(fg * 0.45)
                    fb = round(fb * 0.45)
                na = round(a * (0.45 + 0.55 * soft_a)) if d == 1 else a
                px[x, y] = (fr, fg, fb, na)


def bbox_dist(b1: tuple[int, int, int, int], b2: tuple[int, int, int, int]) -> float:
    dx = max(0, b1[0] - b2[2], b2[0] - b1[2])
    dy = max(0, b1[1] - b2[3], b2[1] - b1[3])
    return (dx * dx + dy * dy) ** 0.5


def extract_components(rgba: Image.Image, alpha_thresh: int = 32, downscale: int = 1) -> list[dict]:
    w, h = rgba.size
    alpha = rgba.getchannel("A")
    if downscale > 1:
        sw, sh = max(1, w // downscale), max(1, h // downscale)
        work = alpha.resize((sw, sh), Image.Resampling.BOX)
    else:
        sw, sh = w, h
        work = alpha
    apx = work.load()
    labels = [0] * (sw * sh)
    comps: list[dict] = []
    cid = 0
    for y in range(sh):
        row = y * sw
        for x in range(sw):
            idx = row + x
            if apx[x, y] < alpha_thresh or labels[idx] != 0:
                continue
            cid += 1
            q = deque([(x, y)])
            labels[idx] = cid
            cnt = 0
            sum_x = 0
            sum_y = 0
            x0 = x1 = x
            y0 = y1 = y
            pixels: list[tuple[int, int]] = []
            while q:
                cx, cy = q.popleft()
                cnt += 1
                sum_x += cx
                sum_y += cy
                pixels.append((cx, cy))
                if cx < x0:
                    x0 = cx
                if cx > x1:
                    x1 = cx
                if cy < y0:
                    y0 = cy
                if cy > y1:
                    y1 = cy
                for ny in range(max(0, cy - 1), min(sh, cy + 2)):
                    noff = ny * sw
                    for nx in range(max(0, cx - 1), min(sw, cx + 2)):
                        nidx = noff + nx
                        if labels[nidx] == 0 and apx[nx, ny] >= alpha_thresh:
                            labels[nidx] = cid
                            q.append((nx, ny))
            comps.append({
                "id": cid,
                "count": cnt,
                "cx": (sum_x / cnt) * downscale,
                "cy": (sum_y / cnt) * downscale,
                "bbox": (x0 * downscale, y0 * downscale, min(w - 1, (x1 + 1) * downscale - 1), min(h - 1, (y1 + 1) * downscale - 1)),
                "pixels": pixels,
            })
    return comps


def split_frames_by_row(rgba: Image.Image, expected_count: int = 4) -> list[Image.Image]:
    """全分辨率 8-邻域连通分量提取 expected_count 个主躯干，并将浮游物体/火花归入最近主躯干。"""
    w, h = rgba.size
    comps = extract_components(rgba, alpha_thresh=32, downscale=1)
    comps.sort(key=lambda c: c["count"], reverse=True)
    majors = sorted([c for c in comps if c["count"] >= 2000][:expected_count], key=lambda c: c["cx"])
    if len(majors) < expected_count:
        # 兜底：若某两个大块粘连或人物偏细，退回局部谷底切分
        px = rgba.load()
        cols = [sum(1 for y in range(h) if px[x, y][3] >= 120) for x in range(w)]
        splits = [0]
        for i in range(1, expected_count):
            c = int(w * i / expected_count)
            lo, hi = max(0, c - w // (expected_count * 3)), min(w - 1, c + w // (expected_count * 3))
            min_v = min(cols[x] for x in range(lo, hi + 1))
            cands = [x for x in range(lo, hi + 1) if cols[x] == min_v]
            splits.append(cands[len(cands) // 2])
        splits.append(w)
        out: list[Image.Image] = []
        for k in range(expected_count):
            sub = rgba.crop((splits[k], 0, splits[k + 1], h))
            bb = sub.getbbox()
            out.append(sub.crop(bb) if bb else sub)
        return out

    assigned: list[list[dict]] = [[m] for m in majors]
    major_ids = {m["id"] for m in majors}
    for c in comps:
        if c["id"] in major_ids or c["count"] < 6:
            continue
        dists = [bbox_dist(c["bbox"], m["bbox"]) for m in majors]
        nearest = dists.index(min(dists))
        if dists[nearest] < 160:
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


def split_three_rows(rgba: Image.Image) -> list[Image.Image]:
    """按水平像素密度谷底把 3×4 动作图切分成 idle / walk / move 三行。"""
    w, h = rgba.size
    apx = rgba.getchannel("A").load()
    row_counts = [sum(1 for x in range(w) if apx[x, y] >= 32) for y in range(h)]

    def valley_y(lo_frac: float, hi_frac: float) -> int:
        lo, hi = int(h * lo_frac), int(h * hi_frac)
        min_v = min(row_counts[y] for y in range(lo, hi + 1))
        cands = [y for y in range(lo, hi + 1) if row_counts[y] == min_v]
        return cands[len(cands) // 2]

    y1 = valley_y(0.24, 0.43)
    y2 = valley_y(0.57, 0.76)
    return [rgba.crop((0, 0, w, y1)), rgba.crop((0, y1, w, y2)), rgba.crop((0, y2, w, h))]


def torso_center_x(frame: Image.Image) -> int:
    """以躯干中段（前景高度 24%~52%）每行最长连续不透明段中点的中位数定位横向中心，避免武器/披风拉偏锚点。"""
    w, h = frame.size
    apx = frame.getchannel("A").load()
    fg_ys = [y for y in range(h) if any(apx[x, y] >= 32 for x in range(w))]
    if not fg_ys:
        return w // 2
    y0, y1 = min(fg_ys), max(fg_ys)
    bh = max(1, y1 - y0 + 1)
    centers: list[float] = []
    for y in range(y0 + int(bh * 0.24), y0 + int(bh * 0.52) + 1):
        runs: list[tuple[int, float]] = []
        cur_s: int | None = None
        last_x = -10
        for x in range(w):
            if apx[x, y] >= 32:
                if cur_s is None:
                    cur_s = x
                elif x - last_x > 3:
                    runs.append((last_x - cur_s + 1, (cur_s + last_x) * 0.5))
                    cur_s = x
                last_x = x
        if cur_s is not None:
            runs.append((last_x - cur_s + 1, (cur_s + last_x) * 0.5))
        if runs:
            runs.sort(reverse=True)
            centers.append(runs[0][1])
    if not centers:
        return w // 2
    return round(statistics.median(centers))


def strip_floor_baselines(rgba: Image.Image, row_y0: int, row_y1: int) -> None:
    """清除立绘行底部的细长地面基准线（上方悬空无人物腿部像素处），避免把多个角色连通在一起。"""
    w = rgba.width
    px = rgba.load()
    opaque_rows = [y for y in range(row_y0, row_y1) if any(px[x, y][3] >= 32 for x in range(w))]
    if not opaque_rows:
        return
    bottom_y = max(opaque_rows)
    band_top = max(row_y0, bottom_y - 24)
    check_top = max(row_y0, band_top - 45)
    for x in range(w):
        has_body_above = any(px[x, y][3] >= 32 for y in range(check_top, band_top))
        if not has_body_above:
            for y in range(band_top, bottom_y + 1):
                px[x, y] = (0, 0, 0, 0)


def extract_refs() -> None:
    REF_DIR.mkdir(parents=True, exist_ok=True)
    for prof, filename, grid in CONCEPT_SHEETS:
        src = Image.open(CONCEPT_DIR / filename)
        rgba = matte_transparent(src, outer_tol=26, pocket_tol=16)
        w, h = rgba.size
        if len(grid) == 1:
            strip_floor_baselines(rgba, 0, h)
        else:
            strip_floor_baselines(rgba, 0, h // 2)
            strip_floor_baselines(rgba, h // 2, h)
        comps = extract_components(rgba, alpha_thresh=32, downscale=1)
        expected_total = sum(len(r) for r in grid)

        # 按行分配（1 行或 2 行）
        row_buckets: list[list[dict]] = [[] for _ in grid]
        for c in comps:
            if c["count"] < 12:
                continue
            r_idx = 0 if len(grid) == 1 else (0 if c["cy"] < h * 0.5 else 1)
            row_buckets[r_idx].append(c)

        spx = rgba.load()
        for r_idx, names in enumerate(grid):
            r_comps = row_buckets[r_idx]
            r_comps.sort(key=lambda c: c["count"], reverse=True)
            majors = sorted([c for c in r_comps if c["count"] >= 4000][: len(names)], key=lambda c: c["cx"])
            if len(majors) != len(names):
                raise RuntimeError(f"{filename} row {r_idx}: expected {len(names)} bodies, got {len(majors)}")
            assigned: list[list[dict]] = [[m] for m in majors]
            major_ids = {m["id"] for m in majors}
            for c in r_comps:
                if c["id"] in major_ids:
                    continue
                # 丢弃独立细长脚底基准横线（宽远大于高且靠近脚底以下）
                bx0, by0, bx1, by1 = c["bbox"]
                bw, bh = bx1 - bx0 + 1, by1 - by0 + 1
                if bh <= 8 and bw >= 80:
                    continue
                dists = [bbox_dist(c["bbox"], m["bbox"]) for m in majors]
                nearest = dists.index(min(dists))
                if dists[nearest] < 180:
                    assigned[nearest].append(c)

            for cid, group in zip(names, assigned):
                gx0 = min(c["bbox"][0] for c in group)
                gy0 = min(c["bbox"][1] for c in group)
                gx1 = max(c["bbox"][2] for c in group)
                gy1 = max(c["bbox"][3] for c in group)
                cw, ch = gx1 - gx0 + 1, gy1 - gy0 + 1
                side = max(cw, ch) + 80
                canvas = Image.new("RGBA", (side, side), (*NEUTRAL_BG, 255))
                ox = (side - cw) // 2
                oy = (side - ch) // 2
                cpx = canvas.load()
                for c in group:
                    for x, y in c["pixels"]:
                        px_val = spx[x, y]
                        if px_val[3] > 0:
                            # Alpha composite over neutral bg
                            a = px_val[3] / 255.0
                            r = round(px_val[0] * a + NEUTRAL_BG[0] * (1 - a))
                            g = round(px_val[1] * a + NEUTRAL_BG[1] * (1 - a))
                            b = round(px_val[2] * a + NEUTRAL_BG[2] * (1 - a))
                            cpx[ox + x - gx0, oy + y - gy0] = (r, g, b, 255)
                out_path = REF_DIR / f"{cid}.png"
                canvas.save(out_path)
        print(f"[{prof}] extracted {expected_total} refs from {filename}")

    # 生成 3×4 动作布局参考图（阿修罗 idle / walk / move 贴在纯中性灰底）
    layout = Image.new("RGBA", (1536, 1024), (*NEUTRAL_BG, 255))
    placements = [("idle", 20), ("walk", 350), ("move", 680)]
    for motion, y_off in placements:
        strip = Image.open(OUT_DIR / f"asura-{motion}.png").convert("RGBA")
        layout.alpha_composite(strip, (0, y_off))
    layout_path = REF_DIR / "_layout-ref-asura.png"
    layout.save(layout_path)
    print(f"Saved layout reference: {layout_path}")


def find_raw_sheet(cid: str) -> Path | None:
    slug = cid.replace("-", "_")
    candidates: list[Path] = [
        RAW_DIR / f"{cid}-sheet.png",
        RAW_DIR / f"{cid}-sheet.jpg",
    ]
    for folder in (RAW_DIR, ARTIFACT_DIR):
        if not folder.exists():
            continue
        for prefix in (f"{cid}-sheet", f"{cid}_sheet", f"{slug}-sheet", f"{slug}_sheet"):
            candidates.extend(sorted(folder.glob(f"{prefix}*.png")))
            candidates.extend(sorted(folder.glob(f"{prefix}*.jpg")))
            candidates.extend(sorted(folder.glob(f"{prefix}*.webp")))
    existing = [path for path in candidates if path.exists()]
    if not existing:
        return None
    existing.sort(key=lambda p: p.stat().st_mtime, reverse=True)
    return existing[0]


def normalize_character(cid: str) -> dict[str, Image.Image]:
    sheet_path = find_raw_sheet(cid)
    row_imgs: dict[str, Image.Image] = {}
    if sheet_path is not None:
        src = Image.open(sheet_path)
        rgba = matte_transparent(src)
        rows = split_three_rows(rgba)
        for motion, row_img in zip(("idle", "walk", "move"), rows):
            row_imgs[motion] = row_img
    else:
        for motion in ("idle", "walk", "move"):
            p = RAW_DIR / f"{cid}-{motion}-raw.png"
            if not p.exists():
                raise FileNotFoundError(f"Missing raw sheet for {cid} in {RAW_DIR} / {ARTIFACT_DIR}")
            row_imgs[motion] = matte_transparent(Image.open(p))

    frames_by_motion: dict[str, list[Image.Image]] = {}
    for motion in ("idle", "walk", "move"):
        frames_by_motion[motion] = split_frames_by_row(row_imgs[motion], 4)

    idle_max_h = max(f.height for f in frames_by_motion["idle"])
    base_scale = TARGET_HEIGHT_BY_ID[cid] / max(1, idle_max_h)

    outputs: dict[str, Image.Image] = {}
    for motion in ("idle", "walk", "move"):
        sheet = Image.new("RGBA", (CELL_W * 4, CELL_H), (0, 0, 0, 0))
        for i, frame in enumerate(frames_by_motion[motion]):
            nw = max(1, round(frame.width * base_scale))
            nh = max(1, round(frame.height * base_scale))
            max_w = CELL_W - 16
            max_h = ANCHOR_Y - 6
            if nw > max_w or nh > max_h:
                fit = min(max_w / nw, max_h / nh)
                nw = max(1, round(nw * fit))
                nh = max(1, round(nh * fit))
            resized = frame.resize((nw, nh), Image.Resampling.LANCZOS)
            rpx = resized.load()
            for ry in range(nh):
                for rx in range(nw):
                    if rpx[rx, ry][3] < 20:
                        rpx[rx, ry] = (0, 0, 0, 0)
            local_x = max(8, min(CELL_W - nw - 8, ANCHOR_X - torso_center_x(resized)))
            paste_x = i * CELL_W + local_x
            target_y = ANCHOR_Y - 10 if (cid == "witch" and motion == "move") else ANCHOR_Y
            paste_y = max(4, target_y - nh)
            sheet.alpha_composite(resized, (paste_x, paste_y))
        out_path = OUT_DIR / f"{cid}-{motion}.png"
        out_path.parent.mkdir(parents=True, exist_ok=True)
        sheet.save(out_path)
        outputs[motion] = sheet
    print(f"Normalized {cid}: scale={base_scale:.3f}, idle_h={idle_max_h}")
    return outputs


def normalize_single_strip(strip_path: Path, cid: str, motion: str) -> Image.Image:
    """将单行 4 帧（walk / move）原始长条按同角色 idle 身高比例归一化、去灰边并按躯干中心对齐到 1536×288。"""
    idle_path = OUT_DIR / f"{cid}-idle.png"
    target_h = TARGET_HEIGHT_BY_ID.get(cid, 212)
    if idle_path.exists():
        idle_im = Image.open(idle_path).convert("RGBA")
        cell_w = idle_im.width // 4
        hs = []
        for idx in range(4):
            bb = idle_im.crop((idx * cell_w, 0, (idx + 1) * cell_w, idle_im.height)).getbbox()
            if bb:
                hs.append(bb[3] - bb[1])
        if hs:
            target_h = round(statistics.median(hs))

    raw = matte_transparent(Image.open(strip_path))
    frames = split_frames_by_row(raw, 4)
    # 以行走/奔跑帧高度为基准，或与站立躯干高度匹配（run 时略前倾，允许 0.94~1.0 的视觉体量匹配）
    raw_hs = sorted(f.height for f in frames)
    ref_raw_h = raw_hs[len(raw_hs) // 2]
    height_ratio = 1.05 if motion == "walk" else 0.96
    scale = (target_h * height_ratio) / max(1, ref_raw_h)

    sheet = Image.new("RGBA", (CELL_W * 4, CELL_H), (0, 0, 0, 0))
    for i, frame in enumerate(frames):
        nw = max(1, round(frame.width * scale))
        nh = max(1, round(frame.height * scale))
        max_w = CELL_W - 16
        max_h = ANCHOR_Y - 6
        if nw > max_w or nh > max_h:
            fit = min(max_w / nw, max_h / nh)
            nw = max(1, round(nw * fit))
            nh = max(1, round(nh * fit))
        resized = frame.resize((nw, nh), Image.Resampling.LANCZOS)
        rpx = resized.load()
        for ry in range(nh):
            for rx in range(nw):
                if rpx[rx, ry][3] < 20:
                    rpx[rx, ry] = (0, 0, 0, 0)
        local_x = max(8, min(CELL_W - nw - 8, ANCHOR_X - torso_center_x(resized)))
        paste_y = max(4, ANCHOR_Y - nh)
        sheet.alpha_composite(resized, (i * CELL_W + local_x, paste_y))

    out_path = OUT_DIR / f"{cid}-{motion}.png"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path)
    print(f"Normalized single strip {cid}-{motion} -> {out_path} (scale={scale:.3f})")
    return sheet


def recenter_existing(ids: list[str]) -> None:
    """原地重对齐既有 1536×288 精灵表：去灰边并将每帧躯干横向中心对准 ANCHOR_X=192，脚底对准 ANCHOR_Y=268。"""
    for cid in ids:
        for motion in ("idle", "walk", "move"):
            path = OUT_DIR / f"{cid}-{motion}.png"
            if not path.exists():
                continue
            src = Image.open(path).convert("RGBA")
            cell_w = src.width // 4
            cell_h = src.height
            out = Image.new("RGBA", (src.width, cell_h), (0, 0, 0, 0))
            shifted: list[int] = []
            for i in range(4):
                cell = src.crop((i * cell_w, 0, (i + 1) * cell_w, cell_h))
                bb = cell.getbbox()
                if not bb:
                    continue
                sub = cell.crop(bb)
                defringe_rgba(sub, NEUTRAL_BG)
                sub_bb = sub.getbbox()
                if sub_bb:
                    sub = sub.crop(sub_bb)
                tcx = torso_center_x(sub)
                nx = max(8, min(cell_w - sub.width - 8, ANCHOR_X - tcx))
                ny = max(4, ANCHOR_Y - sub.height)
                out.alpha_composite(sub, (i * cell_w + nx, ny))
                shifted.append(nx + tcx)
            out.save(path)
            print(f"Recentered {cid}-{motion}: torso_cx={shifted}")


def build_contact(ids: list[str], name: str) -> None:
    rows_data: list[tuple[str, Image.Image]] = []
    asura_idle = OUT_DIR / "asura-idle.png"
    if asura_idle.exists():
        rows_data.append(("ref:asura-idle", Image.open(asura_idle).convert("RGBA")))
    for cid in ids:
        for motion in ("idle", "walk", "move"):
            p = OUT_DIR / f"{cid}-{motion}.png"
            if p.exists():
                rows_data.append((f"{cid}-{motion}", Image.open(p).convert("RGBA")))

    cols = 4
    rows = len(rows_data)
    board = Image.new("RGBA", (cols * CELL_W, rows * CELL_H), (20, 24, 34, 255))
    draw = ImageDraw.Draw(board)
    for r, (label, sheet) in enumerate(rows_data):
        board.alpha_composite(sheet, (0, r * CELL_H))
        for c in range(cols):
            x0 = c * CELL_W
            y0 = r * CELL_H
            draw.rectangle([x0, y0, x0 + CELL_W - 1, y0 + CELL_H - 1], outline=(58, 68, 92, 255))
            ax = x0 + ANCHOR_X
            ay = y0 + ANCHOR_Y
            draw.line([(ax - 6, ay), (ax + 6, ay)], fill=(255, 72, 72, 255), width=1)
            draw.line([(ax, ay - 6), (ax, ay + 6)], fill=(255, 72, 72, 255), width=1)
        draw.text((8, r * CELL_H + 8), label, fill=(216, 191, 140, 255))
    CONTACT_DIR.mkdir(parents=True, exist_ok=True)
    out = CONTACT_DIR / f"contact-{name}.png"
    board.save(out)
    print(f"Saved contact sheet: {out}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--extract-refs", action="store_true")
    parser.add_argument("--ids", type=str, default="")
    parser.add_argument("--all", action="store_true")
    parser.add_argument("--recenter-existing", type=str, default="")
    parser.add_argument("--single-strip", type=str, default="")
    parser.add_argument("--cid", type=str, default="")
    parser.add_argument("--motion", type=str, default="")
    parser.add_argument("--contact-name", type=str, default="")
    args = parser.parse_args()

    if args.extract_refs:
        extract_refs()
        return

    if args.single_strip:
        if not args.cid or args.motion not in ("idle", "walk", "move"):
            parser.error("--single-strip requires --cid and --motion (idle|walk|move)")
        normalize_single_strip(Path(args.single_strip), args.cid, args.motion)
        build_contact([args.cid], args.contact_name or args.cid)
        return

    if args.recenter_existing:
        r_ids = [x.strip() for x in args.recenter_existing.split(",") if x.strip()]
        recenter_existing(r_ids)
        build_contact(r_ids, args.contact_name or "recentered")
        return

    ids = ALL_IDS if args.all else [x.strip() for x in args.ids.split(",") if x.strip()]
    if not ids:
        parser.error("Specify --extract-refs, --ids, or --all")

    for cid in ids:
        normalize_character(cid)

    contact_name = args.contact_name or (ids[0] if len(ids) == 1 else "batch")
    build_contact(ids, contact_name)


if __name__ == "__main__":
    main()
