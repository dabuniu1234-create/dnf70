import { bolts, type Bolt } from '../../sim/rift-combat';
import type Phaser from 'phaser';
import type { MonsterAiState } from '../../sim/monster-ai';
import type { CombatEntity } from '../../sim/core/entity';
import { ROOM } from '../../sim/core/body';
import { edgePoolWidth, isVillageShot, villageMoves, villageShots, type VillageShot } from '../../sim/village-combat';

type Ink = Phaser.GameObjects.Graphics;
const gold = 0xffc957, green = 0xadff53, purple = 0xdf75ff, white = 0xfff4da;
export type EnemyShot = VillageShot | Bolt;
export function isEnemyShot(name: string): name is EnemyShot {
  return isVillageShot(name) || Object.prototype.hasOwnProperty.call(bolts, name);
}
const colors: Record<EnemyShot, number> = {
  frost: bolts.frost[4], ember: bolts.ember[4], thorn: bolts.thorn[4], storm: bolts.storm[4], shard: bolts.shard[4],
  pool: green, copy: 0xff732d, glass: 0x7eeaff, crystal: purple, wave: gold, chain: 0xff9739,
};

/** 局部正 X 指向飞行方向，弹心与三轴碰撞中心重合。 */
export function drawVillageShot(g: Ink, kind: EnemyShot, tick: number) {
  const c = colors[kind];
  g.clear();
  for (let i=0; i<4; i++) {
    const y = (i-1.5)*4;
    const length = 38 + (tick*3+i*17)%28;
    g.fillStyle(c, .38).fillTriangle(-length,y*1.8,0,y-4,0,y+4);
  }
  g.fillStyle(c,.2).fillCircle(0,0,19);
  if (kind === 'storm') {
    g.lineStyle(6,c).beginPath().moveTo(-74,0).lineTo(-33,9).lineTo(-44,-8).lineTo(12,0).strokePath();
    g.lineStyle(2,white).beginPath().moveTo(-74,0).lineTo(-33,9).lineTo(-44,-8).lineTo(12,0).strokePath();
  } else if (kind === 'thorn') {
    g.fillStyle(0x263515).fillTriangle(25,0,-16,-10,-16,10);
    g.fillStyle(c).fillTriangle(23,0,-13,-8,-10,6);
    g.fillStyle(white).fillTriangle(23,0,-10,-4,-6,0);
  } else if (kind === 'glass' || kind === 'crystal' || kind === 'frost' || kind === 'shard') {
    const r = kind === 'glass' ? 19 : 27;
    g.fillStyle(0x251643).fillTriangle(r+2,0,-12,-12,-12,12);
    g.fillStyle(c).fillTriangle(r,0,-10,-10,-10,10);
    g.fillStyle(white).fillTriangle(r,0,-10,-8,-4,0);
    g.fillStyle(0x7549cb).fillTriangle(-4,0,-10,10,r,0);
    for (const y of [-1,1]) g.fillStyle(c).fillTriangle(-10,y*11,-27,y*18,-22,y*8);
  } else if (kind === 'wave') {
    for (const r of [29,35,42]) {
      g.lineStyle(r === 35 ? 5 : 2, r === 35 ? white : c)
        .beginPath().arc(-29,0,r,-1.18,1.18).strokePath();
    }
  } else if (kind === 'chain') {
    for (let i=1;i<=5;i++) {
      g.lineStyle(4,0x302432).strokeEllipse(-i*11,0,15,9);
      g.lineStyle(2,gold).strokeEllipse(-i*11,0,15,i%2 ? 4 : 9);
    }
    g.fillStyle(0x40232b).fillCircle(0,0,15);
    g.lineStyle(3,c).strokeCircle(0,0,14);
    g.fillStyle(white).fillTriangle(-5,-6,9,0,-5,6);
  } else {
    g.fillStyle(kind==='pool' ? 0x216614 : 0x9d2016).fillCircle(0,0,13);
    g.lineStyle(2,c).strokeCircle(0,0,13);
    g.fillStyle(c).fillCircle(1,0,9);
    g.fillStyle(white).fillCircle(4,-3,4);
    for (let i=0;i<6;i++) {
      const phase = (tick+i*7)%32;
      g.fillStyle(i%2 ? white : c,1-phase/32).fillCircle(-phase*1.6,Math.sin(i*7+tick*.2)*14,3);
    }
  }
}

export function villageImpact(g: Ink, kind: EnemyShot) {
  g.clear().setRotation(0);
  burst(g,0,0,.58,colors[kind]);
  g.lineStyle(3,colors[kind]).strokeCircle(0,0,12);
  g.fillStyle(white,.88).fillCircle(0,0,7);
}

function ring(g: Ink, x: number, y: number, w: number, h: number, c: number, t: number) {
  g.fillStyle(c, .16).fillEllipse(x,y,2*w,2*h);
  g.lineStyle(1,c,.82).strokeEllipse(x,y,2*w,2*h);
  g.lineStyle(3,c,.88).strokeEllipse(x,y,2*w*t,2*h*t);
}
function shard(g: Ink, x: number, y: number, h: number, c: number) {
  g.fillStyle(c,.92).fillTriangle(x-10,y,x-2,y-h,x+11,y);
  g.fillStyle(white,.86).fillTriangle(x-8,y,x-2,y-h,x,y-9);
}
function burst(g: Ink, x: number, y: number, t: number, c: number) {
  for (let i=0; i<12; i++) {
    const a = i * 2.4;
    const r = 20 + i * 4;
    g.lineStyle(2,i%2 ? c : white,1-t).lineBetween(x+Math.cos(a)*r*t*.4,y+Math.sin(a)*r*t*.4,
      x+Math.cos(a)*r*t,y+Math.sin(a)*r*t);
  }
}

export function villageAttack(g: Ink, floor: Ink, e: CombatEntity, ai: MonsterAiState) {
  g.clear();
  if (e.state === 'dead') return;
  const v = ai.village!;
  const { move, time, wind, impact } = v;
  const [reach, depth, ticks, recovery] = villageMoves[move];
  const d = e.facing;
  const windup = ai.windupTicks > 0;
  const t = windup ? 1-ai.windupTicks/ticks : 1;
  const u = 1-impact/recovery;

  const mirror = e.mirrorGuard === 'near' ? 0x50ffc7 : purple;
  if (e.mirrorGuard) {
    floor.lineStyle(2,mirror,.8).strokeEllipse(0,0,210,56);
    for (let i=0; i<4; i++) {
      const a = i*Math.PI/2 + time/43;
      shard(g, Math.cos(a)*45, -54+Math.sin(a)*26, 21, mirror);
    }
  }
  if (v.clone) floor.lineStyle(2,gold).strokeEllipse(0,0,40,10);
  if (e.name === '蚀风灾兽') {
    for (let i=0; i<28; i++) {
      const px = ((i*211 + time*5*wind)%ROOM.width+ROOM.width)%ROOM.width-e.pos.x;
      const py = (i*67)%170-60-e.pos.y;
      g.lineStyle(2,0xc7fcff,.55).lineBetween(px,py,px-38*wind,py+3);
      g.fillStyle(white,.88).fillTriangle(px,py-4,px+10*wind,py,px,py+4);
    }
    floor.lineStyle(3,white,.8).strokeEllipse(wind*100,0,102,36);
    if (v.second && v.pools) for (const left of [0,ROOM.width-edgePoolWidth]) {
      const ox = left - e.pos.x;
      floor.fillStyle(0x53da47,.35).fillRect(ox,-e.pos.y,edgePoolWidth,ROOM.depth);
      for(let i=0;i<18;i++) {
        const phase = (i*23+time)%80/80;
        floor.lineStyle(2,green,1-phase).strokeCircle(ox+12+i*12, (i*41)%137-e.pos.y-16*phase,3+phase*6);
      }
    }
  }
  if (v.zoneTicks) {
    const zx = v.zoneX-e.pos.x, zy = v.zoneY-e.pos.y;
    ring(floor,zx,zy,68,27,green,(time%42)/42);
    for(let i=0;i<9;i++) {
      const f = (time+13*i)%50/50;
      g.fillStyle(green,.72*(1-f)).fillCircle(zx+Math.cos(i*7)*53,zy-32*f,4);
    }
  }
  if (!windup && !impact && !v.dash) return;
  if (isVillageShot(move)) {
    // 蓄力只显示在施法者身上，出手后由 CombatEffects 跟随实体。
    const second = move === 'wave' ? 26 : move === 'chain' ? 45 : 0;
    const remaining = windup ? ai.windupTicks : second ? impact - second : 0;
    const c = colors[move];
    const height = villageShots[move][0];
    if (remaining > 0) {
      const progress = windup ? t : 1 - remaining / (recovery - second);
      const r = 4 + progress * 11;
      g.fillStyle(c,.28).fillCircle(0,-height,r*1.55);
      g.fillStyle(c,.94).fillCircle(0,-height,r);
      g.fillStyle(white).fillCircle(0,-height,r*.52);
      for(let i=0; i<6; i++) {
        const a = time*.11+i*Math.PI/3;
        const distance = 40-progress*22;
        g.fillStyle(c,.9).fillCircle(Math.cos(a)*distance,-height+Math.sin(a)*distance,3);
      }
    } else {
      const elapsed = second && impact <= second ? second-impact : recovery-impact;
      if (elapsed < 10) burst(g,0,-height,elapsed/10,c);
    }
    return;
  }
  if (move==='bash' || move==='claws') {
    if (windup) ring(floor,d*reach/2,0,reach/2,depth,gold,t);
    else {
      for(let i=0;i<(move==='bash'?1:3);i++) {
        const yy = -40+i*10;
        g.lineStyle(4,i===0 ? white : purple,1-u).lineBetween(d*6,yy-8,d*reach,yy+8);
      }
      burst(g,d*reach,-32,u,gold);
    }
    return;
  }
  const c = move==='charge' ? purple : move==='leap' ? 0xff735b : green;
  if (windup) {
    const len = move==='charge' ? 580 : reach+20;
    floor.fillStyle(c,.18).fillRect(d<0 ? -len : 0,-depth,len,2*depth);
    for(let i=0;i<4;i++) {
      const px = d*len*(i+t)/4;
      floor.lineStyle(3,c).lineBetween(px-10*d,-8,px,0).lineBetween(px,0,px-10*d,8);
    }
  } else if (v.dash) {
    for(let i=0;i<7;i++) {
      const py=-10-i*(move==='charge'?14:6);
      g.fillStyle(c,.68).fillTriangle(0,py,-d*(65+(time*5+i*19)%55),py+7,0,py+9);
    }
  }
}
