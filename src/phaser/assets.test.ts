import { describe, expect, it } from 'vitest';
import { PREVIEW_DESIGNS } from '../data/characters/preview-designs';
import {
  ROSTER_MOTION_ART_IDS,
  TOWN_PORTAL_KEY,
  gateTheme,
  baseSkillId,
  hasHeroIdleArt,
  hasHeroMoveArt,
  hasHeroWalkArt,
  hasNpcArt,
  hasRosterMotionArt,
  hasStageArt,
  heroIdleSheetKey,
  heroIdleSheetPath,
  heroMoveSheetKey,
  heroMoveSheetPath,
  heroWalkSheetKey,
  heroWalkSheetPath,
  npcSheetKey,
  npcSheetPath,
  stageBackdropPath,
  stageFloorPath,
  swordmasterFrameFor,
} from './assets';
import { stageThemesForDungeon, themeForDungeonRoom } from './pixel/themes';
import { createEntity, type CombatEntity } from '../sim/core/entity';

function entity(partial: Partial<CombatEntity> = {}): CombatEntity {
  return {
    ...createEntity(1, { kind: 'player', name: '剑魂', pos: { x: 100, y: 70, z: 0 } }),
    state: 'skill',
    stateTicks: 10,
    ...partial,
  };
}

describe('swordmaster assets · 武器后缀剥离与多段动作帧映射', () => {
  it('baseSkillId 正确剥离 @weapon 后缀', () => {
    expect(baseSkillId('sm_jianwu@light')).toBe('sm_jianwu');
    expect(baseSkillId('sm_badao@greatsword')).toBe('sm_badao');
    expect(baseSkillId('sm_uppercut')).toBe('sm_uppercut');
  });

  it('普攻四段各自映射到不同有效帧', () => {
    const e = entity({ state: 'attack' });
    expect(swordmasterFrameFor(e, { phase: 'active', style: 'melee', skillId: 'sm_basic_1', frame: 6 })).toBe(9);
    expect(swordmasterFrameFor(e, { phase: 'active', style: 'melee', skillId: 'sm_basic_2', frame: 6 })).toBe(10);
    expect(swordmasterFrameFor(e, { phase: 'active', style: 'melee', skillId: 'sm_basic_3', frame: 6 })).toBe(13);
    expect(swordmasterFrameFor(e, { phase: 'active', style: 'melee', skillId: 'sm_basic_4', frame: 6 })).toBe(14);
  });

  it('带 @light 后缀的武器变体不再回退到默认平砍帧', () => {
    const e = entity({ state: 'skill' });
    expect(swordmasterFrameFor(e, { phase: 'active', style: 'melee', skillId: 'sm_badao@light', frame: 12 })).toBe(14);
    expect(swordmasterFrameFor(e, { phase: 'active', style: 'melee', skillId: 'sm_dabadao@light', frame: 14 })).toBe(14);
    expect(swordmasterFrameFor(e, { phase: 'active', style: 'melee', skillId: 'sm_liantu@light', frame: 8 })).toBe(13);
    expect(swordmasterFrameFor(e, { phase: 'active', style: 'melee', skillId: 'sm_triple@light', frame: 10 })).toBe(12);
  });

  it('多阶段技能按 cast.frame 正确切换动作段', () => {
    const e = entity({ state: 'skill' });
    // 破军升龙击：前段突刺 (13) → 后段上挑 (12)
    expect(swordmasterFrameFor(e, { phase: 'active', style: 'melee', skillId: 'sm_pojun', frame: 8 })).toBe(13);
    expect(swordmasterFrameFor(e, { phase: 'active', style: 'melee', skillId: 'sm_pojun', frame: 16 })).toBe(12);
    // 猛龙断空斩：前段突进交替 → 末段上挑 (12)
    expect(swordmasterFrameFor(e, { phase: 'active', style: 'melee', skillId: 'sm_menglong@light', frame: 10 })).toBe(14);
    expect(swordmasterFrameFor(e, { phase: 'active', style: 'melee', skillId: 'sm_menglong@light', frame: 50 })).toBe(12);
    // 幻影剑舞：有效期间高频切帧
    const f1 = swordmasterFrameFor(e, { phase: 'active', style: 'cast', skillId: 'sm_jianwu@light', frame: 12 });
    const f2 = swordmasterFrameFor(e, { phase: 'active', style: 'cast', skillId: 'sm_jianwu@light', frame: 15 });
    expect(f1).not.toBe(f2);
    // 暴风式：起手施法 (15) → 乱舞 → 末段上挑 (12)
    expect(swordmasterFrameFor(e, { phase: 'startup', style: 'cast', skillId: 'sm_baofeng', frame: 4 })).toBe(15);
    expect(swordmasterFrameFor(e, { phase: 'recovery', style: 'cast', skillId: 'sm_baofeng', frame: 160 })).toBe(12);
    // 流星落：起跳 (16) → 空中掷剑 (15) → 下劈 (13)
    expect(swordmasterFrameFor(e, { phase: 'startup', style: 'cast', skillId: 'sm_liuxing', frame: 6 })).toBe(16);
    expect(swordmasterFrameFor(e, { phase: 'recovery', style: 'cast', skillId: 'sm_liuxing', frame: 40 })).toBe(15);
    expect(swordmasterFrameFor(e, { phase: 'recovery', style: 'cast', skillId: 'sm_liuxing', frame: 156 })).toBe(13);
  });

  it('城镇 NPC 资源清单配置完整且路径合规', () => {
    for (const id of ['selia', 'kiri', 'krent', 'linus', 'gsd', 'lorien', 'daphne', 'grandis']) {
      expect(hasNpcArt(id)).toBe(true);
      expect(npcSheetKey(id)).toBe(`actor:npc-${id}`);
      expect(npcSheetPath(id)).toBe(`./assets/actors/npc-${id}.png`);
    }
    expect(hasNpcArt('unknown')).toBe(false);
  });

  it('狂战士与阿修罗 4 帧待机及奔跑资源清单配置完整且路径合规', () => {
    for (const id of ['berserker', 'asura']) {
      expect(hasHeroIdleArt(id)).toBe(true);
      expect(heroIdleSheetKey(id)).toBe(`actor:${id}-idle`);
      expect(heroIdleSheetPath(id)).toBe(`./assets/actors/${id}-idle.png`);
      expect(hasHeroMoveArt(id)).toBe(true);
      expect(heroMoveSheetKey(id)).toBe(`actor:${id}-move`);
      expect(heroMoveSheetPath(id)).toBe(`./assets/actors/${id}-move.png`);
    }
    expect(hasHeroIdleArt('swordmaster')).toBe(false);
    expect(hasHeroMoveArt('swordmaster')).toBe(false);
  });

  it('三职业 4 帧走动资源清单配置完整且路径合规', () => {
    for (const id of ['swordmaster', 'berserker', 'asura']) {
      expect(hasHeroWalkArt(id)).toBe(true);
      expect(heroWalkSheetKey(id)).toBe(`actor:${id}-walk`);
      expect(heroWalkSheetPath(id)).toBe(`./assets/actors/${id}-walk.png`);
    }
    expect(hasHeroWalkArt('unknown')).toBe(false);
  });

  it('城镇传送阵像素资源键与相对路径配置正确', () => {
    expect(TOWN_PORTAL_KEY).toBe('artstage:portal:town');
    for (const variant of ['azure', 'solar', 'lunar']) {
      expect(gateTheme('?gate=' + variant).path).toBe('./assets/stages/town/gate-' + variant + '.png');
    }
    expect(gateTheme('?gate=unknown')).toEqual(gateTheme(''));
    expect(gateTheme('')).toEqual(gateTheme('?gate=lunar'));
  });

  it('已完成站立/行走/跑动动作图集的新职业清单与预览设计注册表一致', () => {
    expect(ROSTER_MOTION_ART_IDS).toHaveLength(30);
    expect(ROSTER_MOTION_ART_IDS).toContain('fighter-female');
    expect([...ROSTER_MOTION_ART_IDS].sort()).toEqual(Object.keys(PREVIEW_DESIGNS).sort());
    for (const id of ROSTER_MOTION_ART_IDS) {
      expect(hasRosterMotionArt(id)).toBe(true);
    }
    expect(hasRosterMotionArt('unknown')).toBe(false);
  });

  it('幽灵列车 3 段车厢各自映射到独立的舞台主题与贴图路径', () => {
    for (const id of ['ghost-train', 'ghost-train-2', 'ghost-train-3']) {
      expect(hasStageArt(id)).toBe(true);
      expect(stageBackdropPath(id)).toBe(`./assets/stages/${id}/backdrop.png`);
      expect(stageFloorPath(id)).toBe(`./assets/stages/${id}/floor.png`);
    }
    expect(themeForDungeonRoom('ghost-train', 0).id).toBe('ghost-train');
    expect(themeForDungeonRoom('ghost-train', 1).id).toBe('ghost-train-2');
    expect(themeForDungeonRoom('ghost-train', 2).id).toBe('ghost-train-3');
    expect(stageThemesForDungeon('ghost-train').map((t) => t.id)).toEqual(['ghost-train', 'ghost-train-2', 'ghost-train-3']);
    expect(themeForDungeonRoom('pirates-train', 1).id).toBe('pirates-train');
    expect(stageThemesForDungeon('pirates-train').map((t) => t.id)).toEqual(['pirates-train']);
  });
});
