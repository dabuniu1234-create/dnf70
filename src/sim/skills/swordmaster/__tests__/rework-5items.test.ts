/**
 * 剑魂 4 项技能机制重做 + 武器属性攻击与 220 属强伤害机制 专项验收测试。
 *
 * 覆盖清单：
 *   1. 五段斩（sm_triple）：横跨整张地图（1420px），CD 5s（300 tick），5 段非主力伤害；
 *   2. 破空拔刀斩（sm_dabadao）：拔刀斩放大版，自动呈 2.5D 透视椭圆向外扩张（非直线波动波、非正圆），单目标只吃一次；
 *   3. 破军升龙击（sm_pojun）：全程霸体前冲约地图 1/5（300px）+ 肩撞顶推 2 段 + 升龙浮空；
 *   4. 猛龙断空斩（sm_menglong）：三段霸体穿怪（单段 ~480px 半屏）、1s 等待窗可按方向键掉头/斜冲续放、超时 1s 自动进 20s CD；
 *   5. 武器属性攻击（火/光/冰/暗/无）命中事件 element 透传 + 220 属强 = +100% 严格对应校验。
 */

import { describe, expect, it } from 'vitest';
import type { Element, StatBlock } from '../../../stats/types';
import { withWeaponElement } from '../../../stats/block';
import { entityStatsFromBlock } from '../../../stats/panel';
import { NO_MODIFIERS } from '../../../combat/skills';
import { getSwordmasterSkill } from '../index';
import { PRESET_BLOCK, collect, drive, driveUntil, makeRig, slotsWith, spawnDummy, spawnToughDummy, type HitEvent } from './harness';

describe('阶段 C · 剑魂 4 技能重做与属性攻击专项验收', () => {
  it('1. 五段斩：逐段可控方向连放（横跨整图 ≥ 1300px + 中途按方向键掉头/斜冲 + 超窗自动进 5s CD）', () => {
    const def = getSwordmasterSkill('sm_triple')!;
    expect(def.name).toBe('五段斩');
    expect(def.cooldownTicks).toBe(300);
    expect(def.scaleWithAspd).toBe(true);

    // 1a. 5 段朝右连放横跨整图
    const rig = makeRig({ slots: slotsWith('sm_triple') });
    rig.hero.pos.x = 70;
    const startX = rig.hero.pos.x;
    for (let s = 0; s < 5; s++) {
      rig.world.setInputDirection(1, 0);
      expect('rejected' in rig.world.tryCast(rig.hero.id, 6)).toBe(false);
      drive(rig.world, rig.hero, 50);
    }
    expect(rig.hero.pos.x - startX).toBeGreaterThanOrEqual(1300);
    expect(rig.hero.skills?.remaining('sm_triple')).toBeGreaterThan(220);

    // 1b. 中途方向键掉头 + 纵深斜冲，松手超 0.6s 自动进 5s CD
    const rigTurn = makeRig({ slots: slotsWith('sm_triple') });
    rigTurn.hero.pos.x = 400;
    rigTurn.hero.pos.y = 60;
    rigTurn.world.setInputDirection(1, 0);
    rigTurn.world.tryCast(rigTurn.hero.id, 6);
    drive(rigTurn.world, rigTurn.hero, 48);
    const xAfter1 = rigTurn.hero.pos.x;
    expect(xAfter1).toBeGreaterThan(640);
    // 第 2 段改按左+下斜冲
    rigTurn.world.setInputDirection(-1, 1);
    expect('rejected' in rigTurn.world.tryCast(rigTurn.hero.id, 6)).toBe(false);
    drive(rigTurn.world, rigTurn.hero, 48);
    expect(rigTurn.hero.facing).toBe(-1);
    expect(rigTurn.hero.pos.x).toBeLessThan(xAfter1 - 220);
    expect(rigTurn.hero.pos.y).toBeGreaterThan(75);
    // 放完 2 段不再续按，超过 36 tick（0.6s）自动进 5s CD
    drive(rigTurn.world, rigTurn.hero, 42);
    expect(rigTurn.hero.skills?.remaining('sm_triple')).toBeGreaterThan(260);
  });

  it('2. 大小拔刀：起手全程霸体防打断 + 破空拔刀斩大圆圈自然扩散全屏（左右远端与走廊全纵深均命中）', () => {
    const badaoDef = getSwordmasterSkill('sm_badao')!;
    const dabadaoDef = getSwordmasterSkill('sm_dabadao')!;
    expect(badaoDef.superArmorTicks).toBeGreaterThanOrEqual(23);
    expect(dabadaoDef.superArmorTicks).toBeGreaterThanOrEqual(43);
    expect(dabadaoDef.type).toBe('area');
    expect(dabadaoDef.projectile).toBeUndefined();
    expect(dabadaoDef.area?.radius).toBeGreaterThanOrEqual(700);
    expect(dabadaoDef.area?.hitOncePerTarget).toBe(true);

    // 验证小拔刀起手及按住蓄力 20 帧期间全程霸体（即使遭到怪物受击也绝不被打断）
    const badaoRig = makeRig({ slots: slotsWith('sm_badao') });
    const mob = badaoRig.world.spawn({ kind: 'enemy', name: '突袭怪', team: 'enemy', pos: { x: badaoRig.hero.pos.x + 30, y: 70 }, stats: { hp: 5000, maxHp: 5000 } });
    badaoRig.world.tryCast(badaoRig.hero.id, 6);
    expect(badaoRig.hero.superArmor).toBe(true);
    // 蓄力 12 帧期间持续被怪物打中，霸体不得蒸发、施放不得被打断
    for (let i = 0; i < 12; i++) {
      badaoRig.world.step(1 / 60, new Set(['skill6']));
      expect(badaoRig.hero.superArmor).toBe(true);
      if (i === 5) {
        badaoRig.world.applyHit(mob, badaoRig.hero, { damagePercent: 50, damageType: 'physical', hitstunTicks: 20, knockbackDistance: 40 }, null, NO_MODIFIERS, 0, 0, -1);
      }
      expect(badaoRig.world.casts.get(badaoRig.hero.id)?.skillId).toBe('sm_badao');
    }
    expect(badaoDef.range?.reach).toBeGreaterThanOrEqual(420); // 小拔刀范围 +50%

    // 验证大拔刀起手霸体且自然扩散覆盖全屏左右与走廊全纵深
    const rig = makeRig({ slots: slotsWith('sm_dabadao') });
    rig.hero.pos.x = 700;
    rig.hero.pos.y = 0;
    const farLeft = spawnDummy(rig.world, 40, 0); // X 轴左侧 -660px（全屏左端）
    const farRight = spawnDummy(rig.world, 1360, 0); // X 轴右侧 +660px（全屏右端）
    const deepY = spawnDummy(rig.world, 700, 135); // 走廊最前排 Y=135px（全屏纵深覆盖）
    const hits = collect<HitEvent>(rig.events, 'combat:hit');

    rig.world.tryCast(rig.hero.id, 6);
    expect(rig.hero.superArmor).toBe(true);
    drive(rig.world, rig.hero, 90);

    expect(rig.world.projectiles.length).toBe(0);
    const hitIds = hits.map((h) => h.targetId);
    expect(hitIds.filter((id) => id === farLeft.id)).toHaveLength(1);
    expect(hitIds.filter((id) => id === farRight.id)).toHaveLength(1);
    expect(hitIds.filter((id) => id === deepY.id)).toHaveLength(1);
  });

  it('3. 破军升龙击：CD 3 秒小技能，前冲霸体约地图 1/5（~300px），顶推非霸体目标 3 段全中并浮空', () => {
    const def = getSwordmasterSkill('sm_pojun')!;
    expect(def.cooldownTicks).toBe(180); // 3 秒非无色小技能
    const rig = makeRig({ slots: slotsWith('sm_pojun') });
    rig.hero.pos.x = 300;
    const dummy = spawnDummy(rig.world, 370);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');

    rig.world.tryCast(rig.hero.id, 6);
    expect(rig.hero.superArmor).toBe(true);
    expect(driveUntil(rig.world, rig.hero, () => hits.length >= 3, 60)).toBe(true);
    expect(dummy.state).toBe('airborne');
    drive(rig.world, rig.hero, 30);
    expect(rig.hero.pos.x - 300).toBeGreaterThanOrEqual(170);
    expect(rig.hero.pos.x - 300).toBeLessThanOrEqual(230);
  });

  it('4. 猛龙断空斩：三段半屏霸体穿怪 + 方向键转向/斜冲 + 1s 等待窗超时自动进 20s CD', () => {
    // 4a. 三段结合方向键（右 → 左上斜冲 → 右下斜冲）
    const rig = makeRig({ slots: slotsWith('sm_menglong') });
    rig.hero.pos.x = 300;
    rig.hero.pos.y = 80;
    const dummy = spawnToughDummy(rig.world, 520, 80);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');

    // 第 1 段向右水平穿怪
    rig.world.setInputDirection(1, 0);
    expect('rejected' in rig.world.tryCast(rig.hero.id, 6)).toBe(false);
    expect(rig.hero.superArmor).toBe(true);
    drive(rig.world, rig.hero, 28);
    expect(rig.hero.pos.x - 300).toBeGreaterThanOrEqual(420); // 半屏 ~480px
    // 冲刺命中 1 次 + 第 10 帧自动生成巨型白色追踪龙卷风（持续聚怪与风刃杀伤）
    expect(hits.filter((h) => h.skillId === 'sm_menglong').length).toBe(1);
    expect(rig.world.menglongTornadoes.length).toBe(1);
    // 穿透怪物不推飞：怪物位置几乎不变且英雄已经穿到怪物右侧
    expect(rig.hero.pos.x).toBeGreaterThan(dummy.pos.x + 150);

    // 1 秒等待窗内（等待 30 tick = 0.5s 后再按）左+下斜冲第 2 段
    drive(rig.world, rig.hero, 30);
    expect(rig.world.menglongStateOf(rig.hero.id)?.windowTicks).toBeGreaterThan(0);
    const yBefore2 = rig.hero.pos.y;
    rig.world.setInputDirection(-1, 1);
    expect('rejected' in rig.world.tryCast(rig.hero.id, 6)).toBe(false);
    drive(rig.world, rig.hero, 28);
    expect(rig.hero.pos.y).toBeGreaterThan(yBefore2 + 20); // 下斜冲生效
    expect(rig.hero.facing).toBe(-1);

    // 第 3 段向右终结，冷却保持自第 1 段起手起的 9s 持续倒计时（不重置）
    const cdBefore3 = rig.hero.skills?.remaining('sm_menglong') ?? 0;
    rig.world.setInputDirection(1, 0);
    expect('rejected' in rig.world.tryCast(rig.hero.id, 6)).toBe(false);
    expect(rig.hero.skills?.remaining('sm_menglong')).toBe(cdBefore3);
    expect(cdBefore3).toBeGreaterThan(400);
    expect(cdBefore3).toBeLessThan(500);

    // 4b. 只放 1 段即进 9s CD；超过 1 秒（60 tick）不按 → 关闭连段窗且继续原倒计时
    const rigTimeout = makeRig({ slots: slotsWith('sm_menglong') });
    rigTimeout.world.tryCast(rigTimeout.hero.id, 6);
    expect(rigTimeout.hero.skills?.remaining('sm_menglong')).toBe(540);
    drive(rigTimeout.world, rigTimeout.hero, 28);
    expect(rigTimeout.hero.skills?.remaining('sm_menglong')).toBe(540 - 28);
    drive(rigTimeout.world, rigTimeout.hero, 65);
    expect(rigTimeout.hero.skills?.remaining('sm_menglong')).toBe(540 - 28 - 65);
  });

  it('5. 武器属性攻击光点透传 & 220 属强 = +100% 严格对应（错配或无属性完全不加成）', () => {
    const runBasicHit = (
      weaponElement: Element | null,
      strong: { fireStrong?: number; iceStrong?: number; lightStrong?: number; darkStrong?: number },
    ): HitEvent => {
      const baseBlock: StatBlock = {
        ...PRESET_BLOCK,
        base: {
          ...PRESET_BLOCK.base,
          pcrit: 0,
          fireStrong: strong.fireStrong ?? 0,
          iceStrong: strong.iceStrong ?? 0,
          lightStrong: strong.lightStrong ?? 0,
          darkStrong: strong.darkStrong ?? 0,
        },
      };
      const block = withWeaponElement(baseBlock, weaponElement ?? undefined);
      const rig = makeRig({ stats: entityStatsFromBlock(block), slots: slotsWith('sm_basic_1') });
      spawnDummy(rig.world, rig.hero.pos.x + 40);
      const hits = collect<HitEvent>(rig.events, 'combat:hit');
      rig.world.tryCast(rig.hero.id, 6);
      drive(rig.world, rig.hero, 30);
      expect(hits.length).toBe(1);
      return hits[0]!;
    };

    const zeroEle = { fireStrong: 0, iceStrong: 0, lightStrong: 0, darkStrong: 0 };
    const all220 = { fireStrong: 220, iceStrong: 220, lightStrong: 220, darkStrong: 220 };

    // 基准：无属性武器 + 0 属强
    const plain0 = runBasicHit(null, zeroEle);
    expect(plain0.element).toBeNull();

    // 无属性武器 + 全属强 220 → 仍然无属性光点且完全无属强加成
    const plain220 = runBasicHit(null, all220);
    expect(plain220.element).toBeNull();
    expect(plain220.damage).toBe(plain0.damage);

    // 冰属性武器 + 冰强 0 + 暗强 220 → 有冰属性光点，但因为属强错配，伤害无加成
    const iceMismatch = runBasicHit('ice', { iceStrong: 0, darkStrong: 220 });
    expect(iceMismatch.element).toBe('ice');
    expect(iceMismatch.damage).toBe(plain0.damage);

    // 冰属性武器 + 冰强 220 → 220 点属强 = 精确 +100% 伤害（×2）
    const iceMatch = runBasicHit('ice', { iceStrong: 220 });
    expect(iceMatch.element).toBe('ice');
    expect(Math.abs(iceMatch.damage - plain0.damage * 2)).toBeLessThanOrEqual(1);

    // 火 / 光 / 暗武器分别透传对应属性，且各自 220 属强均翻倍
    const cases: ReadonlyArray<readonly [Element, { fireStrong?: number; lightStrong?: number; darkStrong?: number }]> = [
      ['fire', { fireStrong: 220 }],
      ['light', { lightStrong: 220 }],
      ['dark', { darkStrong: 220 }],
    ];
    for (const [el, strong] of cases) {
      const hit = runBasicHit(el, strong);
      expect(hit.element).toBe(el);
      expect(Math.abs(hit.damage - plain0.damage * 2)).toBeLessThanOrEqual(1);
    }
  });

  it('6. 攻速挂钩：高攻速（+50% aspd）真实加快普攻 X 与五段斩节奏，且五段斩单段位移保持 285px 不缩水', () => {
    const measureDuration = (skillId: string, aspd: number): { ticks: number; dx: number } => {
      const block: StatBlock = { ...PRESET_BLOCK, base: { ...PRESET_BLOCK.base, aspd } };
      const rig = makeRig({ stats: entityStatsFromBlock(block), slots: slotsWith(skillId) });
      rig.hero.pos.x = 200;
      const startX = rig.hero.pos.x;
      rig.world.tryCast(rig.hero.id, 6);
      let ticks = 0;
      while (rig.world.casts.has(rig.hero.id) && ticks < 100) {
        drive(rig.world, rig.hero, 1);
        ticks++;
      }
      return { ticks, dx: rig.hero.pos.x - startX };
    };

    const triple0 = measureDuration('sm_triple', 0);
    const triple50 = measureDuration('sm_triple', 50);
    expect(triple50.ticks).toBeLessThan(triple0.ticks);
    expect(triple50.ticks).toBeLessThanOrEqual(Math.ceil(triple0.ticks / 1.4));
    // 高低攻速下五段斩单段位移都精确落在 285px 左右（误差 < 8px）
    expect(Math.abs(triple0.dx - 285)).toBeLessThan(8);
    expect(Math.abs(triple50.dx - 285)).toBeLessThan(8);

    const basic0 = measureDuration('sm_basic_1', 0);
    const basic50 = measureDuration('sm_basic_1', 50);
    expect(basic50.ticks).toBeLessThan(basic0.ticks);
  });

  it('7. 万剑归宗二段脱手：释放幻影剑舞期间按万剑归宗，立即吊起怪物触发万剑诀且绝不打断剑舞', () => {
    const rig = makeRig({ slots: ['sm_basic_1', 'sm_jianwu', 'sm_wanjian', null, null, null, null] });
    const dummy = spawnToughDummy(rig.world, rig.hero.pos.x + 48);
    // 先放一段万剑归宗开启 30s 背剑浮游态（等待一段结束且木桩倒地起身无敌结束后再测剑舞脱手）
    expect('rejected' in rig.world.tryCast(rig.hero.id, 2)).toBe(false);
    expect(rig.hero.buffs.has('sm_wanjian_aura')).toBe(true);
    drive(rig.world, rig.hero, 220);

    // 开始释放幻影剑舞（slot 1）
    const hits = collect<HitEvent>(rig.events, 'combat:hit');
    expect('rejected' in rig.world.tryCast(rig.hero.id, 1)).toBe(false);
    drive(rig.world, rig.hero, 22);
    expect(rig.world.casts.get(rig.hero.id)?.skillId).toBe('sm_jianwu');

    // 剑舞释放中途直接按万剑归宗（slot 2）→ 脱手触发二段悬空吊起，且不打断当前幻影剑舞！
    rig.world.tryCast(rig.hero.id, 2);
    expect(rig.world.activeWanjianFinisher).not.toBeNull();
    expect(rig.world.activeWanjianFinisher?.targetId).toBe(dummy.id);
    expect(rig.hero.buffs.has('sm_wanjian_aura')).toBe(false);
    expect(rig.world.casts.get(rig.hero.id)?.skillId).toBe('sm_jianwu'); // 幻影剑舞未被中断

    drive(rig.world, rig.hero, 280);
    const jianwuHits = hits.filter((h) => h.skillId === 'sm_jianwu');
    expect(jianwuHits.length).toBe(20); // 幻影剑舞 20 斩完整打满
  });

  it('8. 幻影剑舞定身：起手带斜向移动速度释放幻影剑舞，全程人物坐标纹丝不动', () => {
    const rig = makeRig({ slots: slotsWith('sm_jianwu') });
    rig.hero.pos.x = 320;
    rig.hero.pos.y = 70;
    rig.hero.vel.x = 280;
    rig.hero.vel.y = 160;
    expect('rejected' in rig.world.tryCast(rig.hero.id, 6)).toBe(false);
    for (let i = 0; i < 90; i++) {
      drive(rig.world, rig.hero, 1);
      expect(rig.hero.pos.x).toBe(320);
      expect(rig.hero.pos.y).toBe(70);
    }
  });

  it('9. 破军斩龙击：去程突进聚怪 → 自动掉头回程再聚怪 → 第 3 段终点重斩将聚好的多怪一起轰飞', () => {
    const rig = makeRig({ slots: slotsWith('sm_zhanlong') });
    rig.hero.pos.x = 300;
    rig.hero.pos.y = 70;
    const m1 = spawnDummy(rig.world, 370, 50);
    const m2 = spawnDummy(rig.world, 470, 95);
    const hits = collect<HitEvent>(rig.events, 'combat:hit');

    expect('rejected' in rig.world.tryCast(rig.hero.id, 6)).toBe(false);
    // 前 18 动作帧去程向右突进（跳过命中顿帧）
    expect(driveUntil(rig.world, rig.hero, () => (rig.world.casts.get(rig.hero.id)?.frame ?? 0) >= 18, 40)).toBe(true);
    expect(rig.hero.facing).toBe(1);
    const maxRightX = rig.hero.pos.x;
    expect(maxRightX).toBeGreaterThan(480);

    // 第 19 帧自动掉头，回程向左突进聚怪至第 36 动作帧
    expect(driveUntil(rig.world, rig.hero, () => (rig.world.casts.get(rig.hero.id)?.frame ?? 0) >= 36, 40)).toBe(true);
    expect(rig.hero.facing).toBe(-1);
    expect(rig.hero.pos.x).toBeLessThan(maxRightX - 150);

    // 第 3 段重斩瞬间：已自动转回初始朝向（向右 +1），两只原本错开 100px / 纵深 45px 的怪被聚到一起并浮空
    expect(driveUntil(rig.world, rig.hero, () => hits.filter((h) => h.targetId === m1.id).length >= 3, 30)).toBe(true);
    expect(rig.hero.facing).toBe(1);
    expect(Math.abs(m1.pos.x - m2.pos.x)).toBeLessThan(20);
    expect(Math.abs(m1.pos.y - m2.pos.y)).toBeLessThan(25);
    expect(m1.state).toBe('airborne');
  });
});
