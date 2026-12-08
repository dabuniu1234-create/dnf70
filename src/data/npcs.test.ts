import { describe, expect, it } from 'vitest';
import { TOWN_NPCS } from '../ui/flow-data';
import { NPC_DIALOGUES, NPC_DIALOGUE_LIST, NPC_GENERIC_KINDS, NPC_OPTION_KINDS, getNpcDialogue, isNpcDialogueId, isNpcOptionKind } from './npcs';

/**
 * NPC 对话数据 · npc-dialogue-spec §2：
 * 8 位 NPC 与 TOWN_NPCS 一一对应，都有开场白 / 选项 / 站街台词；选项 kind 合法，专属在前、通用三项（出售 / 购买 / 离开）在后。
 * 2026-12-08 增幅重做（amplify-rework-spec §3）：「强化」「扭曲红字」kind 已删，凯丽改为收费修理。
 */

const NPC_IDS = ['selia', 'kiri', 'krent', 'linus', 'gsd', 'lorien', 'daphne', 'grandis'];

/** 规格 §2.2 各 NPC 的专属选项 kind（顺序即表内顺序；凯丽的「装备强化」已删，改为收费修理——amplify-rework-spec §3） */
const SPECIAL_KINDS: Readonly<Record<string, readonly string[]>> = {
  selia: ['repair', 'shop'],
  kiri: ['repair'],
  krent: ['amplify', 'assignRed'],
  linus: ['disassemble', 'repair'],
  gsd: ['skillWindow', 'training'],
  lorien: ['enchant', 'shop'],
  daphne: ['none'],
  grandis: ['materials', 'materials'],
};

describe('NPC 对话数据（npc-dialogue-spec §2）', () => {
  it('8 位 NPC，id 与 TOWN_NPCS 一一对应且顺序一致；getNpcDialogue 查得到 / 查不到', () => {
    expect(NPC_DIALOGUE_LIST.map((d) => d.id)).toEqual(NPC_IDS);
    expect(NPC_DIALOGUE_LIST.map((d) => d.id)).toEqual(TOWN_NPCS.map((n) => n.id));
    expect(Object.keys(NPC_DIALOGUES)).toEqual(NPC_IDS);
    expect(NPC_DIALOGUES.selia).toBe(getNpcDialogue('selia'));
    expect(getNpcDialogue('nope')).toBeUndefined();
    expect(isNpcDialogueId('kiri')).toBe(true);
    expect(isNpcDialogueId('nope')).toBe(false);
    expect(isNpcDialogueId(42)).toBe(false);
  });

  it('每位：2–3 句非空开场白、带 source（S86 + ※）、选项 ≥ 4 项（专属 + 通用三项）', () => {
    for (const dialogue of NPC_DIALOGUE_LIST) {
      expect(dialogue.openingLines.length, dialogue.id).toBeGreaterThanOrEqual(2);
      expect(dialogue.openingLines.length, dialogue.id).toBeLessThanOrEqual(3);
      for (const line of dialogue.openingLines) expect(line.trim().length, `${dialogue.id} 开场白`).toBeGreaterThan(0);
      expect(new Set(dialogue.openingLines).size, dialogue.id).toBe(dialogue.openingLines.length);
      expect(dialogue.source, dialogue.id).toContain('S86');
      expect(dialogue.source, dialogue.id).toContain('※');
      expect(dialogue.options.length, dialogue.id).toBeGreaterThanOrEqual(4);
      for (const opt of dialogue.options) {
        expect(opt.label.trim().length, `${dialogue.id}:${opt.kind}`).toBeGreaterThan(0);
        if (opt.hint !== undefined) expect(opt.hint.trim().length, `${dialogue.id}:${opt.kind} hint`).toBeGreaterThan(0);
      }
    }
  });

  it('选项 kind 全部合法（规格 §3 枚举 + leave / enchant）', () => {
    expect(isNpcOptionKind('sell')).toBe(true);
    expect(isNpcOptionKind('leave')).toBe(true);
    expect(isNpcOptionKind('enchant')).toBe(true);
    expect(isNpcOptionKind('Sell')).toBe(false);
    expect(isNpcOptionKind(undefined)).toBe(false);
    expect(new Set(NPC_OPTION_KINDS).size).toBe(NPC_OPTION_KINDS.length);
    for (const dialogue of NPC_DIALOGUE_LIST) for (const opt of dialogue.options) expect(isNpcOptionKind(opt.kind), `${dialogue.id}:${opt.kind}`).toBe(true);
  });

  it('专属选项在前、通用三项（出售装备 / 购买装备 / 离开）在后且离开永远最后；专属 kind 与 §2.2 一致', () => {
    for (const dialogue of NPC_DIALOGUE_LIST) {
      const kinds = dialogue.options.map((o) => o.kind);
      const generic = kinds.slice(-NPC_GENERIC_KINDS.length);
      expect(generic, dialogue.id).toEqual([...NPC_GENERIC_KINDS]);
      expect(kinds.at(-1), dialogue.id).toBe('leave');
      const special = kinds.slice(0, -NPC_GENERIC_KINDS.length);
      expect(special, dialogue.id).toEqual([...SPECIAL_KINDS[dialogue.id]!]);
      for (const kind of special) expect(NPC_GENERIC_KINDS, `${dialogue.id} 专属里不该有通用项 ${kind}`).not.toContain(kind);
      // 通用三项的文案固定
      expect(dialogue.options.at(-3)?.label, dialogue.id).toBe('出售装备');
      expect(dialogue.options.at(-2)?.label, dialogue.id).toBe('购买装备');
      expect(dialogue.options.at(-1)?.label, dialogue.id).toBe('离开');
    }
  });

  it('增幅重做（amplify-rework-spec §3）：强化 / 扭曲红字 kind 已删、没有 NPC 再接强化；凯丽 = 修理 + 通用三项；增幅只在克伦特', () => {
    expect(isNpcOptionKind('enhance')).toBe(false);
    expect(isNpcOptionKind('twistRed')).toBe(false);
    const removed = ['enhance', 'twistRed'];
    for (const dialogue of NPC_DIALOGUE_LIST) expect(dialogue.options.some((opt) => removed.includes(opt.kind as string)), dialogue.id).toBe(false);
    const kiri = getNpcDialogue('kiri')!;
    expect(kiri.options.map((opt) => opt.kind)).toEqual(['repair', 'sell', 'buy', 'leave']);
    expect(kiri.options[0]).toMatchObject({ label: '修理装备' });
    for (const dialogue of NPC_DIALOGUE_LIST) expect(dialogue.options.some((opt) => opt.kind === 'amplify'), dialogue.id).toBe(dialogue.id === 'krent');
  });

  it('站街台词 barks：8 位都有 ≥ 3 句非空且不重复（§1）', () => {
    for (const npc of TOWN_NPCS) {
      expect(npc.barks.length, npc.id).toBeGreaterThanOrEqual(3);
      for (const bark of npc.barks) expect(bark.trim().length, `${npc.id} bark`).toBeGreaterThan(0);
      expect(new Set(npc.barks).size, npc.id).toBe(npc.barks.length);
    }
    // 凯丽改为装备修理商（强化下线）：台词换成修理 / 卖装备口吻
    expect(TOWN_NPCS.find((n) => n.id === 'kiri')).toMatchObject({ role: '装备修理商', service: 'repair' });
    expect(TOWN_NPCS.find((n) => n.id === 'kiri')?.barks).toContain('装备红了？拿来！');
    expect(TOWN_NPCS.find((n) => n.id === 'krent')?.barks).toContain('增幅便宜啦～');
  });

  it('达芙妮一期占位：唯一专属选项是 none 且提示「徽章系统即将开放」', () => {
    const daphne = getNpcDialogue('daphne')!;
    const special = daphne.options.filter((o) => !NPC_GENERIC_KINDS.includes(o.kind));
    expect(special).toHaveLength(1);
    expect(special[0]).toMatchObject({ kind: 'none', hint: '徽章系统即将开放' });
  });
});
