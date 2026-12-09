/**
 * 城镇任务数据与纯规则引擎（参考 Dawnbreak quests.js）。
 *
 * 职责边界：
 * - 纯数据 + 纯函数：不 import Phaser，不访问 DOM / window / localStorage；
 * - 管理任务定义、任务状态（可接 avail / 进行中 active / 可交付 ready / 已完成 done / 未解锁 locked）、
 *   NPC 头顶任务标识（! / ?）及对话推进、奖励发放。
 */

export type QuestType = 'main' | 'side';

export type QuestStatus = 'avail' | 'active' | 'ready' | 'done' | 'locked';

/** NPC 头顶显示的标记：avail = 黄色 !，ready = 黄色 ?，active = 银灰 ?，null = 无 */
export type NpcQuestMarker = 'avail' | 'ready' | 'active' | null;

export interface QuestGoal {
  readonly type: 'talk';
  readonly npc: string;
  readonly label: string;
  readonly n: number;
}

export interface QuestRewardItem {
  readonly name: string;
  readonly count: number;
  readonly icon: string;
}

export interface QuestRewardMaterial {
  readonly id: string;
  readonly name: string;
  readonly count: number;
  readonly icon: string;
}

export interface QuestReward {
  readonly exp?: number;
  readonly gold?: number;
  readonly items?: readonly QuestRewardItem[];
  readonly materials?: readonly QuestRewardMaterial[];
}

export interface QuestTalkScript {
  readonly offer: readonly string[];
  readonly doing: readonly string[];
  readonly done: readonly string[];
  readonly accept?: string;
  readonly thanks?: string;
}

export interface QuestDef {
  readonly id: string;
  readonly type: QuestType;
  readonly name: string;
  readonly npc: string;
  readonly to: string;
  readonly pre: readonly string[];
  readonly goals: readonly QuestGoal[];
  readonly reward: QuestReward;
  readonly talk: QuestTalkScript;
}

export interface ActiveQuestProgress {
  progress: number[];
}

export interface QuestState {
  active: Record<string, ActiveQuestProgress>;
  completed: Record<string, boolean>;
  exp: number;
}

export interface QuestWalletTarget {
  gold: number;
  materials: Record<string, number>;
}

export const QUEST_LIST: readonly QuestDef[] = Object.freeze([
  {
    id: 'q_selia_linus',
    type: 'main',
    name: '铁匠林纳斯',
    npc: 'selia',
    to: 'linus',
    pre: [],
    goals: [{ type: 'talk', npc: 'linus', label: '与铁匠林纳斯交谈', n: 1 }],
    reward: {
      exp: 90,
      gold: 110,
      items: [
        { name: '新手 HP 药剂', count: 5, icon: './assets/icons/items/item_hp_s.webp' },
        { name: '新手 MP 药剂', count: 5, icon: './assets/icons/items/item_mp_s.webp' },
      ],
    },
    talk: {
      offer: [
        '欢迎来到艾尔文防线，冒险家！在正式踏入地下城之前，先去铁匠铺找林纳斯熟悉一下装备吧。',
        '铁匠林纳斯就在广场右前方的铁匠铺前，去和他打个招呼。',
      ],
      doing: ['林纳斯就在铁匠铺那儿站着呢，去和他聊聊吧。'],
      done: [
        '哦？赛丽亚让你来的？……嗯，眼神不错，是个有胆量的家伙。',
        '我是林纳斯，这里的铁匠。武器坏了就拿来修——别拿命开玩笑。',
      ],
      accept: '那就拜托你先去铁匠铺找林纳斯了，路上小心。',
      thanks: '好好保管这些补给药水，地下城里可全靠它们保命。',
    },
  },
  {
    id: 'q_linus_kiri',
    type: 'main',
    name: '千锤百炼',
    npc: 'linus',
    to: 'kiri',
    pre: ['q_selia_linus'],
    goals: [{ type: 'talk', npc: 'kiri', label: '与凯丽交谈', n: 1 }],
    reward: {
      exp: 180,
      gold: 5000,
      materials: [
        { id: 'mat_luyan', name: '炉岩碳', count: 20, icon: './assets/icons/items/item_crystal_red.webp' },
      ],
    },
    talk: {
      offer: [
        '光有一把趁手的武器还不够。想在阿拉德闯出名堂，你还得去找凯丽了解一下装备修缮与强化之道。',
        '她就在广场左前方的改造摊位旁，拿着我的口信过去找她吧。',
      ],
      doing: ['凯丽就在我的左边没多远，快去打声招呼吧。'],
      done: [
        '林纳斯那老头介绍来的？眼光还行嘛！',
        '记住，装备耐久掉了随时来找我修，想要挑战高强也可以点「强化」试试手气！',
      ],
      accept: '去吧，凯丽那姑娘脾气急，但手艺没得说。',
      thanks: '这些炉岩碳先拿着用，强化装备时少不了它。',
    },
  },
  {
    id: 'q_gsd_krent',
    type: 'side',
    name: '异次元之问',
    npc: 'gsd',
    to: 'krent',
    pre: [],
    goals: [{ type: 'talk', npc: 'krent', label: '与克伦特交谈', n: 1 }],
    reward: {
      exp: 160,
      gold: 3000,
      materials: [
        { id: 'mat_maodun', name: '矛盾的结晶体', count: 5, icon: './assets/icons/items/item_crystal.webp' },
      ],
    },
    talk: {
      offer: [
        '鬼剑士的修行不止在于剑招本身，更要看穿气息背后的异次元波动。',
        '去见见暗精灵克伦特吧，他手里掌握着红字增幅的秘密。',
      ],
      doing: ['去与暗精灵克伦特交谈，他或许能为你点拨异次元气息的奥秘。'],
      done: [
        'G.S.D 导师让你来的吗？确实，你的剑气与众不同呢。',
        '异次元的力量需要矛盾的结晶体才能驾驭。先收下这几颗当作见面礼吧。',
      ],
      accept: '心静自能通达，去见克伦特吧。',
      thanks: '想要尝试异次元红字增幅的话，随时把装备交给我。',
    },
  },
  {
    id: 'q_krent_lorien',
    type: 'side',
    name: '附魔入门',
    npc: 'krent',
    to: 'lorien',
    pre: ['q_gsd_krent'],
    goals: [{ type: 'talk', npc: 'lorien', label: '与罗莉安交谈', n: 1 }],
    reward: {
      exp: 220,
      gold: 6000,
    },
    talk: {
      offer: [
        '既然已经触及红字与异次元之力，接下来就去魔法饰品商罗莉安那里看看附魔卡片吧。',
        '她虽然嘴上不饶人，对装备附魔的门道却很精通。',
      ],
      doing: ['罗莉安就在右边的饰品摊位旁，快去和她聊聊附魔卡片的事。'],
      done: [
        '克伦特那家伙总算做了回好事，知道让你来找我！',
        '拿着这些金币去挑几张顺手的附魔卡片吧，别让我失望哦。',
      ],
      accept: '去吧，别碰翻罗莉安桌上的药水瓶就行。',
      thanks: '哼，这还差不多。记得常来看看新到的附魔卡片。',
    },
  },
]);

const QUEST_MAP: ReadonlyMap<string, QuestDef> = new Map(QUEST_LIST.map((q) => [q.id, q] as const));

export function getQuestDef(id: string): QuestDef | undefined {
  return QUEST_MAP.get(id);
}

export function createInitialQuestState(): QuestState {
  return {
    active: {},
    completed: {},
    exp: 0,
  };
}

export function goalProgress(quest: QuestDef, record: ActiveQuestProgress | undefined, index: number): number {
  const goal = quest.goals[index];
  if (!goal || !record) return 0;
  return Math.min(goal.n, Math.max(0, record.progress[index] ?? 0));
}

export function isQuestReady(quest: QuestDef, record: ActiveQuestProgress | undefined): boolean {
  if (!record) return false;
  return quest.goals.every((goal, idx) => goalProgress(quest, record, idx) >= goal.n);
}

export function questStatusOf(state: QuestState, questId: string): QuestStatus {
  const quest = QUEST_MAP.get(questId);
  if (!quest) return 'locked';
  if (state.active[questId]) return isQuestReady(quest, state.active[questId]) ? 'ready' : 'active';
  if (state.completed[questId]) return 'done';
  if (quest.pre.some((preId) => !state.completed[preId])) return 'locked';
  return 'avail';
}

const STATUS_PRIORITY: Readonly<Record<QuestStatus, number>> = {
  ready: 0,
  avail: 1,
  active: 2,
  done: 3,
  locked: 4,
};

/** 列出当前在指定 NPC 界面中可见的任务（可交付 / 可接 / 进行中），按优先级排序 */
export function questsForNpc(state: QuestState, npcId: string): readonly QuestDef[] {
  const matched: { quest: QuestDef; status: QuestStatus }[] = [];
  for (const quest of QUEST_LIST) {
    const status = questStatusOf(state, quest.id);
    if (status === 'ready' && quest.to === npcId) {
      matched.push({ quest, status });
    } else if (status === 'avail' && quest.npc === npcId) {
      matched.push({ quest, status });
    } else if (status === 'active' && (quest.npc === npcId || quest.to === npcId)) {
      matched.push({ quest, status });
    }
  }
  matched.sort((a, b) => {
    const pDiff = STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status];
    if (pDiff !== 0) return pDiff;
    if (a.quest.type !== b.quest.type) return a.quest.type === 'main' ? -1 : 1;
    return 0;
  });
  return matched.map((m) => m.quest);
}

/** 计算城镇 NPC 头顶应展示的任务角标 */
export function npcQuestMarker(state: QuestState, npcId: string): NpcQuestMarker {
  const list = questsForNpc(state, npcId);
  let hasAvail = false;
  let hasActive = false;
  for (const q of list) {
    const status = questStatusOf(state, q.id);
    if (status === 'ready') return 'ready';
    if (status === 'avail') hasAvail = true;
    else if (status === 'active') hasActive = true;
  }
  if (hasAvail) return 'avail';
  if (hasActive) return 'active';
  return null;
}

/** 进入 NPC 对话前先推进「与指定 NPC 对话」类型的激活任务 */
export function onNpcTalkQuest(state: QuestState, npcId: string): string[] {
  const advanced: string[] = [];
  for (const [id, rec] of Object.entries(state.active)) {
    const quest = QUEST_MAP.get(id);
    if (!quest) continue;
    let changed = false;
    quest.goals.forEach((goal, idx) => {
      if (goal.type === 'talk' && goal.npc === npcId && (rec.progress[idx] ?? 0) < goal.n) {
        rec.progress[idx] = goal.n;
        changed = true;
      }
    });
    if (changed) advanced.push(id);
  }
  return advanced;
}

/** 打开 NPC 对话时若存在可交付或可接取任务，自动选定直接进入任务对白 */
export function autoQuestForNpc(state: QuestState, npcId: string): { mode: 'done' | 'offer'; quest: QuestDef } | null {
  const list = questsForNpc(state, npcId);
  for (const quest of list) {
    if (questStatusOf(state, quest.id) === 'ready') return { mode: 'done', quest };
  }
  for (const quest of list) {
    if (questStatusOf(state, quest.id) === 'avail') return { mode: 'offer', quest };
  }
  return null;
}

export function acceptQuest(state: QuestState, questId: string): boolean {
  const quest = QUEST_MAP.get(questId);
  if (!quest || questStatusOf(state, questId) !== 'avail') return false;
  state.active[questId] = { progress: quest.goals.map(() => 0) };
  return true;
}

export interface CompleteQuestResult {
  ok: boolean;
  reason?: string;
  reward?: QuestReward;
  nextQuest?: QuestDef | null;
}

export function completeQuest(state: QuestState, questId: string, wallet?: QuestWalletTarget): CompleteQuestResult {
  const quest = QUEST_MAP.get(questId);
  if (!quest) return { ok: false, reason: '任务不存在' };
  if (questStatusOf(state, questId) !== 'ready') return { ok: false, reason: '任务目标尚未完成' };

  delete state.active[questId];
  state.completed[questId] = true;

  const reward = quest.reward;
  if (reward.exp) state.exp += reward.exp;
  if (wallet) {
    if (reward.gold) wallet.gold += reward.gold;
    if (reward.materials) {
      for (const mat of reward.materials) {
        wallet.materials[mat.id] = (wallet.materials[mat.id] ?? 0) + mat.count;
      }
    }
  }

  const nextQuest =
    QUEST_LIST.find(
      (q) => q.npc === quest.to && q.pre.includes(questId) && questStatusOf(state, q.id) === 'avail',
    ) ?? null;

  return { ok: true, reward, nextQuest };
}
