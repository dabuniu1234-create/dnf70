/**
 * 异常状态（纯函数）与 buff 表口径：五种异常 ↔ ail_<status>、概率判定、持续伤害 / 控制时长。
 */

import { describe, expect, it } from 'vitest';
import { STATUS_BUFFS } from '../../data/monsters/statuses';
import { createRng } from '../rng';
import { STATUS_BUFF_IDS, STATUS_IDS, STATUS_NAMES, applyAilments, rollAilments, statusOfBuffId } from './status';

describe('异常状态 · 纯函数', () => {
  it('五种异常（灼烧 / 冰冻 / 减速 / 流血 / 中毒）↔ ail_<status> 一一对应，都在 buff 表里', () => {
    expect(STATUS_IDS).toEqual(['burn', 'freeze', 'slow', 'bleed', 'poison']);
    expect(STATUS_NAMES).toEqual({ burn: '灼烧', freeze: '冰冻', slow: '减速', bleed: '流血', poison: '中毒' });
    for (const status of STATUS_IDS) {
      expect(STATUS_BUFF_IDS[status]).toBe(`ail_${status}`);
      expect(statusOfBuffId(`ail_${status}`)).toBe(status);
      expect(STATUS_BUFFS.some((buff) => buff.id === `ail_${status}`), status).toBe(true);
    }
    expect(statusOfBuffId('sm_bleed')).toBeUndefined();
    expect(statusOfBuffId('nope')).toBeUndefined();
    expect(statusOfBuffId('ail')).toBeUndefined();
  });

  it('rollAilments：概率 0 永不、1 必中，每种独立判定，结果按固定顺序', () => {
    const rng = createRng(1);
    expect(rollAilments({}, rng)).toEqual([]);
    expect(rollAilments({ bleed: 0, poison: 0, burn: 0 }, rng)).toEqual([]);
    expect(rollAilments({ bleed: 1 }, rng)).toEqual(['bleed']);
    expect(rollAilments({ poison: 1, bleed: 1 }, rng)).toEqual(['bleed', 'poison']);
    expect(rollAilments({ burn: 1, freeze: 1, slow: 1, bleed: 1, poison: 1 }, rng)).toEqual(['burn', 'freeze', 'slow', 'bleed', 'poison']);
  });

  it('buff 表口径（※ 设计值）：灼烧 6×400、流血 10×350、中毒 12×220 的持续伤害；冰冻 1.5s 控制；减速 −50% 移速', () => {
    const def = (id: string) => {
      const buff = STATUS_BUFFS.find((entry) => entry.id === id);
      if (!buff) throw new Error(`buff 表缺少 ${id}`);
      return buff;
    };
    const ticksOf = (id: string): number => def(id).durationTicks / (def(id).dotIntervalTicks ?? 0);
    expect(ticksOf('ail_burn')).toBe(6);
    expect(def('ail_burn').dotDamage).toBe(400);
    expect(ticksOf('ail_bleed')).toBe(10);
    expect(def('ail_bleed').dotDamage).toBe(350);
    expect(ticksOf('ail_poison')).toBe(12);
    expect(def('ail_poison').dotDamage).toBe(220);
    expect(def('ail_poison').effects.speedPct).toBe(-10);
    expect(def('ail_freeze').effects.stun).toBe(true);
    expect(def('ail_freeze').durationTicks).toBe(90);
    expect(def('ail_freeze').dotDamage).toBeUndefined();
    expect(def('ail_slow').effects.speedPct).toBe(-50);
    expect(def('ail_slow').durationTicks).toBe(300);
    for (const status of STATUS_IDS) {
      const buff = def(`ail_${status}`);
      expect(buff.maxStacks, status).toBe(1);
      expect(buff.stackMode, status).toBe('refresh');
      expect(buff.source, status).toContain('※');
    }
  });

  it('applyAilments：按抗性逐项掷骰——被抗住的不上 buff；没抗住的走 CombatWorld.applyBuff', async () => {
    const { CombatWorld } = await import('../combat/combat');
    const { SkillRuntime } = await import('../combat/skills');
    const { resolveTuning, defaultTuningValues } = await import('../tuning');
    const world = new CombatWorld({ tuning: resolveTuning(defaultTuningValues()), rng: createRng(1), skills: new Map(), buffs: STATUS_BUFFS });
    const hero = world.spawn({ kind: 'player', name: '英雄', pos: { x: 0, y: 0 }, stats: { hp: 1000, maxHp: 1000 }, skills: new SkillRuntime() });
    const monster = world.spawn({ kind: 'enemy', name: '怪', pos: { x: 0, y: 0 }, stats: { hp: 1000, maxHp: 1000 }, skills: new SkillRuntime() });
    const half = applyAilments(world, monster, hero, ['burn', 'freeze', 'slow', 'bleed', 'poison'], { freeze: 1, poison: 1 }, createRng(1));
    expect(half.applied).toEqual(['burn', 'slow', 'bleed']);
    expect(half.resisted).toEqual(['freeze', 'poison']);
    for (const status of half.applied) expect(monster.buffs.has(STATUS_BUFF_IDS[status]), status).toBe(true);
    expect(monster.buffs.has('ail_freeze')).toBe(false);
    expect(monster.buffs.has('ail_poison')).toBe(false);
    // 表里没有的 buff id：不上（applyBuff 查不到定义返回 0）
    const none = applyAilments(world, hero, monster, ['burn'], undefined, createRng(1));
    expect(none.applied).toEqual(['burn']);
  });
});
