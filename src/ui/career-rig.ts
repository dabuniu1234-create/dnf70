import type { PreviewDesign } from '../data/characters/preview-designs';

export type PreviewMotion = 'idle' | 'walk' | 'run';
type Point = readonly [number, number];
type Painter = CanvasRenderingContext2D;

const INK = '#19151f';
const DARK = '#2b2632';
const METAL = '#788392';
const TAU = Math.PI * 2;

function shade(hex: string, amount: number): string {
  const color = Number.parseInt(hex.slice(1), 16);
  const channels = [color >> 16, (color >> 8) & 255, color & 255];
  return '#' + channels.map((channel) => {
    const value = amount < 0 ? channel * (1 + amount) : channel + (255 - channel) * amount;
    return Math.round(value).toString(16).padStart(2, '0');
  }).join('');
}

function contour(ctx: Painter, points: readonly Point[]): void {
  const [first, ...rest] = points;
  if (!first) return;
  ctx.beginPath();
  ctx.moveTo(...first);
  for (const point of rest) ctx.lineTo(...point);
  ctx.closePath();
}

function piece(ctx: Painter, points: readonly Point[], color: string, depth = 0.38): void {
  const xs = points.map((point) => point[0]);
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const gradient = ctx.createLinearGradient(left, 0, right + 0.001, 0);
  gradient.addColorStop(0, shade(color, -depth));
  gradient.addColorStop(0.36, color);
  gradient.addColorStop(0.68, shade(color, depth * 0.54));
  gradient.addColorStop(1, shade(color, -depth * 0.25));
  contour(ctx, points);
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function line(ctx: Painter, points: readonly Point[], color: string, width = 1): void {
  const [first, ...rest] = points;
  if (!first) return;
  ctx.beginPath();
  ctx.moveTo(...first);
  for (const point of rest) ctx.lineTo(...point);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function dot(ctx: Painter, x: number, y: number, radius: number, color: string): void {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.fillStyle = color;
  ctx.fill();
}

function segment(ctx: Painter, a: Point, b: Point, startWidth: number, endWidth: number, color: string): void {
  ctx.save();
  ctx.translate(...a);
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = Math.hypot(dx, dy);
  ctx.rotate(Math.atan2(dy, dx) - Math.PI / 2);
  piece(ctx, [
    [-startWidth * 0.82, 0], [startWidth * 0.77, 0], [startWidth, length * 0.23],
    [endWidth, length * 0.83], [endWidth * 0.85, length], [-endWidth * 0.88, length],
    [-endWidth * 1.07, length * 0.77], [-startWidth, length * 0.21],
  ], color);
  line(ctx, [[startWidth * 0.44, 2], [endWidth * 0.4, length - 2]], shade(color, 0.32), 0.9);
  line(ctx, [[-startWidth * 0.61, length * 0.22], [-endWidth * 0.65, length * 0.72]], shade(color, -0.28));
  ctx.restore();
}

function joint(a: Point, b: Point, length: number, direction: number): Point {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const distance = Math.max(1, Math.hypot(dx, dy));
  const bend = Math.sqrt(Math.max(0, length * length - distance * distance * 0.25));
  return [(a[0] + b[0]) / 2 + direction * dy / distance * bend, (a[1] + b[1]) / 2 - direction * dx / distance * bend];
}

function step(phase: number, stride: number, lift: number, stance: number): Point {
  const t = phase % 1;
  if (t < stance) return [stride * (1 - 2 * t / stance), 0];
  const swing = (t - stance) / (1 - stance);
  const eased = swing * swing * (3 - 2 * swing);
  return [stride * (2 * eased - 1), -lift * Math.sin(Math.PI * swing)];
}

function leg(ctx: Painter, hip: Point, foot: Point, design: PreviewDesign, near: boolean): void {
  const knee = joint(hip, foot, 43, 1);
  const cloth = near ? shade(design.cloth, -0.28) : shade(design.cloth, -0.6);
  const boot = near ? '#44404c' : '#302b37';
  segment(ctx, hip, knee, 11 * design.build, 8, cloth);
  segment(ctx, knee, foot, 8.5, 5, boot);
  const [kx, ky] = knee;
  if (design.outfit === 'plate') piece(ctx, [[kx - 6, ky - 6], [kx + 5, ky - 7], [kx + 10, ky], [kx + 4, ky + 7], [kx - 5, ky + 5]], METAL);
  else line(ctx, [[kx - 5, ky + 10], [kx + 5, ky + 12]], shade(design.trim, -0.45), 1);
  const [x, y] = foot;
  piece(ctx, [[x - 5, y - 6], [x + 5, y - 6], [x + 7, y - 3], [x + 16, y - 1], [x + 16, y + 4], [x - 6, y + 4]], boot);
  line(ctx, [[x - 3, y + 1], [x + 13, y + 1]], '#938889', 1);
}

function weapon(ctx: Painter, hand: Point, design: PreviewDesign, swing: number): void {
  const kind = design.weapon;
  const accent = design.trim;
  ctx.save();
  ctx.translate(...hand);
  ctx.rotate(swing);
  switch (kind) {
    case 'sword':
    case 'katana':
    case 'hook': {
      const hooked = kind === 'hook';
      ctx.rotate(kind === 'katana' ? 0.9 : 0.65);
      piece(ctx, [[-4, -11], [-5, -67], [hooked ? 9 : 1, -86], [hooked ? 14 : -1, -77], [4, -69], [5, -11]], kind === 'katana' ? '#94bec8' : METAL);
      line(ctx, [[-3, -13], [-3, -66], [0, -81]], '#e4edf1', 1.6);
      piece(ctx, [[-12, -9], [-5, -14], [8, -14], [13, -9], [6, -5], [-9, -5]], accent);
      line(ctx, [[0, -6], [0, 10]], '#41353a', 5);
      dot(ctx, 0, 10, 3, accent);
      break;
    }
    case 'pistol':
    case 'twins':
    case 'carbine':
    case 'cannon': {
      const cannon = kind === 'cannon';
      const barrel = cannon ? 78 : kind === 'carbine' ? 55 : 30;
      const height = cannon ? 11 : kind === 'carbine' ? 7 : 5;
      piece(ctx, [[-12, 3], [-5, -height], [barrel - 8, -height], [barrel, -height + 2], [barrel, height - 3], [11, height], [3, 15], [-3, 15], [-5, height]], cannon ? '#69564b' : METAL);
      if (cannon) {
        piece(ctx, [[11, -height - 3], [barrel - 4, -height - 2], [barrel + 4, -height + 2], [barrel + 4, height - 2], [barrel - 4, height + 2], [11, height + 1]], '#66594f');
        piece(ctx, [[barrel - 2, -height + 1], [barrel + 5, -height + 3], [barrel + 5, height - 4], [barrel - 2, height - 1]], '#302b34');
        line(ctx, [[13, -3], [barrel - 14, -3]], '#a99a87', 1.4);
        line(ctx, [[13, 4], [barrel - 14, 4]], '#453a34', 2);
      }
      line(ctx, [[2, -height + 2], [barrel - 5, -height + 2]], '#dad3c4', 1.4);
      line(ctx, [[barrel - 6, -height], [barrel - 6, height - 3]], accent, 3);
      if (cannon || kind === 'carbine') line(ctx, [[12, height - 2], [17, height - 2], [17, height + 8]], '#594238', 3);
      if (cannon) for (const x of [22, 36, 50]) line(ctx, [[x, -height], [x, height - 2]], accent, 2);
      break;
    }
    case 'wand':
      line(ctx, [[-4, 9], [10, -12], [25, -41], [32, -45]], '#785244', 5);
      line(ctx, [[24, -39], [24, -49]], METAL, 2);
      dot(ctx, 30, -46, 4, accent);
      break;
    case 'staff':
    case 'cross':
    case 'totem':
    case 'spear':
    case 'axe':
    case 'scythe':
    case 'broom':
      ctx.rotate(kind === 'broom' ? -0.78 : 0.14);
      line(ctx, [[0, -69], [0, 56]], '#3c3033', kind === 'totem' ? 12 : 6);
      line(ctx, [[1, -69], [1, 55]], '#9d795d', kind === 'totem' ? 5 : 2);
      if (kind === 'cross') {
        piece(ctx, [[-6, -80], [6, -80], [6, -64], [21, -64], [21, -54], [6, -54], [6, -36], [-6, -36], [-6, -54], [-21, -54], [-21, -64], [-6, -64]], METAL);
        dot(ctx, 0, -58, 5, accent);
      } else if (kind === 'scythe') {
        piece(ctx, [[-7, -63], [1, -82], [19, -90], [41, -84], [53, -71], [34, -76], [18, -74], [5, -57]], '#77718c');
        line(ctx, [[2, -83], [19, -87], [40, -83]], accent, 2);
      } else if (kind === 'axe') {
        piece(ctx, [[0, -72], [12, -78], [27, -79], [32, -66], [29, -48], [10, -50], [0, -58]], METAL);
        line(ctx, [[27, -75], [29, -66], [27, -50]], accent, 2);
      } else if (kind === 'broom') {
        piece(ctx, [[-5, 25], [5, 25], [22, 64], [-20, 65]], '#aa7847');
        for (const x of [-16, -8, 0, 8, 16]) line(ctx, [[0, 34], [x, 62]], '#6a4938');
        line(ctx, [[-8, 34], [9, 34]], accent, 3);
      } else if (kind === 'totem') {
        piece(ctx, [[-6, -78], [7, -79], [8, -48], [-8, -48]], '#886548');
        for (const y of [-72, -62, -53]) line(ctx, [[-5, y], [4, y + 4]], accent, 2);
      } else {
        piece(ctx, [[0, -92], [11, -72], [4, -59], [-4, -59], [-10, -72]], kind === 'staff' ? accent : METAL);
        line(ctx, [[0, -90], [1, -61]], '#f3e6c7', 1.4);
      }
      line(ctx, [[-3, -41], [3, -41]], accent, 3);
      break;
    case 'fists':
      break;
  }
  ctx.restore();
}

function arm(ctx: Painter, shoulder: Point, hand: Point, design: PreviewDesign, near: boolean): void {
  const elbow = joint(shoulder, hand, 19, -1);
  const cloth = near ? design.cloth : shade(design.cloth, -0.48);
  const glove = design.detail === 'gauntlets' ? '#a23936' : design.detail === 'wrappings' ? '#b29b82' : DARK;
  const forearm = design.detail === 'corruption' ? '#694982' : design.detail === 'seal' ? '#7a3d3d' : glove;
  segment(ctx, shoulder, elbow, 8.5 * design.build, 5, cloth);
  segment(ctx, elbow, hand, 5, 4, forearm);
  const [x, y] = hand;
  piece(ctx, [[x - 5, y - 4], [x + 4, y - 5], [x + 6, y + 1], [x + 3, y + 6], [x - 4, y + 5]], glove);
  if (design.detail === 'seal' || design.detail === 'wrappings') {
    line(ctx, [[elbow[0] - 4, elbow[1]], [elbow[0] + 4, elbow[1] + 2]], design.trim, 2);
  }
}

function face(ctx: Painter, design: PreviewDesign, blink: boolean, wind: number): void {
  const hair = design.hair;
  if (design.hairStyle === 'long' || design.hairStyle === 'tail') {
    piece(ctx, [[-12, -11], [-20, -8], [-22 + wind, 13], [-31 + wind * 1.6, 24], [-15 + wind, 22], [-6, 8]], hair);
    line(ctx, [[-17, -2], [-19 + wind, 14], [-24 + wind, 20]], shade(hair, 0.32));
  }
  piece(ctx, [[-8, 7], [-1, 15], [7, 13], [12, 7], [15, 4], [11, 1], [10, -6], [1, -13], [-9, -8]], '#d3a489');
  piece(ctx, [[-12, 6], [-15, -7], [-7, -14], [-2, -16], [0, -20], [9, -16], [12, -8], [6, -4], [6, 1], [1, -5], [-4, -1], [-6, 8]], hair);
  if (design.hairStyle === 'spikes') piece(ctx, [[-12, -8], [-20, -15], [-10, -14], [-15, -23], [-4, -19], [0, -26], [5, -18], [11, -18], [9, -12]], hair);
  if (design.hairStyle === 'bob') piece(ctx, [[-14, -9], [-5, -8], [-4, -2], [-7, 10], [-16, 9]], hair);
  line(ctx, [[-9, -12], [-2, -15], [5, -13], [8, -8]], shade(hair, 0.42), 1.4);
  line(ctx, [[-11, -8], [-6, -12], [1, -11], [4, -7]], shade(hair, 0.20), 0.9);
  line(ctx, [[-10, -4], [-7, -8], [-3, -7]], shade(hair, 0.26), 0.9);
  line(ctx, [[1, 5], [5, 9], [9, 8]], '#b77864', 1);
  line(ctx, [[8, 1], [11, blink ? 1 : 0]], INK, blink ? 0.8 : 1.4);
  if (!blink) dot(ctx, 10, 0.4, 0.7, '#ffdeb7');
  line(ctx, [[10, 8], [7, 9]], '#795749');
  if (design.detail === 'hat') {
    piece(ctx, [[-22, -9], [17, -8], [21, -12], [11, -15], [6, -27], [-11, -27], [-15, -15], [-24, -13]], '#364044');
    line(ctx, [[-14, -17], [10, -17]], design.trim, 2);
  }
  if (design.detail === 'goggles' || design.detail === 'drone') {
    line(ctx, [[-11, -11], [10, -8]], '#554232', 3);
    dot(ctx, 2, -9, 3.8, design.trim);
    dot(ctx, 9, -8, 3.5, METAL);
  }
}

function familiar(ctx: Painter, design: PreviewDesign, time: number): void {
  const { detail, trim } = design;
  if (!['drone', 'lantern', 'owl', 'spirit', 'phantom', 'doll'].includes(detail)) return;
  ctx.save();
  ctx.translate(-33 + Math.sin(time * 2) * 3, -143 + Math.cos(time * 3) * 5);
  if (detail === 'phantom' || detail === 'spirit') {
    ctx.globalAlpha = detail === 'phantom' ? 0.48 : 0.74;
    piece(ctx, [[-13, 12], [-10, 2], [-12, -8], [-6, -17], [6, -19], [12, -13], [11, -4], [6, 0], [4, 11], [-3, 15]], trim);
    line(ctx, [[-7, -6], [1, -4], [7, -7]], '#f0fff8', 1.5);
  } else if (detail === 'drone' || detail === 'lantern') {
    piece(ctx, [[-12, -7], [-5, -13], [7, -13], [12, -7], [10, 8], [-9, 8]], '#786a59');
    piece(ctx, [[-5, -7], [6, -7], [6, 6], [-5, 6]], trim);
    dot(ctx, 1, -1, 3, '#fff1c7');
    line(ctx, [[-14, 1], [-20, -1], [-23, -4]], trim, 2);
    line(ctx, [[14, 1], [20, -1], [23, -4]], trim, 2);
  } else {
    piece(ctx, [[-11, -3], [-7, -11], [3, -11], [9, -5], [8, 10], [-8, 10]], detail === 'owl' ? '#a58a68' : '#9e6575');
    dot(ctx, -3, -3, 2.5, trim);
    dot(ctx, 4, -3, 2.1, trim);
  }
  ctx.restore();
}

export function drawCareerRig(ctx: Painter, design: PreviewDesign, motion: PreviewMotion, elapsed: number): void {
  const time = elapsed / 1000;
  const idle = motion === 'idle';
  const running = motion === 'run';
  const cycle = (time * (running ? 2.35 : 1.32)) % 1;
  const counter = Math.sin(cycle * TAU);
  const breath = Math.sin(time * 2.6);
  const bob = idle ? breath * 1.65 : -Math.abs(Math.sin(cycle * TAU)) * (running ? 8 : 3);
  const stride = running ? 38 : 24;
  const lift = running ? 32 : 15;
  const stance = running ? 0.41 : 0.61;
  const farStep = idle ? [-13, 0] as const : step(cycle + 0.5, stride, lift, stance);
  const nearStep = idle ? [14, 0] as const : step(cycle, stride, lift, stance);
  const hipY = -81 + bob;
  const swing = idle ? breath * 1.4 : counter * (running ? 15 : 8);
  const lean = running ? 10 : idle ? breath : 3;
  const wind = idle ? breath * 1.8 : -6 - Math.abs(counter) * 5;
  const w = 20 * design.build;
  const collarY = -142 + bob;
  const farHand: Point = [lean + (design.weapon === 'fists' ? 31 : 15) + swing, collarY + 34];
  const nearHand: Point = [lean + (design.weapon === 'fists' ? 31 : 23) - swing, collarY + (design.weapon === 'fists' ? 27 : 44)];
  ctx.save();
  ctx.translate(122, 225);
  ctx.lineJoin = 'round';
  familiar(ctx, design, time);
  if (design.outfit !== 'wrap') {
    const skirt = design.outfit === 'robe' ? 64 : design.outfit === 'coat' ? 54 : 28;
    piece(ctx, [[-w + lean, collarY], [-8, hipY - 1], [wind - 3, hipY + skirt - 10], [wind - 26, hipY + skirt], [wind - 35, hipY + skirt - 8], [-29, hipY + 5]], shade(design.cloth, -0.18));
    line(ctx, [[-w, collarY + 8], [-21, hipY], [wind - 27, hipY + skirt - 8]], shade(design.trim, -0.2), 1.4);
  }
  leg(ctx, [-7, hipY], farStep, design, false);
  arm(ctx, [lean + w * 0.45, collarY + 15], farHand, design, false);
  if (design.weapon === 'twins') weapon(ctx, farHand, design, -0.34);
  leg(ctx, [9, hipY + 1], nearStep, design, true);
  piece(ctx, [[lean - w, collarY + 8], [lean - 10, collarY - 3], [lean + 6, collarY - 5], [lean + w, collarY + 9], [14, hipY - 2], [-14, hipY + 3]], design.cloth);
  if (design.outfit === 'plate') {
    piece(ctx, [[lean - 14, collarY + 5], [lean + 13, collarY + 2], [lean + w - 3, collarY + 16], [8, hipY - 17], [-9, hipY - 18]], shade(design.cloth, 0.37));
    line(ctx, [[lean - 5, collarY + 10], [lean + 12, collarY + 14], [9, hipY - 21]], design.trim, 2);
    for (const offset of [20, 28, 36]) {
      line(ctx, [[lean - 9, collarY + offset], [lean + 8, collarY + offset + 3], [lean + 14, collarY + offset]], shade(design.cloth, 0.46), 0.9);
    }
  } else {
    line(ctx, [[lean - 11, collarY + 2], [lean + 6, collarY + 17], [4, hipY - 10]], design.trim, 2);
    line(ctx, [[lean + 10, collarY], [lean - 3, collarY + 24], [-8, hipY - 11]], shade(design.trim, -0.35), 1.3);
  }
  line(ctx, [[-15, hipY - 5], [15, hipY - 7]], '#46312e', 6);
  piece(ctx, [[3, hipY - 10], [11, hipY - 10], [11, hipY - 3], [3, hipY - 3]], design.trim);
  if (design.detail === 'cartridges' || design.detail === 'harness' || design.detail === 'talismans' || design.detail === 'vials') {
    const color = design.detail === 'vials' ? '#9183c7' : design.trim;
    for (let i = 0; i < 4; i++) {
      const x = lean - 9 + i * 5;
      const y = collarY + 24 + i * 3;
      line(ctx, [[x, y - 4], [x + 2, y + 3]], color, 3.5);
    }
  }
  if (design.detail === 'beads') for (let i = 0; i < 6; i++) dot(ctx, lean - 9 + i * 4, collarY + 7 + Math.sin(i / 5 * Math.PI) * 6, 2, design.trim);
  if (design.detail === 'crystal' || design.detail === 'runes') {
    const y = collarY + 28;
    piece(ctx, [[lean + 1, y - 6], [lean + 7, y], [lean + 1, y + 7], [lean - 4, y]], design.trim);
    dot(ctx, lean + 1, y, 1.5, '#fff1d2');
  }
  if (design.detail === 'scarf' || design.detail === 'sash') {
    piece(ctx, [[lean - 10, collarY - 4], [lean + 10, collarY - 3], [lean + 12, collarY + 5], [lean - 6, collarY + 9], [-30 + wind, collarY + 22], [-23 + wind, collarY + 10]], design.trim);
  }
  const shoulder: Point = [lean - w * 0.66, collarY + 12];
  arm(ctx, shoulder, nearHand, design, true);
  if (design.outfit === 'plate' || design.detail === 'seal' || design.detail === 'corruption') {
    const [x, y] = shoulder;
    piece(ctx, [[x - 12, y + 4], [x - 7, y - 6], [x + 5, y - 6], [x + 12, y], [x + 8, y + 9], [x - 8, y + 10]], design.outfit === 'plate' ? METAL : shade(design.cloth, 0.3));
    line(ctx, [[x - 9, y + 4], [x, y - 1], [x + 9, y]], design.trim, 1.4);
  }
  ctx.save();
  ctx.translate(lean + 3, collarY - 12);
  ctx.rotate(running ? 0.1 : breath * 0.02);
  face(ctx, design, time % 4.7 > 4.56, wind);
  ctx.restore();
  weapon(ctx, nearHand, design, (idle ? breath * 0.036 : counter * 0.14) + (running ? 0.16 : 0));
  if (design.detail === 'shield') {
    const [x, y] = nearHand;
    piece(ctx, [[x - 16, y - 19], [x - 2, y - 24], [x + 10, y - 19], [x + 6, y + 8], [x - 3, y + 13], [x - 12, y + 6]], '#566889');
    line(ctx, [[x - 3, y - 16], [x - 3, y + 6]], design.trim, 3);
    line(ctx, [[x - 10, y - 7], [x + 4, y - 7]], design.trim, 3);
  }
  ctx.restore();
}
