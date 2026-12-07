#!/usr/bin/env python3
"""
将 Codex 生成的 3 套场景无人物背景与地面图归一化为横向无缝循环图层。

策略：
- backdrop 保持完整构图等比缩放到高 512px（不裁切顶部月亮/屋檐/钟楼尖顶），
  按需微裁左右极边缘停在建筑立柱/壁面自然接点后做 [正向 | 水平镜像] 无缝拼接（零重影）。
- floor 缩放到 1024 × 216 后做 [正向 | 水平镜像] 无缝拼接。

输出（public/assets/stages/<id>/）：
- backdrop.png
- floor.png
"""

from __future__ import annotations

import os
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = Path(
    os.environ.get(
        "RAW_ART_DIR",
        r"C:\Users\jtliqiuping\.gemini\antigravity\brain\be413530-d960-4b44-b683-798a7469afe3\scratch\raw-art",
    )
)
OUT_DIR = ROOT / "public" / "assets" / "stages"

STAGES = ("training", "ghost-train", "town")
BACKDROP_H = 512
FLOOR_HALF_W = 1024
FLOOR_H = 216

# 各 backdrop 可选横向裁切比例 [left_ratio, right_ratio]，让镜像接缝落在柱子或墙隙处
BACKDROP_X_CROP = {
    # 道场最右侧 (x>0.93) 是半截红布幡，裁到右侧木柱中心 (0.922) 使镜像自然成柱
    "training": (0.045, 0.922),
    # 幽灵列车右侧略裁到最后一扇幽灵车窗边缘前一点，与右侧石柱衔接自然
    "ghost-train": (0.04, 0.985),
    # 城镇保留完整街道与钟楼天际线，略去最右侧半截红白雨棚边缘
    "town": (0.0, 0.925),
}


def mirror_tile(img: Image.Image) -> Image.Image:
    """将图像水平拼接其镜像，中缝与首尾均为同侧延续，零重影零接缝。"""
    w, h = img.size
    out = Image.new("RGBA", (w * 2, h))
    out.paste(img, (0, 0))
    out.paste(img.transpose(Image.Transpose.FLIP_LEFT_RIGHT), (w, 0))
    return out


def process_backdrop(stage: str, src_path: Path, dst_path: Path) -> None:
    im = Image.open(src_path).convert("RGBA")
    sw, sh = im.size
    l_ratio, r_ratio = BACKDROP_X_CROP.get(stage, (0.0, 1.0))
    x0 = round(sw * l_ratio)
    x1 = round(sw * r_ratio)
    cropped = im.crop((x0, 0, x1, sh))
    cw, ch = cropped.size
    # 保持完整高度等比缩放到 BACKDROP_H=512，确保月亮/石拱/屋檐/钟楼尖顶 100% 保留
    scaled_w = round(cw * (BACKDROP_H / ch))
    resized = cropped.resize((scaled_w, BACKDROP_H), Image.Resampling.LANCZOS)
    tiled = mirror_tile(resized)
    dst_path.parent.mkdir(parents=True, exist_ok=True)
    tiled.save(dst_path, "PNG")
    print(f"已输出 backdrop: {dst_path} {tiled.size}")


def process_floor(src_path: Path, dst_path: Path) -> None:
    im = Image.open(src_path).convert("RGBA")
    resized = im.resize((FLOOR_HALF_W, FLOOR_H), Image.Resampling.LANCZOS)
    tiled = mirror_tile(resized)
    dst_path.parent.mkdir(parents=True, exist_ok=True)
    tiled.save(dst_path, "PNG")
    print(f"已输出 floor:    {dst_path} {tiled.size}")


def main() -> None:
    for stage in STAGES:
        b_src = RAW_DIR / f"raw-{stage}-backdrop.png"
        f_src = RAW_DIR / f"raw-{stage}-floor.png"
        if not b_src.exists() or not f_src.exists():
            raise FileNotFoundError(f"{stage} 缺少原始图: {b_src} 或 {f_src}")
        process_backdrop(stage, b_src, OUT_DIR / stage / "backdrop.png")
        process_floor(f_src, OUT_DIR / stage / "floor.png")


if __name__ == "__main__":
    main()
