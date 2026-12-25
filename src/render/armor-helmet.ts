import type { AvatarPalette, Rgb } from '../data/appearance';

const rgb = (c: Rgb): string => `rgb(${c[0]},${c[1]},${c[2]})`;
const darkOutline = (c: Rgb): string =>
  `rgb(${Math.max(12, Math.round(c[0] * 0.22))},${Math.max(10, Math.round(c[1] * 0.22))},${Math.max(14, Math.round(c[2] * 0.24))})`;
const shadowFill = (c: Rgb): string =>
  `rgb(${Math.round(c[0] * 0.65)},${Math.round(c[1] * 0.65)},${Math.round(c[2] * 0.65)})`;

/**
 * 绘制像素风翼盔（24×18 逻辑像素栅格，放大到目标 Canvas 尺寸，绝无抗锯齿糊边）。
 * 1:1 对应装备栏中的重甲/板甲翼盔造型：深色描边、主甲冠、亮色高光棱、鎏金眉檐与双侧翼羽。
 */
export function drawArmorHelmetOnCanvas2D(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  palette: AvatarPalette,
): void {
  ctx.clearRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = false;
  const sx = width / 24;
  const sy = height / 18;
  const px = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x * sx), Math.round(y * sy), Math.max(1, Math.round(w * sx)), Math.max(1, Math.round(h * sy)));
  };

  const out = darkOutline(palette.primary);
  const pri = rgb(palette.primary);
  const shd = shadowFill(palette.primary);
  const sec = rgb(palette.secondary);
  const trm = rgb(palette.trim);

  // 外轮廓（头盔主体 + 两侧翼羽轮廓，开放式额盔不遮挡面部）
  px(7, 2, 10, 1, out);
  px(5, 3, 14, 1, out);
  px(4, 4, 16, 1, out);
  px(3, 5, 18, 2, out);
  px(1, 4, 3, 4, out);
  px(20, 4, 3, 4, out);
  px(2, 7, 20, 3, out);
  px(4, 10, 16, 2, out);
  px(5, 12, 14, 1, out);

  // 头盔穹顶主甲 + 高光脊
  px(7, 3, 10, 1, sec);
  px(6, 4, 12, 2, pri);
  px(10, 3, 4, 6, sec);
  px(11, 2, 2, 7, trm);
  px(5, 6, 14, 3, pri);
  px(5, 9, 14, 1, shd);

  // 额前金饰护眉（止步于眉檐 y=11，绝不下垂挡眼挡脸）
  px(5, 10, 14, 2, trm);
  px(10, 9, 4, 3, trm);
  px(11, 10, 2, 1, '#fff8dc');

  // 两侧天使/战甲侧翼（左/右）
  px(2, 4, 2, 2, trm);
  px(1, 5, 2, 3, sec);
  px(3, 7, 2, 2, trm);
  px(20, 4, 2, 2, trm);
  px(21, 5, 2, 3, sec);
  px(19, 7, 2, 2, trm);
}
