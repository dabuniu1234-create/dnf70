import { describe, expect, it } from 'vitest';
import {
  QUEST_LIST,
  acceptQuest,
  autoQuestForNpc,
  completeQuest,
  createInitialQuestState,
  npcQuestMarker,
  onNpcTalkQuest,
  questStatusOf,
  questsForNpc,
} from './quests';

describe('城镇任务数据与状态机', () => {
  it('初始状态：赛丽亚与 G.S.D 头顶均有可接任务叹号，后续任务锁定', () => {
    const state = createInitialQuestState();
    expect(npcQuestMarker(state, 'selia')).toBe('avail');
    expect(npcQuestMarker(state, 'gsd')).toBe('avail');
    expect(npcQuestMarker(state, 'linus')).toBeNull();
    expect(questStatusOf(state, 'q_linus_kiri')).toBe('locked');
    expect(autoQuestForNpc(state, 'selia')).toMatchObject({ mode: 'offer', quest: { id: 'q_selia_linus' } });
  });

  it('接取 → 与林纳斯对话推进 → 可交付问号 → 交付发放奖励并解锁后续主线', () => {
    const state = createInitialQuestState();
    const wallet = { gold: 1000, materials: {} as Record<string, number> };

    expect(acceptQuest(state, 'q_selia_linus')).toBe(true);
    expect(acceptQuest(state, 'q_selia_linus')).toBe(false);
    expect(questStatusOf(state, 'q_selia_linus')).toBe('active');
    expect(npcQuestMarker(state, 'linus')).toBe('active');

    // 在林纳斯处对话推进 talk 目标
    const advanced = onNpcTalkQuest(state, 'linus');
    expect(advanced).toEqual(['q_selia_linus']);
    expect(questStatusOf(state, 'q_selia_linus')).toBe('ready');
    expect(npcQuestMarker(state, 'linus')).toBe('ready');
    expect(autoQuestForNpc(state, 'linus')).toMatchObject({ mode: 'done', quest: { id: 'q_selia_linus' } });

    const done = completeQuest(state, 'q_selia_linus', wallet);
    expect(done.ok).toBe(true);
    expect(wallet.gold).toBe(1110);
    expect(state.exp).toBe(90);
    expect(done.nextQuest?.id).toBe('q_linus_kiri');
    expect(questStatusOf(state, 'q_linus_kiri')).toBe('avail');
    expect(npcQuestMarker(state, 'linus')).toBe('avail');
  });

  it('支线任务与材料奖励可正确发放至背包钱包', () => {
    const state = createInitialQuestState();
    const wallet = { gold: 0, materials: {} as Record<string, number> };

    expect(acceptQuest(state, 'q_gsd_krent')).toBe(true);
    onNpcTalkQuest(state, 'krent');
    expect(questsForNpc(state, 'krent').map((q) => q.id)).toContain('q_gsd_krent');

    const res = completeQuest(state, 'q_gsd_krent', wallet);
    expect(res.ok).toBe(true);
    expect(wallet.gold).toBe(3000);
    expect(wallet.materials.mat_maodun).toBe(5);
    expect(res.nextQuest?.id).toBe('q_krent_lorien');
    expect(QUEST_LIST.length).toBeGreaterThanOrEqual(4);
  });
});
