import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createDungeonRun } from '../sim/dungeon-run';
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
  swordmasterPoseScale,
  berserkerFrameFor,
  asuraFrameFor,
  walkFrameIndex,
  WALK_TICKS_PER_FRAME,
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
  it('技能动作按原图人体面积校准，切回待机和移动时恢复原倍率', () => {
    const idleArea = 3164;
    const bodyAreas = [2326, 2568, 2430, 2249, 1977, 1937, 2156, 1831, 2696, 2577];
    bodyAreas.forEach((area, i) => {
      const scale = swordmasterPoseScale(8 + i);
      expect(Math.abs(area * scale ** 2 / idleArea - 1)).toBeLessThan(0.02);
    });
    for (let frame = 0; frame < 8; frame++) expect(swordmasterPoseScale(frame)).toBe(1);
  });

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
    // 破军升龙击：前冲期 (4) → 挥剑上挑 (10)
    expect(swordmasterFrameFor(e, { phase: 'active', style: 'melee', skillId: 'sm_pojun', frame: 8 })).toBe(4);
    expect(swordmasterFrameFor(e, { phase: 'active', style: 'melee', skillId: 'sm_pojun', frame: 16 })).toBe(10);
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

  it('狂战士、阿修罗与四个新开放转职 4 帧待机及奔跑资源清单配置完整且路径合规', () => {
    for (const id of ['berserker', 'asura', 'soul-bender', 'ghostblade', 'launcher', 'elementalist']) {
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

  it('已开放职业 4 帧走动资源清单配置完整且路径合规', () => {
    for (const id of ['swordmaster', 'berserker', 'asura', 'soul-bender', 'ghostblade', 'launcher', 'elementalist']) {
      expect(hasHeroWalkArt(id)).toBe(true);
      expect(heroWalkSheetKey(id)).toBe(`actor:${id}-walk`);
      expect(heroWalkSheetPath(id)).toBe(`./assets/actors/${id}-walk.png`);
    }
    expect(hasHeroWalkArt('unknown')).toBe(false);
  });

  it('走动步频与三职业走/跑帧映射正确区分步态', () => {
    expect(WALK_TICKS_PER_FRAME).toBe(7);
    expect([0, 7, 14, 21, 28].map(walkFrameIndex)).toEqual([0, 1, 2, 3, 0]);
    const moving = entity({ state: 'move', stateTicks: 7 });
    expect(berserkerFrameFor(moving, undefined, 'walk')).toBe(5);
    expect(berserkerFrameFor(moving, undefined, 'run')).toBe(5);
    expect(asuraFrameFor(entity({ state: 'move', stateTicks: 5 }), undefined, 'walk')).toBe(4);
    expect(asuraFrameFor(entity({ state: 'move', stateTicks: 5 }), undefined, 'run')).toBe(5);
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

  it('幽灵列车每间房预加载独立的背景和地面，车头只出现在最后', () => {
    const stages = stageThemesForDungeon('ghost-train');
    const rooms = createDungeonRun('ghost-train').rooms;
    expect(stages).toHaveLength(rooms.length);
    const textures = new Set<string>();
    for (const [i, { id }] of stages.entries()) {
      expect(themeForDungeonRoom('ghost-train', i).id).toBe(id);
      expect(hasStageArt(id)).toBe(true);
      for (const path of [stageBackdropPath(id), stageFloorPath(id)]) {
        const data = readFileSync('public/' + path);
        textures.add(createHash('sha256').update(data).digest('hex'));
      }
      expect(stageBackdropPath(id)).toBe(`./assets/stages/${id}/backdrop.png`);
      expect(stageFloorPath(id)).toBe(`./assets/stages/${id}/floor.png`);
    }
    expect(themeForDungeonRoom('ghost-train', 0).id).toBe('ghost-train');
    expect(themeForDungeonRoom('ghost-train', 1).id).toBe('ghost-train-2');
    for (let i = 2; i < 6; i++) expect(themeForDungeonRoom('ghost-train', i).id).not.toBe('ghost-train-3');
    expect(themeForDungeonRoom('ghost-train', 6).id).toBe('ghost-train-3');
    expect(textures.size).toBe(rooms.length * 2);
  });

  it('海贼列车六间均有独立背景和地面', () => {
    const stages = stageThemesForDungeon('pirates-train');
    expect(stages).toHaveLength(6);
    const hashes = new Set<string>();
    stages.forEach(({ id }, i) => {
      expect(themeForDungeonRoom('pirates-train', i).id).toBe(id);
      expect(hasStageArt(id)).toBe(true);
      for (const path of [stageBackdropPath(id), stageFloorPath(id)]) {
        hashes.add(createHash('sha256').update(readFileSync('public/' + path)).digest('hex'));
      }
    });
    expect(hashes.size).toBe(12);
  });
});

it('痛苦之村七间背景和地面独立，预载顺序与实战一致', () => {
  const stages = stageThemesForDungeon('painful-village');
  const hashes = new Set<string>();
  expect(stages).toHaveLength(7);
  stages.forEach(({ id }, index) => {
    expect(themeForDungeonRoom('painful-village', index).id).toBe(id);
    expect(hasStageArt(id)).toBe(true);
    for (const path of [stageBackdropPath(id), stageFloorPath(id)]) {
      hashes.add(createHash('sha256').update(readFileSync('public/' + path)).digest('hex'));
    }
  });
  expect(hashes.size).toBe(14);
});
