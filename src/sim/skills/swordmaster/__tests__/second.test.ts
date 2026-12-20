/**
 * 二觉：极·神剑术（破空斩 / 流星落）/ 万剑归宗。数值口径：2026-12-08 重构规格 §2。
 */

import { describe, expect, it } from 'vitest';
import { BOSS_HP_SCALE, collect, drive, driveUntil, makeRig, pct, presetPanelAtk, presetStats, slotsWith, spawnDummy, spawnToughDummy, type HitEvent } from './harness';

const STR_MULT = 1 + 1800 / 250;

describe('75 级 · 极·神剑术（破空斩 · 护石形态）', () => {
  it('1 秒内 30 段 × 102%，CD 20s，脱手 2 残像三路裂空爆裂（X 轴 +25% 覆盖至 +440px），太刀出血；蓄力末段追加爆炸 独立×6.4', () => {
    const rig = makeRig({ slots: slotsWith('sm_shenkong') });
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 60);
    const farDummy = spawnDummy(rig.world, rig.hero.pos.x + 420); // 验证护石 X 轴 +25%（覆盖至 +460px）
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    rig.world.tryCast(rig.hero.id, 6);
    expect(rig.hero.skills?.remaining('sm_shenkong')).toBe(1200); // CD 20s
    // 挥剑 26 帧即脱手回到 idle，同时前方脱手裂隙区仍在继续爆裂
    drive(rig.world, rig.hero, 28);
    expect(rig.hero.state).toBe('idle');
    expect(rig.world.areas.length).toBe(1);
    drive(rig.world, rig.hero, 80);
    const nearHits = hits.filter((h) => h.targetId === dummy.id);
    const farHits = hits.filter((h) => h.targetId === farDummy.id);
    expect(nearHits.length).toBe(30);
    expect(farHits.length).toBe(30);
    expect(nearHits.every((hit) => hit.damage === pct(104))).toBe(true);
    // 1 秒（60 tick）内完成全部 30 次斩击
    expect(nearHits[29]!.tick - nearHits[0]!.tick).toBeLessThanOrEqual(60);
    expect(dummy.buffs.has('sm_bleed')).toBe(true); // 太刀：命中附加出血

    const run = (charged: boolean): HitEvent[] => {
      const r = makeRig({ stats: presetStats(), slots: slotsWith('sm_shenkong') });
      spawnToughDummy(r.world, r.hero.pos.x + 60);
      const h = collect<HitEvent>(r.events, 'combat:hit');
      r.world.tryCast(r.hero.id, 6);
      if (charged) drive(r.world, r.hero, 35, new Set(['skill6']));
      drive(r.world, r.hero, 120);
      return h;
    };
    const plain = run(false);
    const full = run(true);
    expect(full.length).toBe(30);
    expect(plain.length).toBe(30);
    // 蓄力 30 tick × 1.5% = +45%：30 段全部 × 1.45，末段追加爆炸固伤 6.4 × 1000 × 1.2 × 8.2 同样吃蓄力
    for (let i = 0; i < 29; i++) expect(Math.abs(full[i]!.damage - plain[i]!.damage * 1.45)).toBeLessThanOrEqual(2);
    const explosion = 6.4 * 1000 * BOSS_HP_SCALE * (1200 / 1000) * STR_MULT;
    expect(Math.abs(full[29]!.damage - (plain[29]!.damage + explosion) * 1.45)).toBeLessThanOrEqual(3);
    expect(plain[29]!.damage).toBe(Math.round((104 * BOSS_HP_SCALE / 100) * presetPanelAtk()));
  });
});

describe('80 级 · 极·神剑术（瞬斩 · 护石形态）', () => {
  it('准备 -40%（8 帧），X 轴 +1/3（348px 穿刺）且 Y 轴全走廊（y=0..206）全覆盖，1 秒完成 30 斩（29×93% + 503%），CD 28s / MP 140', () => {
    const rig = makeRig({ slots: slotsWith('sm_shunzhan') });
    rig.hero.pos.x = 200;
    rig.hero.pos.y = 0; // 英雄贴最上边缘
    const startX = rig.hero.pos.x;
    const midTarget = spawnToughDummy(rig.world, startX + 120, 70);
    const farBottomTarget = spawnToughDummy(rig.world, startX + 460, 206); // 最下边缘 + 远端 X 轴
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    const cast = rig.world.tryCast(rig.hero.id, 6);
    expect('rejected' in cast).toBe(false);
    expect(rig.hero.mp).toBe(9000 - 140);
    expect(rig.hero.skills?.remaining('sm_shunzhan')).toBe(1680); // CD 28s
    drive(rig.world, rig.hero, 120);
    const midHits = hits.filter((h) => h.targetId === midTarget.id);
    const farHits = hits.filter((h) => h.targetId === farBottomTarget.id);
    expect(midHits.length).toBe(30);
    expect(farHits.length).toBe(30); // Y 轴全覆盖 + X 轴加长 1/3 全中
    expect(midHits[29]!.tick - midHits[0]!.tick).toBeLessThanOrEqual(60); // 1 秒内完成 30 斩
    expect(midHits.map((h) => h.damage)).toEqual([...Array.from({ length: 29 }, () => pct(93)), pct(503)]);
    expect(rig.hero.pos.x - startX).toBeGreaterThanOrEqual(320);
    expect(rig.hero.state).toBe('idle');
  });

  it('护石效果：命中时可强制中断后摇施放转职技能，且角色自动转换方向面向目标（余段脱手在 1 秒内爆完 30 斩）；未命中不可提前中断', () => {
    const rig = makeRig({
      slots: ['sm_basic_1', 'sm_badao', null, null, null, null, 'sm_shunzhan', null, null, null, null, null, null, null],
    });
    rig.hero.facing = 1;
    const dummy = spawnToughDummy(rig.world, rig.hero.pos.x + 100);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    expect('rejected' in rig.world.tryCast(rig.hero.id, 6)).toBe(false);
    drive(rig.world, rig.hero, 22); // 已穿背命中，处于瞬斩阶段
    expect(rig.world.casts.get(rig.hero.id)?.skillId).toBe('sm_shunzhan');
    expect(rig.hero.facing).toBe(1);
    const cancelCast = rig.world.tryCast(rig.hero.id, 1); // 施放拔刀斩强制中断瞬斩后摇
    expect('rejected' in cancelCast).toBe(false);
    expect('skillId' in cancelCast && cancelCast.skillId).toBe('sm_badao');
    // 角色自动反转方向面向刚穿过的敌人
    expect(rig.hero.facing).toBe(-1);
    drive(rig.world, rig.hero, 90);
    expect(hits.filter((h) => h.targetId === dummy.id && h.skillId === 'sm_shunzhan').length).toBe(30);
    expect(hits.filter((h) => h.targetId === dummy.id && h.skillId === 'sm_badao').length).toBe(2);

    // 空挥未命中任何敌人：后摇阶段不可强制中断施放拔刀斩（被 busy 拒绝）
    const missRig = makeRig({
      slots: ['sm_basic_1', 'sm_badao', null, null, null, null, 'sm_shunzhan', null, null, null, null, null, null, null],
    });
    expect('rejected' in missRig.world.tryCast(missRig.hero.id, 6)).toBe(false);
    drive(missRig.world, missRig.hero, 22);
    const blocked = missRig.world.tryCast(missRig.hero.id, 1);
    expect('rejected' in blocked && blocked.rejected).toBe('busy');
    expect(missRig.hero.facing).toBe(1);
  });
});

describe('极·神剑术（流星落）', () => {
  it('42 段 35%，首段起跳固伤 独立×1.05、末段下坠固伤 独立×6.3；掷剑期间无敌', () => {
    // 沿用高血量木桩吃满 42 段（重构后单段 ≈ 2300，100 万木桩也撑得住）
    const rig = makeRig({ stats: presetStats(), slots: slotsWith('sm_liuxing') });
    const dummy = spawnToughDummy(rig.world, rig.hero.pos.x + 60);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    rig.world.tryCast(rig.hero.id, 6);
    drive(rig.world, rig.hero, 14);
    expect(rig.hero.invulnerableTicks).toBeGreaterThan(0);
    expect(rig.hero.superArmor).toBe(true);
    expect(driveUntil(rig.world, rig.hero, () => hits.length >= 42, 300)).toBe(true);
    expect(hits.length).toBe(42);
    const jump = 0.85 * 1000 * BOSS_HP_SCALE * (1200 / 1000) * STR_MULT;
    const fall = 5.2 * 1000 * BOSS_HP_SCALE * (1200 / 1000) * STR_MULT;
    // 固伤占比已很小（× BOSS_HP_SCALE），每段取整误差 ≤ 1
    expect(Math.abs(hits[0]!.damage - hits[1]!.damage - jump)).toBeLessThanOrEqual(1);
    expect(Math.abs(hits[41]!.damage - hits[1]!.damage - fall)).toBeLessThanOrEqual(1);
    expect(hits[1]!.damage).toBe(Math.round((25 * BOSS_HP_SCALE / 100) * presetPanelAtk())); // 中间段只有 25%（文档值）
    // 末段下坠浮空：卡在第 42 段命中当拍时人物已精准落地 z=0（杜绝人在高空砸地伤抢跑）
    expect(rig.hero.pos.z).toBe(0);
    expect(rig.hero.onGround).toBe(true);
    expect(hits[41]?.targetState).toBe('airborne');
    expect(dummy.state).toBe('airborne');
    drive(rig.world, rig.hero, 200);
    expect(rig.world.areas.length).toBe(0);
  });
});

describe('万剑归宗', () => {
  it('10 段：穿云刺 143% ×3（首段抓取）→ 御剑术 215% ×6 → 万剑诀 858% 浮空；MP 300 / CD 180s', () => {
    const rig = makeRig({ slots: slotsWith('sm_wanjian') });
    const dummy = spawnDummy(rig.world, rig.hero.pos.x + 100);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    rig.world.tryCast(rig.hero.id, 6);
    expect(rig.hero.mp).toBe(9000 - 300);
    expect(rig.hero.skills?.remaining('sm_wanjian')).toBe(10800);
    drive(rig.world, rig.hero, 10);
    expect(hits.length).toBe(1);
    expect(dummy.grabbedById).toBe(rig.hero.id);
    drive(rig.world, rig.hero, 120);
    expect(hits.length).toBe(10);
    expect(hits.map((hit) => hit.damage)).toEqual([...Array.from({ length: 3 }, () => pct(133)), ...Array.from({ length: 6 }, () => pct(200)), pct(802)]);
    // 终结段浮空并释放抓取
    expect(dummy.grabbedById).toBeUndefined();
    expect(['airborne', 'down']).toContain(dummy.state);
    // 开启万剑归宗后获得 30s 背剑浮游态（sm_wanjian_aura），再次按键触发「万剑诀」二段悬空吊起穿插终结
    expect(rig.hero.buffs.has('sm_wanjian_aura')).toBe(true);
    drive(rig.world, rig.hero, 180);
    expect(dummy.grabbedById).toBeUndefined();

    const hitsBeforeFinisher = hits.length;
    rig.world.tryCast(rig.hero.id, 6);
    expect(rig.hero.buffs.has('sm_wanjian_aura')).toBe(false);
    expect(rig.world.lastWanjianFinisher).not.toBeNull();
    // 推进至悬空吊起控制阶段：目标被强制悬空吊在 z=68（既明显悬空又在幻影剑舞等地面技能垂直判定框内）
    drive(rig.world, rig.hero, 40);
    expect(dummy.pos.z).toBe(68);
    expect(dummy.state).toBe('airborne');
    // 完整跑完 9 段流星剑穿插 + 终结大爆炸
    drive(rig.world, rig.hero, 240);
    expect(hits.length).toBeGreaterThanOrEqual(hitsBeforeFinisher + 10);
  });

  it('万剑归宗二段全图锁敌严格遵守 BOSS > 血最多精英怪 > 血最多小怪，且开启期间普攻高概率触发天降流星剑穿插', () => {
    const rig = makeRig({ slots: slotsWith('sm_wanjian') });
    const mobLow = rig.world.spawn({ kind: 'enemy', rank: 'mob', name: '小怪A', team: 'enemy', pos: { x: 260, y: 70 }, stats: { hp: 5000, maxHp: 5000 } });
    const eliteHigh = rig.world.spawn({ kind: 'enemy', rank: 'elite', name: '精英怪', team: 'enemy', pos: { x: 420, y: 70 }, stats: { hp: 20000, maxHp: 20000 } });
    const boss = rig.world.spawn({ kind: 'enemy', rank: 'boss', name: '领主BOSS', team: 'enemy', pos: { x: 680, y: 70 }, stats: { hp: 100000, maxHp: 100000 } });
    expect(rig.world.pickWanjianPriorityTarget(rig.hero)?.id).toBe(boss.id);
    boss.hp = 0;
    boss.state = 'dead';
    expect(rig.world.pickWanjianPriorityTarget(rig.hero)?.id).toBe(eliteHigh.id);
    eliteHigh.hp = 0;
    eliteHigh.state = 'dead';
    expect(rig.world.pickWanjianPriorityTarget(rig.hero)?.id).toBe(mobLow.id);

    // 背剑浮游态下连续普攻命中应高概率触发天降流星剑事件，并在 8 tick 后对目标追加真实伤害
    rig.world.applyBuff(rig.hero, rig.hero, 'sm_wanjian_aura');
    const dummy = spawnToughDummy(rig.world, rig.hero.pos.x + 36);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    for (let i = 0; i < 6; i++) {
      dummy.pos.x = rig.hero.pos.x + 36;
      rig.world.tryCast(rig.hero.id, 0);
      drive(rig.world, rig.hero, 24);
    }
    expect(rig.world.wanjianMeteorEvents.length).toBeGreaterThanOrEqual(2);
    expect(hits.filter((h) => h.targetId === dummy.id).length).toBeGreaterThan(6);
  });

  it('流星落极速飞天 z=175 定身悬停（空中按 X 普攻绝不打断掉落），末段极速落回 z=0', () => {
    const rig = makeRig({ slots: slotsWith('sm_liuxing') });
    const startX = rig.hero.pos.x;
    rig.world.tryCast(rig.hero.id, 6);
    drive(rig.world, rig.hero, 14);
    expect(rig.hero.pos.z).toBe(175);
    expect(rig.hero.pos.x).toBe(startX);
    // 空中悬停期间连续按 X 普攻（槽位 0）绝不可打断流星落或让人物掉下来
    for (let i = 0; i < 6; i++) {
      const attempt = rig.world.tryCast(rig.hero.id, 0);
      expect('rejected' in attempt).toBe(true);
      drive(rig.world, rig.hero, 10);
      expect(rig.hero.pos.z).toBe(175);
    }
    // 末段极速落回地面（约 146 tick 落地）
    drive(rig.world, rig.hero, 100);
    expect(rig.hero.pos.z).toBe(0);
    expect(rig.hero.onGround).toBe(true);
  });
});
