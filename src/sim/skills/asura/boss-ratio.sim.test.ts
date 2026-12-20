import { describe, expect, it } from 'vitest';
import { AS, AS_BUFF, ASURA_BLOCK, ASURA_NUMBERS, ASURA_SCREEN_W, ASURA_SLOTS } from '../../../data/characters/asura';
import { BUFF_REGISTRY } from '../../../data/buffs';
import { SKILL_REGISTRY } from '../../../data/skills';
import { canAct, type CombatEntity } from '../../core/entity';
import { createEventBus, type SimEvents } from '../../events';
import { SkillRuntime } from '../../combat/skills';
import { createRng } from '../../rng';
import { createBlock } from '../../stats/block';
import { entityStatsFromBlock } from '../../stats/panel';
import { defaultTuningValues, resolveTuning } from '../../tuning';
import { createAsuraWorld, currentMarksOf } from './index';

const DT = 1 / 60;
const BOSS_HP = 10_000;
const BOSS_DEF = 20_000;

function makeNoCritBlock() {
  return {
    ...ASURA_BLOCK,
    base: { ...ASURA_BLOCK.base, pcrit: 0, mcrit: 0 },
    equipment: { ...ASURA_BLOCK.equipment, pcrit: 0, mcrit: 0 },
    buff: { ...ASURA_BLOCK.buff, pcrit: 0, mcrit: 0 },
  };
}

function setupWorld(opts: { persistentBuffs?: boolean; specials?: string[]; enemyX?: number; enemyY?: number } = {}) {
  const specials = new Set(opts.specials ?? []);
  const events = createEventBus<SimEvents>();
  const world = createAsuraWorld({
    tuning: resolveTuning(defaultTuningValues()),
    rng: createRng(70),
    events,
    skills: SKILL_REGISTRY,
    buffs: BUFF_REGISTRY,
    persistentBuffs: opts.persistentBuffs ?? false,
    specialIdsProvider: () => specials,
  });
  const block = makeNoCritBlock();
  const stats = entityStatsFromBlock(block);
  const hero = world.spawn({
    kind: 'player',
    name: '天帝',
    pos: { x: 200, y: 100 },
    stats: { ...stats, hp: 20_000, maxHp: 20_000, mp: 20_000, maxMp: 20_000, block },
    skills: new SkillRuntime(ASURA_SLOTS),
    body: { hw: 16, hd: 8, z0: 0, z1: 60 },
  });
  const bossBlock = createBlock({ level: 70, base: { hp: BOSS_HP, pdef: BOSS_DEF, mdef: BOSS_DEF } });
  const boss = world.spawn({
    kind: 'enemy',
    name: '70级测试领主',
    team: 'enemy',
    motion: 'world',
    facing: -1,
    pos: { x: opts.enemyX ?? 270, y: opts.enemyY ?? 100 },
    stats: { hp: BOSS_HP, maxHp: BOSS_HP, level: 70, physicalAtk: 100, defense: BOSS_DEF, block: bossBlock },
    body: { hw: 18, hd: 10, z0: 0, z1: 60 },
  });
  return { world, hero, boss, events };
}

function stepFrames(world: ReturnType<typeof createAsuraWorld>, n: number, held?: Set<'skill5'>) {
  for (let i = 0; i < n; i++) world.step(DT, held);
}

function resetBoss(boss: CombatEntity, x = 270, y = 100) {
  boss.hp = BOSS_HP;
  boss.pos.x = x;
  boss.pos.y = y;
  boss.pos.z = 0;
  boss.vel.x = 0;
  boss.vel.y = 0;
  boss.vel.z = 0;
  boss.onGround = true;
  boss.state = 'idle';
  boss.hitstunTicks = 0;
  boss.knockdownTicks = 0;
  boss.invulnerableTicks = 0;
  boss.buffs.clear();
}

describe('阿修罗（天帝）Boss 10,000 血 40% 定标与核心机制', () => {
  it('15 项核心输出全套 ≈ 40.0%（38%~42%），且 E 天雷·波动剑精准对标狂战士浴血之怒（~620）', () => {
    const { world, hero, boss } = setupWorld({ persistentBuffs: false });
    const measure = (fn: () => void, ticks = 220, enemyX = 270): number => {
      hero.pos.x = 200;
      hero.pos.y = 100;
      hero.facing = 1;
      hero.mp = 20_000;
      hero.buffs.clear();
      resetBoss(boss, enemyX, 100);
      fn();
      stepFrames(world, ticks);
      return BOSS_HP - boss.hp;
    };

    const dmgBasic = measure(() => {
      world.tryCast(hero.id, 0);
      stepFrames(world, 7);
      world.tryCast(hero.id, 0);
      stepFrames(world, 7);
      world.tryCast(hero.id, 0);
    }, 60, 250);

    const dmgTriple = measure(() => {
      world.tryCastSkillId(hero.id, AS.triple);
      stepFrames(world, 14);
      world.tryCastSkillId(hero.id, AS.triple);
      stepFrames(world, 14);
      world.tryCastSkillId(hero.id, AS.triple);
    }, 60, 260);

    const dmgDilie = measure(() => { world.tryCastSkillId(hero.id, AS.dilie); }, 40);
    const dmgBaofa = measure(() => { world.tryCastSkillId(hero.id, AS.bodongBaofa); }, 40);
    const dmgBingren = measure(() => { world.tryCastSkillId(hero.id, AS.bingren); }, 110);
    const dmgBaoyan = measure(() => { world.tryCastSkillId(hero.id, AS.baoyan); }, 80);
    const dmgXieguang = measure(() => {
      // 取消蓄力，点按一次直接满大小发射！
      world.tryCast(hero.id, 5);
    }, 140, 420);
    const dmgGuiyin = measure(() => {
      world.setMarks(hero, world.profileOf(hero)!, 5);
      world.tryCastSkillId(hero.id, AS.guiyin);
    }, 180, 280);
    const dmgZhare = measure(() => { world.tryCastSkillId(hero.id, AS.xieguangBodong); }, 210, 320);
    const dmgJiyan = measure(() => { world.tryCastSkillId(hero.id, AS.jiyan); }, 120, 360);
    const dmgBudong = measure(() => { world.tryCastSkillId(hero.id, AS.budong); }, 200, 320);
    const dmgTianlei = measure(() => { world.tryCastSkillId(hero.id, AS.tianleiBodong); }, 90, 460);
    const dmgJiangmo = measure(() => { world.tryCastSkillId(hero.id, AS.tianleiJiangmo); }, 60, 440);
    const dmgAntian = measure(() => {
      world.tryCastSkillId(hero.id, AS.antian);
      stepFrames(world, 20);
      world.tryCastSkillId(hero.id, AS.antian);
    }, 120, 280);
    const dmgLeishen = measure(() => { world.tryCastSkillId(hero.id, AS.leishenJiangshi); }, 300, 360);

    const total =
      dmgBasic +
      dmgTriple +
      dmgDilie +
      dmgBaofa +
      dmgBingren +
      dmgBaoyan +
      dmgXieguang +
      dmgGuiyin +
      dmgZhare +
      dmgJiyan +
      dmgBudong +
      dmgTianlei +
      dmgJiangmo +
      dmgAntian +
      dmgLeishen;

    // E 天雷·波动剑对标浴血之怒（620 伤害 = Boss 6.20%）
    expect(dmgTianlei).toBeGreaterThanOrEqual(590);
    expect(dmgTianlei).toBeLessThanOrEqual(650);
    // 全套 15 项输出落在 38% ~ 42% 定标区间（目标 4,000）
    expect(total).toBeGreaterThanOrEqual(3800);
    expect(total).toBeLessThanOrEqual(4200);
  });

  it('波动刻印生成规则：地裂不叠印；冰刃/爆炎/修罗邪光斩 +1、波动爆发 +2；大地 9 件上限 7 印且不动明王阵 7 颗球', () => {
    const { world, hero } = setupWorld({ persistentBuffs: false, specials: ['keyin_9'] });
    const profile = world.profileOf(hero)!;
    expect(currentMarksOf(hero)).toBe(0);

    // 地裂·波动剑不叠刻印
    world.tryCastSkillId(hero.id, AS.dilie);
    stepFrames(world, 30);
    expect(currentMarksOf(hero)).toBe(0);

    // 冰刃 +1 / 爆炎 +1 / 修罗邪光斩 +1 / 波动爆发 +2 → 5 印
    world.tryCastSkillId(hero.id, AS.bingren);
    stepFrames(world, 30);
    expect(currentMarksOf(hero)).toBe(1);
    world.tryCastSkillId(hero.id, AS.baoyan);
    stepFrames(world, 30);
    expect(currentMarksOf(hero)).toBe(2);
    world.tryCastSkillId(hero.id, AS.xieguang);
    stepFrames(world, 30);
    expect(currentMarksOf(hero)).toBe(3);
    world.tryCastSkillId(hero.id, AS.bodongBaofa);
    stepFrames(world, 30);
    expect(currentMarksOf(hero)).toBe(5);

    // 大地 9 件支持叠满 7 印，释放不动明王阵生成 7 颗明王珠
    world.addMarks(hero, profile, 2);
    expect(currentMarksOf(hero)).toBe(7);
    world.tryCastSkillId(hero.id, AS.budong);
    stepFrames(world, 10);
    expect(profile.activeBudong?.orbCount).toBe(7);
    expect(currentMarksOf(hero)).toBe(0);
  });

  it('绝对感知柔化：地裂/大小冰刃/大小爆炎期间按修罗邪光斩立即柔化瞬发满蓄气（X 0.8 屏 / Y 全覆盖 / 慢推波前同步）', () => {
    const { world, hero, boss } = setupWorld({ persistentBuffs: false, enemyX: 940, enemyY: 200 });
    hero.pos.x = 200;
    hero.pos.y = 10;
    world.tryCastSkillId(hero.id, AS.dilie);
    stepFrames(world, 3);
    // 柔化瞬发 G（无需蓄力直接满大小发射）
    world.tryCastSkillId(hero.id, AS.xieguang);
    // 刚发射 20 帧时月牙尚未飞到 740px 远的怪物身上，绝不抢跑扣血！
    stepFrames(world, 20);
    expect(boss.hp).toBe(BOSS_HP);
    // 月牙推进抵达后（总 130 帧），740px (< 0.8 屏 768px) 且 Y 轴跨越整条走廊全覆盖命中！
    stepFrames(world, 110);
    expect(boss.hp).toBeLessThan(BOSS_HP);
  });

  it('地裂·波动剑 2.5×1.5 身位扇形范围、无霸体、非霸体怪倒地击退 1 身位、不可倒地霸体 Boss 击退 1 身位且无敌免疫', () => {
    const dilieDef = SKILL_REGISTRY.get(AS.dilie)!;
    expect(dilieDef.superArmorTicks).toBeUndefined();
    expect(dilieDef.range?.reach).toBe(ASURA_NUMBERS.dilie.reach);
    expect(dilieDef.range?.depth).toBe(ASURA_NUMBERS.dilie.depth);

    // 1. 普通非霸体怪物：命中后击退约 1 个身位 (60px) 并进入倒地状态
    const { world, hero, boss } = setupWorld({ persistentBuffs: false, enemyX: 290, enemyY: 100 });
    hero.pos.x = 200;
    const initX = boss.pos.x;
    world.tryCastSkillId(hero.id, AS.dilie);
    let sawDownOrAir = false;
    for (let i = 0; i < 45; i++) {
      world.step(DT);
      if (boss.state === 'down' || boss.state === 'airborne') sawDownOrAir = true;
    }
    expect(boss.hp).toBeLessThan(BOSS_HP);
    expect(sawDownOrAir).toBe(true);
    expect(boss.pos.x - initX).toBeGreaterThanOrEqual(45);

    // 2. 无法倒地的霸体 Boss（如哥布林王高格）：不强制倒地，但稳定被击退约 1 个身位
    hero.skills?.clearCooldown(AS.dilie);
    resetBoss(boss, 290, 100);
    boss.superArmorBase = true;
    boss.superArmor = true;
    const bossStartX = boss.pos.x;
    world.tryCastSkillId(hero.id, AS.dilie);
    stepFrames(world, 40);
    expect(boss.state).not.toBe('down');
    expect(boss.pos.x - bossStartX).toBeGreaterThanOrEqual(45);

    // 3. 超过 2.5 身位 (155px) 范围外的怪物不会被地裂打到
    hero.skills?.clearCooldown(AS.dilie);
    resetBoss(boss, 430, 100);
    boss.superArmorBase = false;
    boss.superArmor = false;
    world.tryCastSkillId(hero.id, AS.dilie);
    stepFrames(world, 40);
    expect(boss.hp).toBe(BOSS_HP);
  });

  it('全技能判定与视觉波前/爆点 1:1 同步：小冰刃与小爆炎未推进碰到远端怪时绝不提前扣血或冰冻', () => {
    // 小冰刃：怪物位于前方 460px（在 720px 射程内），前 30 帧冰柱尚未推到，必须 0 伤且未冰冻；推进抵达后才扣血并冰冻！
    const { world, hero, boss } = setupWorld({ persistentBuffs: false, enemyX: 660, enemyY: 100 });
    hero.pos.x = 200;
    world.tryCastSkillId(hero.id, AS.bingren);
    stepFrames(world, 25);
    expect(boss.hp).toBe(BOSS_HP);
    expect(boss.buffs.has(AS_BUFF.freeze)).toBe(false);
    stepFrames(world, 95);
    expect(boss.hp).toBeLessThan(BOSS_HP);
    expect(boss.buffs.has(AS_BUFF.freeze)).toBe(true);

    // 小爆炎：怪物位于前方 360px（在 480px 射程内），前 16 帧火浪尚未推到，必须 0 伤且未灼伤；推进抵达后才扣血并灼伤！
    hero.skills?.clearCooldown(AS.baoyan);
    resetBoss(boss, 560, 100);
    world.tryCastSkillId(hero.id, AS.baoyan);
    stepFrames(world, 16);
    expect(boss.hp).toBe(BOSS_HP);
    expect(boss.buffs.has(AS_BUFF.burn)).toBe(false);
    stepFrames(world, 75);
    expect(boss.hp).toBeLessThan(BOSS_HP);
    expect(boss.buffs.has(AS_BUFF.burn)).toBe(true);

    // 天雷·波动剑：前 10 帧（166ms）螺旋丸刚开始凝聚，绝不抢跑扣血；41 tick (683ms) 齐爆后完整出伤！
    hero.skills?.clearCooldown(AS.tianleiBodong);
    resetBoss(boss, 460, 100);
    world.tryCastSkillId(hero.id, AS.tianleiBodong);
    stepFrames(world, 10);
    expect(boss.hp).toBe(BOSS_HP);
    stepFrames(world, 60);
    expect(BOSS_HP - boss.hp).toBeGreaterThanOrEqual(580);
  });

  it('核心范围验证：鬼印珠有印可放/每多1印+20%/1.5s打30段后爆炸、扎热固定怪物每0.5s受1次伤、不动原地爆、降魔并行', () => {
    // 1. 鬼印珠：0 印拒绝释放，有刻印可释放，无敌人时空飞约 1.0 屏 (960px)
    const { world, hero, boss, events } = setupWorld({ persistentBuffs: false, enemyX: 1500, enemyY: 100 });
    const profile = world.profileOf(hero)!;
    hero.pos.x = 120;
    const rejected = world.tryCastSkillId(hero.id, AS.guiyin);
    expect('rejected' in rejected).toBe(true);
    world.setMarks(hero, profile, 1);
    world.tryCastSkillId(hero.id, AS.guiyin);
    stepFrames(world, 8);
    expect(profile.guiyinOrbs.length).toBe(1);
    const startX = profile.guiyinOrbs[0]!.x;
    let maxX = startX;
    for (let i = 0; i < 130; i++) {
      world.step(DT);
      if (profile.guiyinOrbs[0]) maxX = Math.max(maxX, profile.guiyinOrbs[0]!.x);
    }
    expect(maxX - startX).toBeGreaterThanOrEqual(ASURA_SCREEN_W - 40);

    // 1b. 鬼印珠刻印增伤：5 印伤害比 1 印高约 +80%（每多 1 印 +20%），且 1.5s 内打满 30 段后爆炸
    hero.skills?.clearCooldown(AS.guiyin);
    resetBoss(boss, 260, 100);
    hero.pos.x = 160;
    let guiyinHits1 = 0;
    const unsub1 = events.on('combat:hit', (ev) => {
      if (ev.skillId === AS.guiyin) guiyinHits1++;
    });
    world.setMarks(hero, profile, 1);
    world.tryCastSkillId(hero.id, AS.guiyin);
    stepFrames(world, 150);
    unsub1();
    const dmg1Mark = BOSS_HP - boss.hp;
    // 30 段连击 + 1 段终结爆炸 = 31 次命中
    expect(guiyinHits1).toBe(31);

    hero.skills?.clearCooldown(AS.guiyin);
    resetBoss(boss, 260, 100);
    world.setMarks(hero, profile, 5);
    world.tryCastSkillId(hero.id, AS.guiyin);
    stepFrames(world, 150);
    const dmg5Marks = BOSS_HP - boss.hp;
    expect(dmg5Marks / dmg1Mark).toBeGreaterThanOrEqual(1.7);

    // 2. 扎热释放后人物立马可移动，固定怪物且每 0.5s (30 tick) 受一次伤害
    resetBoss(boss, 320, 100);
    hero.pos.x = 200;
    let zhareHits = 0;
    const unsubZhare = events.on('combat:hit', (ev) => {
      if (ev.skillId === AS.xieguangBodong) zhareHits++;
    });
    world.tryCastSkillId(hero.id, AS.xieguangBodong);
    stepFrames(world, 15);
    expect(canAct(hero)).toBe(true);
    const zhareZone = profile.pulseZones.find((z) => z.skillId === AS.xieguangBodong);
    expect(zhareZone?.boundTargetIds?.has(boss.id)).toBe(true);
    stepFrames(world, 185);
    unsubZhare();
    expect(zhareHits).toBe(ASURA_NUMBERS.zhare.hits);
    expect(boss.hp).toBeLessThan(BOSS_HP);

    // 3. 杀意波动范围回调 50% 至 155px，波动爆发推送 3 条白龙事件
    expect(ASURA_NUMBERS.shayi.auraRadius).toBe(155);
    world.tryCastSkillId(hero.id, AS.bodongBaofa);
    expect(profile.fxEvents.some((e) => e.kind === 'bodong_baofa')).toBe(true);
    stepFrames(world, 25);

    // 4. 旧版不动明王阵：怪物只浮空到明王珠的旋转弹道上（不向阵中心聚拢），结束时 5 颗明王珠原地直接爆炸
    resetBoss(boss, 330, 100);
    world.tryCastSkillId(hero.id, AS.budong);
    stepFrames(world, 60);
    const activeBd = profile.activeBudong;
    expect(activeBd).not.toBeNull();
    const orbitDist = Math.hypot(
      boss.pos.x - activeBd!.cx,
      (boss.pos.y - activeBd!.cy) / ASURA_NUMBERS.budong.orbitDepthRatio,
    );
    // 怪物停留在明王珠旋转弹道半径（≈ 147px）附近，绝不被拉到中心！
    expect(orbitDist).toBeGreaterThan(100);
    expect(boss.pos.z).toBeGreaterThan(35);
    stepFrames(world, 130);
    const exp = profile.fxEvents.find((e) => e.kind === 'budong_explode');
    expect(exp).toBeDefined();
    expect(exp?.orbPoints?.length).toBe(5);
    const dists = (exp?.orbPoints ?? []).map((p) =>
      Math.hypot(p.x - exp!.x, (p.y - exp!.y) / ASURA_NUMBERS.budong.orbitDepthRatio),
    );
    expect(Math.min(...dists)).toBeGreaterThan(100);

    // 5. 二觉雷神降世·裁决：CD 同步狂战士二觉（150s），释放后极速脱手可立即接其他技能，且前半段聚怪至中心
    const leishenDef = SKILL_REGISTRY.get(AS.leishenJiangshi);
    expect(leishenDef?.cooldownTicks).toBe(150 * 60);
    resetBoss(boss, 520, 100);
    hero.pos.x = 200;
    hero.skills?.clearCooldown(AS.leishenJiangshi);
    world.tryCastSkillId(hero.id, AS.leishenJiangshi);
    stepFrames(world, 18);
    expect(canAct(hero)).toBe(true);
    // 脱手状态下立即释放地裂·波动剑继续连打
    const followup = world.tryCastSkillId(hero.id, AS.dilie);
    expect('rejected' in followup).toBe(false);
    stepFrames(world, 60);
    // 怪物已被二觉张臂拉向大阵中心（380px）
    expect(boss.pos.x).toBeLessThan(460);

    // 6. 天雷·降魔杵：进图常驻雷云自动攻击 + 主动巨剑砸中人物前 4 身位 (240px) 且不中断雷云
    const live = setupWorld({ persistentBuffs: true, enemyX: 440, enemyY: 100 });
    expect(live.hero.buffs.has(AS_BUFF.jiangmoCloud)).toBe(true);
    live.world.tryCastSkillId(live.hero.id, AS.tianleiJiangmo);
    stepFrames(live.world, 90);
    const liveProf = live.world.profileOf(live.hero)!;
    const slam = liveProf.fxEvents.find((e) => e.kind === 'jiangmo_slam');
    expect(slam).toBeDefined();
    expect(Math.abs(slam!.x - (live.hero.pos.x + ASURA_NUMBERS.jiangmo.slamOffset))).toBeLessThanOrEqual(2);
    expect(liveProf.fxEvents.some((e) => e.kind === 'jiangmo_auto_bolt')).toBe(true);
    expect(live.hero.buffs.has(AS_BUFF.jiangmoCloud)).toBe(true);
  });

  it('一觉暗天波动眼变身替招 + 二次按键开眼爆炸，以及刀魂之卡赞红阵', () => {
    const { world, hero } = setupWorld({ persistentBuffs: false });
    const profile = world.profileOf(hero)!;

    // 红阵（刀魂之卡赞）
    world.tryCastSkillId(hero.id, AS.kazan);
    stepFrames(world, 15);
    expect(hero.buffs.has(AS_BUFF.kazan)).toBe(true);
    expect(profile.kazanZone).not.toBeNull();

    // 一觉开启：A/D/F 切换为光翼/穿爪/闪枪，且平 X 第 3 段推出转轮事件
    world.tryCastSkillId(hero.id, AS.antian);
    stepFrames(world, 20);
    expect(hero.buffs.has(AS_BUFF.antian)).toBe(true);
    expect(hero.skills?.slots[1]).toBe(AS.dilieEye);
    expect(hero.skills?.slots[3]).toBe(AS.bingrenEye);
    expect(hero.skills?.slots[4]).toBe(AS.baoyanEye);
    // 平 X 三段推出波动眼·转轮
    world.tryCast(hero.id, 0);
    stepFrames(world, 7);
    world.tryCast(hero.id, 0);
    stepFrames(world, 7);
    world.tryCast(hero.id, 0);
    stepFrames(world, 10);
    expect(profile.fxEvents.some((e) => e.kind === 'antian_wheel')).toBe(true);
    // 天雷范围已增加 60% 至 768px
    expect(ASURA_NUMBERS.tianlei.reach).toBe(Math.round(ASURA_SCREEN_W * 0.8));

    // 再次触发开眼终结：解除变身、恢复原槽位、触发满屏蓝瞳开眼事件
    world.tryCastSkillId(hero.id, AS.antian);
    stepFrames(world, 10);
    expect(hero.buffs.has(AS_BUFF.antian)).toBe(false);
    expect(hero.skills?.slots[1]).toBe(AS.dilie);
    expect(profile.fxEvents.some((e) => e.kind === 'antian_finisher')).toBe(true);
  });
});
