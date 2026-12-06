import { it } from 'vitest';
import { DT, GHOST_TRAIN_RUN } from './testing/fixtures';
import { autopilotFrame } from './testing/autopilot';

it('debug headless', () => {
  const run = GHOST_TRAIN_RUN();
  let room = -1;
  run.events.on('room:enter', (e) => {
    room = e.index;
    console.log(`ENTER room ${e.index} tick ${run.tick} heroHp=${Math.round(run.hero.hp)}`);
  });
  run.events.on('room:clear', (e) => console.log(`CLEAR room ${e.index} tick ${run.tick} heroHp=${Math.round(run.hero.hp)}`));
  run.simEvents.on('combat:hit', (hit) => {
    if (hit.targetId === run.hero.id && room >= 2) {
      const a = run.recordOf(hit.attackerId);
      console.log(`  HIT hero -${hit.damage} by ${a?.def.id ?? hit.attackerId} skill=${hit.skillId ?? 'zone'} tick=${run.tick} state=${hit.targetState} pos=${Math.round(run.hero.pos.x)},${Math.round(run.hero.pos.y)}`);
    }
  });
  run.simEvents.on('buff:tick', (t) => {
    if (t.id === run.hero.id) console.log(`  DOT -${t.damage} ${t.buffId} tick=${run.tick}`);
  });
  run.events.on('hero:suffocate', (d) => console.log(`  SUFFOCATE -${d.damage} tick=${run.tick}`));
  run.events.on('zone:spawn', (z) => console.log(`  ZONE ${z.kind} @${Math.round(z.x)},${Math.round(z.y)} r=${z.radius} tele=${z.telegraphTicks} tick=${run.tick}`));
  run.events.on('boss:special', (s) => console.log(`  BOSS ${s.specialId} ${s.state} tick=${run.tick}`));
  run.events.on('boss:phase', (s) => console.log(`  BOSS PHASE ${s.phase} tick=${run.tick}`));
  run.start();
  let ticks = 0;
  while (run.phase !== 'cleared' && run.phase !== 'failed' && run.phase !== 'aborted' && run.phase !== 'dead' && ticks < 60 * 60 * 20) {
    run.step(DT, autopilotFrame(run));
    ticks++;
    if (ticks % 600 === 0 && room >= 4) console.log(`t=${(ticks / 60).toFixed(0)}s hero hp=${Math.round(run.hero.hp)} x=${Math.round(run.hero.pos.x)} boss=${run.boss ? `${Math.round((run.boss.entity.hp / run.boss.entity.maxHp) * 100)}%` : '-'} enemies=${run.monsters.filter((m) => m.entity.state !== 'dead').map((m) => `${m.def.id.replace('gt_', '')}:${Math.round((m.entity.hp / m.entity.maxHp) * 100)}%`).join(' ')}`);
  }
  console.log('END', run.phase, 'tick', run.tick, JSON.stringify(run.result));
});
