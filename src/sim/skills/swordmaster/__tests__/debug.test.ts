import { it } from 'vitest';
import { PRESET_BLOCK, collect, drive, makeRig, presetStats, slotsWith, spawnDummy, type HitEvent } from './harness';
import { entityStatsFromBlock } from '../../../stats/panel';

it('debug jianwu preset', () => {
  for (const [label, stats] of [
    ['flat', undefined],
    ['preset', presetStats()],
    ['preset-ind0', entityStatsFromBlock({ ...PRESET_BLOCK, base: { ...PRESET_BLOCK.base, independent: 0 } })],
  ] as const) {
    const rig = makeRig(stats ? { stats, slots: slotsWith('sm_jianwu') } : { slots: slotsWith('sm_jianwu') });
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 44);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    rig.world.tryCast(rig.hero.id, 6);
    drive(rig.world, rig.hero, 200);
    console.log(label, 'hits', hits.length, 'hero', rig.hero.pos.x, rig.hero.state, 'dummy', dummy.pos.x, dummy.pos.y, dummy.pos.z, dummy.state, 'cast', rig.world.casts.size, 'ticks', rig.world.tick);
  }
});
