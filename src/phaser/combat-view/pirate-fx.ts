import type Phaser from 'phaser';
import type { MonsterAiState } from '../../sim/monster-ai';
import type { CombatEntity } from '../../sim/core/entity';
import { pirateRange, THROW_HEIGHT } from '../../sim/pirate-combat';

type Ink = Phaser.GameObjects.Graphics;
const ICE = 0x68faff, GOLD = 0xffc551, FIRE = 0xff5826, LIGHT = 0xfff6cf;
const TAU = Math.PI * 2;

function star(g: Ink, x: number, y: number, r: number, color: number) {
  g.fillStyle(color, .26).fillCircle(x, y, r * .65);
  g.fillStyle(color).fillTriangle(x - r, y, x + r, y, x, y - 2)
    .fillTriangle(x - 2, y, x, y + r, x + 2, y)
    .fillTriangle(x - 2, y, x, y - r, x + 2, y);
  g.fillStyle(0xffffff).fillCircle(x, y, 1.7);
}

function burst(g: Ink, t: number, color: number, r: number) {
  for (let i = 0; i < 13; i++) {
    const a = i * 2.4;
    const speed = r * (.58 + (i % 4) * .14);
    const x = Math.cos(a) * speed, y = Math.sin(a) * speed * .76;
    const tail = Math.max(0, t - .24);
    g.lineStyle(2, i % 2 ? color : LIGHT, 1 - t).lineBetween(x * tail, y * tail, x * t, y * t);
  }
}

// 原点是碰撞点，枪身沿局部负 X 延伸。蓄力、飞行共用同一轮廓。
export function javelin(g: Ink, flying: boolean) {
  if (flying) {
    g.fillStyle(ICE, .22).fillTriangle(-108, 0, -9, -6, -9, 6);
    g.lineStyle(2, ICE, .7).lineBetween(-89, 0, -26, 0);
    g.lineStyle(1, LIGHT, .85).lineBetween(-70, -5, -35, -5).lineBetween(-82, 5, -52, 5);
  }
  g.fillStyle(0x24162a).fillRect(-59, -2.5, 48, 5);
  g.fillStyle(0xbb622d).fillRect(-58, -1.5, 46, 3);
  g.fillStyle(0xffdc92).fillRect(-58, -1, 46, 1);
  g.fillStyle(0x15304b).fillTriangle(-19, -6, 3, 0, -19, 6);
  g.fillStyle(0xe5ffff).fillTriangle(-17, -4, 1, 0, -17, 1);
  g.fillStyle(0x2bd7ff).fillTriangle(-17, 4, 1, 0, -17, 0);
  g.fillStyle(GOLD).fillRect(-20, -3, 3, 6).fillRect(-58, -2, 3, 4);
  g.fillStyle(0xff3b44).fillTriangle(-22, 0, -37, 7, -31, 1);
  g.fillStyle(0x9c1037).fillTriangle(-22, 0, -33, 4, -33, 0);
}

function chain(g: Ink, x: number, y: number, length: number, endY: number) {
  const n = Math.ceil(length / 10);
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const u = x + length * t, v = y + (endY - y) * t + 7 * Math.sin(t * Math.PI);
    g.lineStyle(4, 0x241929).strokeEllipse(u, v, 12, i % 2 ? 3 : 7);
    g.lineStyle(2, i % 2 ? GOLD : LIGHT).strokeEllipse(u, v, 12, i % 2 ? 3 : 7);
  }
}

function explosion(g: Ink, t: number) {
  g.setAlpha(1 - t * t);
  g.lineStyle(4, GOLD, 1 - t).strokeEllipse(0, 0, 164 * Math.sqrt(t), 88 * Math.sqrt(t));
  for (let i = 0; i < 9; i++) {
    const x = Math.cos(i * 2.4) * 56 * t;
    const y = -12 - (i % 4) * 18 * t;
    const r = (14 + i % 3 * 6) * (1 - .55 * t);
    g.fillStyle(t > .55 ? 0x673239 : 0xcd3321, .86).fillCircle(x, y, r);
    g.fillStyle(FIRE).fillCircle(x, y, r * .78);
    g.fillStyle(GOLD).fillCircle(x, y + 2, r * .54);
  }
  burst(g, t, GOLD, 109);
  star(g, 0, -16, 32 * (1 - t), LIGHT);
}

/** 前景与地面预警分层。以规则倒计时驱动，暂停时保持当前姿态。 */
export function pirateAttack(g: Ink, ground: Ink, e: CombatEntity, ai: MonsterAiState, age: number) {
  const p = ai.pirate!;
  const move = p.move;
  const wind = ai.windupTicks > 0;
  const t = wind ? 1 - ai.windupTicks / ai.windupMaxTicks : 1;
  const duration = move === 'sweep' || move === 'slam' ? 44 : 12;
  const end = 1 - ai.recoveryTicks / duration;
  g.clear().setAngle(0).setScale(e.facing, 1).setAlpha(1);
  if (e.state === 'dead') {
    if (move === 'blast' && p.sequence && age < 24) explosion(g, age / 24);
    return;
  }
  if (!(wind || p.dash || ai.recoveryTicks)) return;
  if (move === 'shot') {
    if (!wind) return;
    // 随蓄力抬臂，最后六帧将枪尖转向目标。
    const lift = Math.sin(Math.PI * t);
    const x = -14 - 14 * lift, y = -THROW_HEIGHT - 10 * lift;
    g.lineStyle(8, 0x372032).lineBetween(-7, -36, x, y);
    g.lineStyle(5, 0xd3a06b).lineBetween(-7, -36, x, y);
    g.fillStyle(0x63352a).fillCircle(x, y, 5);
    const angle = -.14 - lift * 1.08;
    g.save().translateCanvas(x, y).rotateCanvas(angle).translateCanvas(27, 0);
    javelin(g, false);
    if (t > .62) star(g, -3, 0, 9 * Math.sin((t - .62) * 8), ICE);
    g.restore();
    return;
  }
  if (!move || move === 'shoulder') {
    if (end < 0) return;
    const shield = e.frontalGuard, color = shield ? ICE : GOLD;
    const reach = move ? pirateRange(move)[0] : ai.attackRange;
    const x = wind ? 16 : 20 + (reach - 20) * (1 - end);
    const y = move ? -56 : -34;
    if (wind) {
      g.lineStyle(2, color, t).strokeCircle(x, y, 16 - 10 * t);
      star(g, x, y, 8 * t, color);
    } else {
      g.setAlpha(1 - end);
      g.fillStyle(color, .5).fillTriangle(0, y - 10, x, y, 0, y + 10);
      if (shield) g.lineStyle(5, LIGHT).beginPath().arc(x - 23, y, 24, -.98, .98).strokePath();
      else star(g, x, y, 16, color);
      burst(g.save().translateCanvas(x, y), end, color, 30);
      g.restore();
    }
    return;
  }
  const [range, depth] = pirateRange(move);
  if (move === 'blast' || move === 'slam') {
    if (wind) {
      ground.fillStyle(FIRE, .12).fillEllipse(0, 0, range * 2, depth * 2);
      ground.lineStyle(2, GOLD, .9).strokeEllipse(0, 0, range * 2, depth * 2);
      ground.lineStyle(3, FIRE, .9).strokeEllipse(0, 0, range * 2 * t, depth * 2 * t);
      if (move === 'blast') star(g, -14, -51, 9 + 5 * Math.sin(t * 42), GOLD);
      else for (const x of [-27, 27]) {
        for (let i = 0; i < 6; i++) {
          const u = (t * 2 + i / 6) % 1;
          g.fillStyle(LIGHT, .56 * (1 - u)).fillCircle(x * (1 + u), -54 - 40 * u, 3 + u * 7);
        }
      }
    } else if (move === 'slam' && end < .6) {
      const u = end / .6;
      g.setAlpha(1 - u).lineStyle(5, GOLD).strokeEllipse(0, 0, 2 * range * (.68 + u * .32), depth * 2);
      for (let i = -6; i <= 6; i++) {
        const x = i * 24, h = (70 - 6 * Math.abs(i)) * (1 - u);
        g.fillStyle(FIRE).fillTriangle(x - 9, 0, x + i * 4, -h, x + 9, 0);
        g.fillStyle(LIGHT).fillTriangle(x - 4, 0, x + i * 2, -h * .75, x + 4, 0);
      }
      burst(g, u, GOLD, 120);
    }
    return;
  }
  if (move === 'song') {
    const radius = wind ? 24 + 28 * t : 52 + (range - 52) * end;
    g.setAlpha(wind ? 1 : 1 - end);
    ground.lineStyle(2, ICE, .68).strokeEllipse(0, 0, radius * 2, radius * .42);
    for (let i = 0; i < 11; i++) {
      const a = i * TAU / 11 + t * 4 + (wind ? 0 : end);
      const x = radius * Math.cos(a), y = -44 - 32 * Math.sin(a) - 22 * t;
      g.fillStyle(ICE, .24).fillCircle(x, y, 6);
      g.lineStyle(1, ICE).strokeCircle(x, y, 6);
      g.fillStyle(LIGHT).fillCircle(x - 2, y - 2, 1.6);
    }
    return;
  }
  if (move === 'rush' || move === 'tide') {
    const tint = move === 'rush' ? GOLD : ICE;
    if (wind) {
      const length = move === 'rush' ? 520 : 1600;
      ground.fillStyle(tint, .14).fillRect(e.facing < 0 ? -length : 0, -depth, length, depth * 2);
      for (let i = 0; i < 6; i++) {
        const x = 36 + 48 * (i + (t * 3 % 1));
        g.lineStyle(3, tint, .85 - i * .11).lineBetween(x, -9, x + 12, 0).lineBetween(x + 12, 0, x, 9);
      }
    } else if (p.dash) {
      const h = move === 'tide' ? 64 : 40;
      for (let i = 0; i < 7; i++) {
        const y = -i * h / 3;
        const len = 60 + ((i * 47 + p.dash) % 85);
        g.fillStyle(tint, .54).fillTriangle(0, y, -len, y + 6, 0, y + 9);
      }
      g.lineStyle(6, tint).beginPath().arc(0, -h, h, -1.23, 1.23).strokePath();
      g.lineStyle(2, LIGHT).beginPath().arc(0, -h, h + 3, -1.23, 1.23).strokePath();
    } else if (ai.recoveryTicks > 32) {
      for (let i = 0; i < 3; i++) {
        const a = ai.recoveryTicks * .17 + i * TAU / 3;
        star(g, Math.cos(a) * 26, (move === 'rush' ? -110 : -150) + Math.sin(a) * 6, 7, GOLD);
      }
    }
    return;
  }
  const sweep = move === 'sweep';
  if (wind) {
    ground.fillStyle(sweep ? FIRE : ICE, .15).fillRect(e.facing < 0 ? -range : 0, -depth, range, depth * 2);
  }
  const u = wind ? t ** 3 : (1 - Math.min(1, end * (sweep ? 2 : 1))) ** 2;
  if (!u) return;
  const x = 22 + (range - 22) * u;
  const y = sweep ? -14 - 35 * (1 - u) : -40;
  chain(g, 14, sweep ? -50 : -46, x - 14, y);
  g.lineStyle(5, 0x273047).beginPath().arc(x, y, 10, -.4, 4.4).strokePath();
  g.lineStyle(3, LIGHT).beginPath().arc(x, y, 10, -.4, 4.4).strokePath();
  g.fillStyle(GOLD).fillTriangle(x + 6, y, x + 12, y, x + 8, y - 11);
  if (sweep) {
    g.lineStyle(4, GOLD).lineBetween(x, y - 20, x, y + 12).lineBetween(x - 9, y - 11, x + 9, y - 11);
    if (!wind) g.fillStyle(GOLD, u * .65).fillTriangle(x, y, range, -40, range, 4);
  }
}
