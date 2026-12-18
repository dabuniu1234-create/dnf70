import type Phaser from 'phaser';
import { bolts, targets } from '../../sim/rift-combat';
import type { CombatEntity } from '../../sim/core/entity';
import type { MonsterAiState } from '../../sim/monster-ai';

type Ink = Phaser.GameObjects.Graphics;
export function riftAttack(g: Ink, floor: Ink, e: CombatEntity, ai: MonsterAiState) {
  g.clear();
  if (e.state === 'dead') return;
  const v = ai.rift!, m = v.move, dir = e.facing;
  const t = 1-ai.windupTicks/ai.windupMaxTicks;
  if (v.label === '✦ 真身' || v.label === '击破') {
    g.lineStyle(2,0xffd676,.85).strokeEllipse(0,-44,67,100);
    g.fillStyle(0xfff096).fillTriangle(-7,-101,7,-101,0,-93);
  }
  if (v.dash || (m === 'cut' && ai.recoveryTicks>9)) {
    const alpha = v.dash ? .9 : (ai.recoveryTicks-9)/13;
    for (let i=0;i<3;i++) {
      const a = dir===1 ? 0 : Math.PI;
      g.lineStyle(5-i,i===1 ? 0xfffbe5 : v.city ? 0x80eaff : 0xff9e32,alpha)
        .beginPath().arc(0,-45,44+7*i,a-1.05,a+1.05).strokePath();
    }
  }
  if (!ai.isWindingUp) return;
  if (m==='cut' || m==='rush') {
    const range = m==='cut' ? 70 : ai.role==='boss' ? 540 : 250;
    floor.fillStyle(0xff4c3e,.18).fillRoundedRect(dir<0 ? -range : 0,-26,range,52,18);
    g.fillStyle(0xffce75,.85).fillTriangle(dir*24,-40,dir*(30+20*t),-45,dir*24,-51);
  } else if (m==='dance') {
    for (let i=0;i<8;i++) {
      const x = Math.sin(i*3)*50, y = -((v.time*2+17*i)%120);
      g.fillStyle(0x8cff9f,.85).fillRect(x-5,y,11,3).fillRect(x-1,y-4,3,11);
    }
  } else {
    const [height,,, ,color] = bolts[m];
    if (height>180 || m==='ember') for (const offset of targets(m)) {
      const x = v.x-e.pos.x+offset, y = v.y-e.pos.y;
      floor.fillStyle(color,.18).fillEllipse(x,y,58,30);
      floor.lineStyle(2,color).strokeEllipse(x,y,58*t,30*t);
      if (height>180) g.fillStyle(color,.88).fillTriangle(x-7,y-146,x+7,y-146,x,y-119);
    }
    const h = Math.min(88,height);
    g.fillStyle(color,.35).fillCircle(dir*12,-h,8+14*t);
    g.lineStyle(2,color).strokeCircle(dir*12,-h,9+8*t);
    g.fillStyle(0xfffbed).fillCircle(dir*12,-h,3+6*t);
  }
}
