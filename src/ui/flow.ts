/**
 * 流程控制器：标题 → 选角 → 城镇 → 战斗（HUD / 暂停 / 键盘设置 / 结算）→ 回城。
 *
 * 职责边界：
 * - 只管 DOM 覆盖层里的「页面」与流程会话状态（当前角色 / 疲劳 / 上局结果），不含游戏规则；
 * - 不 import phaser：切场景通过 SceneDriver（表现层场景在 create() 里 attach）；
 * - 战斗场景通过 bindGame() 挂钩：Esc → requestPause()（场景自行 pause），HUD 刷新 → setTick()，
 *   通关 / 死亡由 run-stats 订阅规则事件判定，结算面板的数据全部来自统计与评分函数；
 * - 键位表按角色存在 keybindStore；t19 起键位 / 技能槽与背包 / 疲劳 / 通关记录一起进版本化存档（SaveStore，src/ui/storage.ts），
 *   keybindsFor() 给页面提示与战斗场景（输入映射 / HUD 角标）同一份引用，改键后缓存失效、下一次调用拿到新表；
 * - 存档写入时机（main-design §7.3）：任何改动后由 SaveStore 标脏，切页 / 关面板 / 进本 / 结算 / 每 3 秒 / 关闭页面时写盘
 *   （先备份后写主档）；主档损坏或来自更新版本时 flow.saveNotice 给出提示且不覆盖原档（persistent = false）；
 * - t13 面板：背包 / 装备栏（I）、技能窗口（K）、状态窗口 / 选图（M）、武器图鉴（J）在战斗与城镇都能开；战斗中不暂停（DNF 口径），
 *   键盘动作由战斗场景转发到 session.requestPanel()；面板开着时 Esc / 菜单键 = 先关面板。背包按角色存在存档里
 *   （第一次取用时发一套演示配装作为新角色的初始装备，之后退出重进不丢）。
 * - NPC 对话（NpcDialogScreen）：openNpcDialog(id) 由表现层 Space 走近 NPC / 点击 NPC 调用，NPC 对话期间表现层不响应按键；
 *   对话里的出售 / 购买 / 强化 / 增幅等直接改 bagFor(characterId)，强化 / 增幅的随机用流程持有的带种子 townRng。
 */

import { resolveAppearance, type ResolvedAppearance } from '../data/appearance';
import { createInitialWardrobeState, type CashWardrobeState } from '../data/cash-shop';
import { getCharacter, isBaseProfessionId, isCharacterId, type CharacterId } from '../data/characters';
import { modelIdFor, PROFESSIONS } from '../data/characters/careers';
import { NEW_CHARACTER_GOLD, NEW_CHARACTER_LEVEL } from '../data/characters/creation';
import { createInitialQuestState, npcQuestMarker, type NpcQuestMarker, type QuestState } from '../data/quests';
import { EQUIPMENT_REGISTRY, MATERIAL } from '../data/equipment';
import type { SkillSlots } from '../sim/combat/skills';
import type { EquippedPlusChange, EquipmentBag } from '../sim/equipment';
import type { SimEventBus } from '../sim/events';
import type { Keybinds } from '../sim/keybinds';
import { createRng, type Rng } from '../sim/rng';
import { LEVEL_CAP } from '../sim/stats/types';
import { MAX_CHARACTERS, spendFatigue, type CharacterSave } from '../save';
import { setScreenShakeEnabled } from '../phaser/screen-shake';
import { bgm } from './bgm';
import type { BgmContext } from './bgm-config';
import { el, getUiRoot } from './dom';
import { DEFAULT_CHARACTER_ID, FLOW_SCENE, getDungeonEntry, launchFor, listDungeonEntries, MAX_FATIGUE, prepareClearRewards, scoreRun, TRAINING_ENTRY, type DungeonEntry, type FlowSceneKey, type GameLaunch } from './flow-data';
import { createStarterBag, createEpic12Bag } from './inventory-data';
import { createKeybindStore, KEYBIND_STORAGE_KEY, type KeybindStore } from './keybind-store';
import {
  downloadPersonalPresetJson,
  fetchLocalPersonalPreset,
  getPersonalPresetEntry,
  loadPersonalPresetFile,
  mergePersonalPresetFile,
  parsePersonalPresetJson,
  pickPersonalPresetFile,
  savePersonalPresetEntry,
  type PersonalPresetFile,
} from './personal-preset';
import type { CurrentRun, RoomState } from './map-window-data';
import { createRunTracker, type RunStats } from './run-stats';
import { showCashShopScreen } from './screens/CashShopScreen';
import { showCharacterScreen, type CareerDraft, type CharacterChoice } from './screens/CharacterScreen';
import { showCharacterRosterScreen } from './screens/CharacterRosterScreen';
import { showCharacterStatusScreen } from './screens/CharacterStatusScreen';
import { showEnhanceScreen } from './screens/EnhanceScreen';
import { showInventoryScreen } from './screens/InventoryScreen';
import { showKeybindScreen } from './screens/KeybindScreen';
import { showMapWindowScreen } from './screens/MapWindowScreen';
import { showPauseScreen } from './screens/PauseScreen';
import { showResultScreen, type RunOutcome, type RunResult } from './screens/ResultScreen';
import type { ScreenHandle } from './screens/screen';
import { showSkillWindowScreen } from './screens/SkillWindowScreen';
import { createInitialSkillTree, isSkillAutoFireEnabled, skillCatalogFor, syncSkillTreeLevel, type SkillTreeState } from './skill-tree-data';
import { showTitleScreen, type TitleAction } from './screens/TitleScreen';
import { showTownScreen, type TownScreenHandle } from './screens/TownScreen';
import { showWeaponCodexScreen } from './screens/WeaponCodexScreen';
import { SaveStore, browserStorage, type CharacterProgress } from './storage';
import type { TouchHandlers } from './touch';
import { defaultSlotsFor } from './skill-window-data';

export type FlowScreen = 'boot' | 'title' | 'select' | 'create' | 'town' | 'game' | 'pause' | 'keybinds' | 'result';

/** 小地图房间状态（HUD 与状态窗口共用；副本框架 setRoom 推进） */
export type { RoomState };

/** 战斗 / 城镇里可开的面板：背包 / 技能窗口 / 状态窗口 / 武器图鉴 / 强化 / 商城（动作名与 src/sim/input 一致） */
type GamePanelKind = 'inventory' | 'skillPanel' | 'map' | 'codex' | 'cashShop';
export type PanelKind = GamePanelKind | 'character' | 'settings' | 'enhance';

/** 表现层提供给流程的切场景能力（场景 create() 里 attach）；data 必须是可 JSON 化的普通对象 */
export interface SceneDriver {
  townMovement?: TouchHandlers;
  start(key: FlowSceneKey, data?: object): void;
  prepareSelect?(ready: () => void): void;
  setMenuMode?(mode: 'title' | 'select', id?: CharacterId): void;
  previewCharacter?(id: CharacterId): void;
}

/** 战斗场景提供给流程的控制（暂停 / 恢复 / 重开 / 回城 / 回标题） */
export interface GameControls {
  pause(): void;
  resume(): void;
  restart(): void;
  toTown(): void;
  toTitle(): void;
}

export interface GameHost {
  events: SimEventBus;
  heroId: number;
  launch: GameLaunch;
  /** 当前技能栏（技能窗口预览用；下标 0 普攻 … 13 指令） */
  slots: SkillSlots;
  controls: GameControls;
}

export interface GameSession {
  readonly launch: GameLaunch;
  readonly stats: RunStats;
  /** 小地图（副本框架 setRoom 更新；stub 只有一间） */
  readonly rooms: readonly RoomState[];
  /** 当前房间下标 / 目标文案（HUD 读；setRoom 更新） */
  roomIndex: number;
  objective: string;
  /** 当前技能栏（技能窗口读） */
  readonly slots: SkillSlots;
  /** HUD 每次刷新调用：告知世界当前 tick（用时 / 连击间隔） */
  setTick(tick: number): void;
  /** Esc：暂停场景并弹出菜单（面板开着时 = 先关面板） */
  requestPause(): void;
  /** I / K / M / J：开 / 关背包、技能窗口、状态窗口、武器图鉴（战斗不暂停；再按一次或 Esc 关闭） */
  requestPanel(kind: GamePanelKind): void;
  /** 关卡推进（副本框架用）：更新小地图与目标文案（isBoss 用于切换领主 BGM） */
  setRoom(index: number, rooms: readonly RoomState[], objective?: string, isBoss?: boolean): void;
  /** 通关地下城 */
  requestClear(): void;
  dispose(): void;
}

export interface FlowState {
  screen: FlowScreen;
  characterId: CharacterId;
  characterName: string;
  /** 剩余疲劳（进本扣，一期只显示不拦截） */
  fatigue: number;
  lastResult: RunResult | null;
}

export const GAME_TITLE = '地下城与勇士 70级版';

/** 角色转职最低等级要求（Lv.15 基础职业 → 开放转职分支） */
export const CLASS_ADVANCEMENT_LEVEL = 15;

export interface ClassAdvancementResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly previousClassId?: CharacterId;
  readonly classId?: CharacterId;
}

/** 自动存档间隔（毫秒）：切页 / 关面板 / 进本 / 结算之外的兜底，面板开着时改了背包也会在这个时间内落盘 */
export const AUTOSAVE_INTERVAL_MS = 3000;

class FlowController {
  readonly state: FlowState = {
    screen: 'boot',
    characterId: DEFAULT_CHARACTER_ID,
    characterName: '',
    fatigue: MAX_FATIGUE,
    lastResult: null,
  };

  private root: HTMLElement | null = null;
  private driver: SceneDriver | null = null;
  private screenHandle: ScreenHandle | null = null;
  private session: GameSession | null = null;
  private isBossRoom = false;
  private host: GameHost | null = null;
  private townHandle: TownScreenHandle | null = null;
  private activeProfileId: string | null = null;
  private careerTrial: { draft: CareerDraft; selectedId: string | null; bag: EquipmentBag; wardrobe: CashWardrobeState; keybinds: Keybinds } | null = null;
  /** t13 面板（背包 / 技能窗口 / 状态窗口 / 武器图鉴）：同一时间只开一个；战斗中不暂停，城镇里也不挡场景 */
  private panel: (ScreenHandle & { refresh?: () => void }) | null = null;
  private panelKind: PanelKind | null = null;
  /** 技能加点与快捷栏状态（按角色存储） */
  private readonly skillTrees = new Map<string, SkillTreeState>();
  /** 商城点券与穿戴衣柜状态（按角色存储） */
  private readonly wardrobes = new Map<string, CashWardrobeState>();
  /** 城镇任务状态（按角色存储） */
  private readonly questStates = new Map<string, QuestState>();
  /** 存档（t19）：背包 / 键位 / 疲劳 / 通关记录的唯一来源；标题页 / 设置页可直接读它（load 提示、settings） */
  readonly save: SaveStore = new SaveStore({
    storage: browserStorage(),
    registry: EQUIPMENT_REGISTRY,
    bagDeps: { characterLevel: 70 },
    newCharacter: (characterId) => ({ id: characterId, bag: createEpic12Bag(characterId as CharacterId).toJSON() }),
    defaultSlots: (characterId) => defaultSlotsFor(characterId as CharacterId),
    legacyKeybindsKey: KEYBIND_STORAGE_KEY,
  });
  /**
   * 读档提示（null = 正常）：主档损坏 / 来自更新版本 / 浏览器禁用本地存储。前两种情况进度只在内存里、不覆盖原档
   * （SaveStore.persistent = false），标题页应把它显示给玩家；玩家确认后调 flow.save.startNewGame() 重开。
   */
  saveNotice: string | null;
  /** 键位表按角色持久化（进版本化存档；浏览器禁用存储时退回内存：本局有效） */
  private readonly keybindStore: KeybindStore = createKeybindStore({ storage: browserStorage(), backing: this.save, defaultSlots: (id) => defaultSlotsFor(this.classFor(id)) });
  private readonly newRoleKeybinds = createKeybindStore({ storage: null });
  /** 定时写盘（切页 / 关面板之外的兜底：面板开着时改了背包也会在 3 秒内落盘）；attach() 时才启动，node 测试不受影响 */
  private autosaveTimer: ReturnType<typeof setInterval> | undefined;
  /** 每个角色当前键位表的稳定引用：HUD / 页面提示靠引用比较决定是否重画，改键时清掉 */
  private readonly keybindCache = new Map<string, Keybinds>();
  /** 本机私有兜底配置（public/personal-preset.local.json，已加入 .gitignore，不影响协作者） */
  private localPresetFile: PersonalPresetFile | null = null;
  /** 城镇里的规则随机（NPC 强化 / 增幅）：带种子的 Rng；试玩桥 setSeed 可重置，保证同种子可复现 */
  private townRng: Rng = createRng(Date.now() >>> 0);
  /**
   * 交给页面的稳定 Rng 引用：seedRng() 会换掉内部的 Rng 对象，页面（对话 / 增幅炉）拿到的这个视图始终转发到当前序列，
   * 这样试玩桥 setSeed 对已经打开的面板也生效。
   */
  private readonly rngView: Rng;

  constructor() {
    const load = this.save.load;
    this.saveNotice =
      load.status === 'corrupt'
        ? `本地存档已损坏（${load.reason ?? '原因未知'}）。原档已保留，暂时无法创建角色。`
        : load.status === 'newer-version'
          ? `${load.reason ?? '存档来自更新版本'}。原档已保留，暂时无法创建角色。`
          : load.status === 'unavailable'
              ? '浏览器本地存储不可用，无法保存新角色。'
              : load.reason ?? null;
    this.keybindStore.subscribe((characterId) => this.keybindCache.delete(characterId));
    // 启动时同步存档中的屏幕抖动偏好（默认关闭）
    setScreenShakeEnabled(this.save.data.settings.screenShake === true);
    // 静默预热本机私有配置文件（仅本机存在时加载，不入库、无报错、不影响协作者）
    // 严格遵守「以最后一次为准」：仅当本地 personal-preset.local.json 的 savedAt 严格大于浏览器里最近一次保存的时间，才同步并应用一次
    void fetchLocalPersonalPreset().then((file) => {
      if (!file) return;
      this.localPresetFile = file;
      const existing = loadPersonalPresetFile(this.save.storage).presets;
      const storage = this.save.storage;
      const appliedKey = 'dnf70.personal-preset.applied-ts.v1';
      let appliedMap: Record<string, number> = {};
      try {
        const raw = storage?.getItem(appliedKey);
        if (raw) appliedMap = JSON.parse(raw) as Record<string, number>;
      } catch {
        appliedMap = {};
      }
      let dirtyApplied = false;
      for (const [classId, entry] of Object.entries(file.presets)) {
        const prev = existing[classId];
        const prevSavedAt = prev?.savedAt ?? 0;
        const latestKnown = Math.max(prevSavedAt, appliedMap[classId] ?? 0);
        // 只有本机 JSON 的时间戳严格晚于浏览器内最近一次保存/应用，才视为更新的方案
        if (entry.savedAt > latestKnown) {
          savePersonalPresetEntry(this.save.storage, entry);
          for (const ch of this.save.data.characters) {
            if (ch.classId !== classId) continue;
            const cid = ch.classId as CharacterId;
            this.applyPresetEntry(ch.id, cid, entry);
          }
          appliedMap[classId] = entry.savedAt;
          dirtyApplied = true;
        }
      }
      if (dirtyApplied) {
        try {
          storage?.setItem(appliedKey, JSON.stringify(appliedMap));
        } catch {}
        this.panel?.refresh?.();
      }
    });
    const self = this;
    this.rngView = {
      get seed(): number {
        return self.townRng.seed;
      },
      next: () => self.townRng.next(),
      range: (min, max) => self.townRng.range(min, max),
      int: (min, max) => self.townRng.int(min, max),
      chance: (p) => self.townRng.chance(p),
      pick: <T>(items: readonly T[]): T => self.townRng.pick(items),
    };
  }

  /** 场景 create() 调用：告诉流程怎么切场景；同时启动自动存档（定时 + 关闭页面） */
  attach(driver: SceneDriver): void {
    this.driver = driver;
    this.startAutosave();
  }

  /** 定时写盘 + 关闭 / 隐藏页面时写盘（只在浏览器里启动一次） */
  private startAutosave(): void {
    if (this.autosaveTimer !== undefined) return;
    if (typeof globalThis.addEventListener === 'function') {
      const flush = (): void => this.flushProgress();
      globalThis.addEventListener('pagehide', flush);
      globalThis.addEventListener('visibilitychange', flush);
      this.autosaveTimer = setInterval(flush, AUTOSAVE_INTERVAL_MS);
    }
  }

  /** 重置城镇随机（试玩桥 setSeed）：之后 NPC 强化 / 增幅的结果按该种子可复现 */
  seedRng(seed: number): void {
    this.townRng = createRng(seed);
  }

  get currentScreen(): FlowScreen {
    return this.state.screen;
  }

  private saveIdFor(characterId: string): string {
    return characterId === this.state.characterId ? this.activeProfileId ?? characterId : characterId;
  }

  private classFor(id: string): CharacterId {
    const classId = this.save.progressOf(id)?.classId ?? id;
    return isCharacterId(classId) ? classId : DEFAULT_CHARACTER_ID;
  }

  characterLevelFor(characterId: CharacterId): number | undefined {
    if (this.careerTrial) return undefined;
    return this.save.progressOf(this.saveIdFor(characterId))?.level;
  }

  /** 将指定角色提升至目标等级（如管理员满级胶囊），同步存档、背包穿戴上限与城镇面板 */
  setCharacterLevel(characterId: CharacterId, level: number): void {
    const target = Math.max(1, Math.min(LEVEL_CAP, Math.floor(level)));
    if (!this.careerTrial) {
      const id = this.saveIdFor(characterId);
      this.save.patch(id, { level: target });
    }
    this.bagFor(characterId).setCharacterLevel(target);
    syncSkillTreeLevel(this.skillTreeFor(characterId), target);
    this.townHandle?.refreshPlayerStats();
    this.flushProgress();
  }

  /**
   * Lv.15+ 基础职业转职为开放的进阶分支：
   * - 校验角色当前为基础职业、等级 >= 15、目标分支已开放且归属该基础职业；
   * - 同步更新 SaveStore 的 classId、重置技能栏位与技能树（保留用户键位）；
   * - 清理与新职业不兼容的已装备武器（退回背包并按需补发兼容基础武器），保留背包物品与货币；
   * - 若当前在城镇，刷新城镇场景与角色模型。
   */
  advanceCharacterClass(nextClassId: CharacterId, profileId?: string): ClassAdvancementResult {
    if (this.careerTrial) {
      return { ok: false, reason: '体验模式暂不支持转职。' };
    }
    const saveId = profileId ?? this.activeProfileId ?? this.saveIdFor(this.state.characterId);
    const profile = this.save.progressOf(saveId);
    if (!profile) {
      return { ok: false, reason: '未找到角色存档。' };
    }
    const previousClassId = profile.classId;
    if (!isBaseProfessionId(previousClassId)) {
      return { ok: false, reason: '当前角色已完成转职，无法重复转职。' };
    }
    if (profile.level < CLASS_ADVANCEMENT_LEVEL) {
      return { ok: false, reason: `需要达到 Lv.${CLASS_ADVANCEMENT_LEVEL} 才可转职（当前 Lv.${profile.level}）。` };
    }
    const profession = PROFESSIONS.find((entry) => entry.id === previousClassId);
    const validCareer = profession?.careers.some((career) => career.combatId === nextClassId) ?? false;
    if (!validCareer || !isCharacterId(nextClassId)) {
      return { ok: false, reason: '目标转职分支未开放或不属于当前职业。' };
    }

    this.save.patch(saveId, { classId: nextClassId });
    if (saveId === this.activeProfileId || this.state.characterId === previousClassId) {
      this.state.characterId = nextClassId;
    }

    const keybinds = this.keybindStore.get(saveId).keybinds;
    const nextSlots = defaultSlotsFor(nextClassId);
    this.save.setKeybinds(saveId, { characterId: saveId, keybinds, slots: nextSlots });
    this.keybindCache.delete(saveId);

    const nextTree = createInitialSkillTree(nextClassId, nextSlots, profile.level);
    this.skillTrees.set(saveId, nextTree);
    this.save.patch(saveId, {
      skillLevels: { ...nextTree.levels },
      slots: nextSlots.map((skill) => skill || null),
      commandLocks: {},
      autoFire: {},
      sp: nextTree.sp,
    });

    const bag = this.save.bagFor(saveId);
    const charDef = getCharacter(nextClassId);
    const equippedWeapon = bag.loadout.weapon;
    if (equippedWeapon && charDef) {
      const weaponDef = EQUIPMENT_REGISTRY.items.get(equippedWeapon.itemId);
      if (weaponDef?.weaponType && !charDef.weapons.includes(weaponDef.weaponType)) {
        bag.unequipToBag('weapon');
      }
    }
    if (!bag.loadout.weapon && charDef) {
      const fallback = [...EQUIPMENT_REGISTRY.items.values()]
        .filter((item) => item.slot === 'weapon' && item.weaponType && charDef.weapons.includes(item.weaponType) && item.level <= profile.level)
        .sort((a, b) => a.level - b.level)[0];
      if (fallback) {
        const added = bag.add(fallback.id);
        bag.equipFromBag(added.uid, 'weapon');
      }
    }

    this.save.markDirty();
    this.flushProgress();

    if (this.state.screen === 'town' && this.driver) {
      this.driver.start(FLOW_SCENE.town, {
        characterId: nextClassId,
        modelId: modelIdFor(nextClassId, profile.gender),
        characterName: profile.name,
      });
    }

    return { ok: true, previousClassId, classId: nextClassId };
  }

  /** 保存当前角色的个人键位、14 格技能栏、技能加点与手搓锁到独立备份槽，并导出 JSON 文件（不影响协作者） */
  savePersonalPreset(characterId: CharacterId, downloadFile = true): string {
    if (this.careerTrial) return '体验模式暂不支持保存方案。';
    const saveId = this.saveIdFor(characterId);
    const classId = this.classFor(saveId);
    const keybinds = this.keybindsFor(characterId);
    const tree = this.skillTreeFor(characterId);
    const now = Date.now();
    const file = savePersonalPresetEntry(this.save.storage, {
      classId,
      keybinds,
      slots: tree.slots.map((skill) => skill || null),
      skillLevels: { ...tree.levels },
      commandLocks: { ...tree.cmdLocked },
      autoFire: { ...tree.autoFire },
      savedAt: now,
    });
    // 同步记录为最新已应用时间，确保游戏内保存优先于旧版 personal-preset.local.json
    try {
      const appliedKey = 'dnf70.personal-preset.applied-ts.v1';
      const raw = this.save.storage?.getItem(appliedKey);
      const map = raw ? (JSON.parse(raw) as Record<string, number>) : {};
      map[classId] = Math.max(map[classId] ?? 0, now);
      this.save.storage?.setItem(appliedKey, JSON.stringify(map));
    } catch {}
    this.flushProgress();
    if (downloadFile) downloadPersonalPresetJson(file);
    return '已保存个人键位与加点方案（独立备份 + 已导出 personal-preset.local.json）';
  }

  /** 一键恢复当前职业的个人键位、14 格技能栏、技能加点与手搓锁 */
  restorePersonalPreset(characterId: CharacterId): string {
    if (this.careerTrial) return '体验模式暂不支持恢复方案。';
    const saveId = this.saveIdFor(characterId);
    const classId = this.classFor(saveId);
    const entry = getPersonalPresetEntry(this.save.storage, classId, this.localPresetFile);
    if (!entry) return '尚未找到该职业的个人备份方案，请先点击「保存方案」或「导入备份」。';
    this.applyPresetEntry(saveId, characterId, entry);
    return '已一键恢复你的个人键位与加点方案！';
  }

  /** 从本地 JSON 文件导入个人键位与加点备份并立即应用到当前角色 */
  async importPersonalPresetFromPicker(characterId: CharacterId): Promise<string> {
    const text = await pickPersonalPresetFile();
    if (text === null) return '已取消导入。';
    return this.importPersonalPresetJson(characterId, text);
  }

  importPersonalPresetJson(characterId: CharacterId, jsonText: string): string {
    const parsed = parsePersonalPresetJson(jsonText);
    if (!parsed.ok) return parsed.reason;
    const now = Date.now();
    const stampedPresets: Record<string, (typeof parsed.file.presets)[string]> = {};
    for (const [k, v] of Object.entries(parsed.file.presets)) {
      stampedPresets[k] = { ...v, savedAt: Math.max(v.savedAt, now) };
    }
    mergePersonalPresetFile(this.save.storage, { schemaVersion: 1, presets: stampedPresets });
    const saveId = this.saveIdFor(characterId);
    const classId = this.classFor(saveId);
    const entry = stampedPresets[classId] ?? Object.values(stampedPresets)[0];
    if (!entry) return '导入的文件中没有可用预设。';
    try {
      const appliedKey = 'dnf70.personal-preset.applied-ts.v1';
      const raw = this.save.storage?.getItem(appliedKey);
      const map = raw ? (JSON.parse(raw) as Record<string, number>) : {};
      for (const [k, v] of Object.entries(stampedPresets)) {
        map[k] = Math.max(map[k] ?? 0, v.savedAt);
      }
      this.save.storage?.setItem(appliedKey, JSON.stringify(map));
    } catch {}
    this.applyPresetEntry(saveId, characterId, entry);
    return `已导入并恢复「${entry.classId}」的个人键位与加点方案！`;
  }

  private applyPresetEntry(
    saveId: string,
    characterId: CharacterId,
    entry: {
      keybinds: Keybinds;
      slots: readonly (string | null)[];
      skillLevels: Readonly<Record<string, number>>;
      commandLocks: Readonly<Record<string, boolean>>;
      autoFire?: Readonly<Record<string, boolean>>;
    },
  ): void {
    const slots = entry.slots.map((s) => s || null);
    this.save.setKeybinds(saveId, { characterId: saveId, keybinds: entry.keybinds, slots });
    this.keybindCache.delete(saveId);
    const level = this.save.progressOf(saveId)?.level ?? LEVEL_CAP;
    const catalog = skillCatalogFor(characterId);
    const nextLevels: Record<string, number> = {};
    for (const node of catalog) {
      nextLevels[node.id] = entry.skillLevels[node.id] ?? node.minLv;
    }
    let tree = this.skillTrees.get(saveId);
    if (!tree) {
      tree = createInitialSkillTree(characterId, slots, level);
      this.skillTrees.set(saveId, tree);
    }
    tree.levels = nextLevels;
    tree.cmdLocked = { ...entry.commandLocks };
    if (entry.autoFire) tree.autoFire = { ...entry.autoFire };
    tree.slots = slots.map((s) => s ?? '');
    syncSkillTreeLevel(tree, level);
    // 直接 patch 目标 saveId，保证选角前后台同步或跨角色恢复都立即落盘
    if (this.save.progressOf(saveId)) {
      this.save.patch(
        saveId,
        structuredClone({
          sp: tree.sp,
          skillLevels: tree.levels,
          slots,
          commandLocks: tree.cmdLocked,
          autoFire: tree.autoFire,
        }),
      );
    }
    if (this.session && Array.isArray(this.session.slots)) {
      const target = this.session.slots as (string | null)[];
      for (let i = 0; i < target.length && i < slots.length; i++) target[i] = slots[i] ?? null;
    }
    this.flushProgress();
  }

  /** 某角色当前键位表（永远合法；同一份引用直到该角色改键）。战斗场景的输入映射与 HUD、各页面的键位提示都用它 */
  keybindsFor(characterId: string): Keybinds {
    if (this.careerTrial) return this.careerTrial.keybinds;
    const id = this.saveIdFor(characterId);
    let keybinds = this.keybindCache.get(id);
    if (!keybinds) {
      keybinds = this.keybindStore.get(id).keybinds;
      this.keybindCache.set(id, keybinds);
    }
    return keybinds;
  }

  configuredSkillSlots(characterId: CharacterId): SkillSlots | undefined {
    if (this.careerTrial) return undefined;
    const saveId = this.saveIdFor(characterId);
    const saved = this.save.progressOf(saveId);
    if (saved && Object.keys(saved.skillLevels).length > 0) return saved.slots;
    // 若存在本机私有预设（public/personal-preset.local.json，.gitignore 排除，不影响协作者），未手动改过技能栏时自动启用
    const classId = this.classFor(saveId);
    const localSlots = this.localPresetFile?.presets[classId]?.slots;
    if (localSlots && localSlots.some((s) => s !== null)) return localSlots;
    return undefined;
  }

  /** 当前角色键位表（页面提示用；选角前 = 默认角色） */
  private get currentKeybinds(): Keybinds {
    return this.keybindsFor(this.state.characterId);
  }

  // ---------------------------------------------------------------- 背包 / 面板

  /** 某角色的背包（存档里没有这个角色时发一套 +12 史诗全身毕业配装作为初始装备；穿脱直接改它） */
  bagFor(characterId: string): EquipmentBag {
    return this.careerTrial?.bag ?? this.save.bagFor(this.saveIdFor(characterId));
  }

  /**
   * 测试补给（仅 dev 入口调用：`?devgrant=<数量>` 或控制台 `__DNF70_DEV__.grant(<数量>)`，见 src/dev-grant.ts）：
   * 把存档里**全部角色**的金币 / 点券 / 炉岩碳 / 矛盾设为 amount 并立即写盘。返回被改动的角色 id（空档 = 空数组）。
   */
  devGrantWallet(amount: number): readonly string[] {
    const value = Math.max(0, Math.round(amount));
    const ids = [...this.save.characterIds()];
    for (const id of ids) {
      // 衣柜已缓存在内存里：原地改（flushProgress 会把它写回主档），避免被缓存里的旧值盖掉
      const cached = this.wardrobes.get(id);
      if (cached) cached.cera = value;
      this.save.setWallet(id, { gold: value, cera: value, materials: { [MATERIAL.luyan]: value, [MATERIAL.maodun]: value } });
    }
    return ids;
  }

  /**
   * 测试补给（仅 dev 入口：`?devplus=<等级>` 或控制台 `__DNF70_DEV__.maxGear(<等级>)`，见 src/dev-grant.ts）：
   * 把存档里**全部角色**身上穿戴的装备一律设为 +等级（红字装备走增幅），立即写盘。返回每个角色改了哪些部位（空档 = 空对象）。
   */
  devMaxGear(level: number): Readonly<Record<string, readonly EquippedPlusChange[]>> {
    const out: Record<string, readonly EquippedPlusChange[]> = {};
    const ids = [...this.save.characterIds()];
    for (const id of ids) {
      out[id] = this.save.bagFor(id).setEquippedPlus(level);
    }
    if (ids.length > 0) {
      this.save.markDirty();
      this.save.flush();
    }
    return out;
  }

  /** 某角色的城镇任务进度 */
  questStateFor(characterId: string): QuestState {
    const id = this.saveIdFor(characterId);
    let qs = this.questStates.get(id);
    if (!qs) {
      const saved = this.save.progressOf(id)?.quests;
      qs = saved ? structuredClone(saved) : createInitialQuestState();
      this.questStates.set(id, qs);
    }
    return qs;
  }

  /** 查询当前角色视角的 NPC 头顶任务标记（! / ? / 进行中） */
  npcQuestMarkerFor(npcId: string): NpcQuestMarker {
    return npcQuestMarker(this.questStateFor(this.state.characterId), npcId);
  }

  /** 某角色的技能树状态（SP 加点 / 指令锁 / 技能栏配置） */
  skillTreeFor(characterId: string): SkillTreeState {
    const id = this.saveIdFor(characterId);
    const level = this.save.progressOf(id)?.level ?? LEVEL_CAP;
    let tree = this.skillTrees.get(id);
    if (!tree) {
      const saved = this.save.progressOf(id);
      tree = createInitialSkillTree(this.classFor(id), this.keybindStore.get(id).slots, level);
      if (saved && Object.keys(saved.skillLevels).length) {
        tree.levels = { ...tree.levels, ...saved.skillLevels };
        syncSkillTreeLevel(tree, level);
      }
      tree.cmdLocked = { ...saved?.commandLocks };
      tree.autoFire = { ...saved?.autoFire };
      this.skillTrees.set(id, tree);
    } else {
      syncSkillTreeLevel(tree, level);
    }
    return tree;
  }

  /** 查询某职业的指定技能是否在 K 技能窗口开启了图内连发（全职业通用） */
  isSkillAutoFire(characterId: CharacterId, skillId: string): boolean {
    if (!skillId) return false;
    return isSkillAutoFireEnabled(this.skillTreeFor(characterId), skillId);
  }

  /** 某角色的商城衣柜状态（点券 / 时装 / 宠物 / 光环） */
  wardrobeFor(characterId: string): CashWardrobeState {
    if (this.careerTrial) return this.careerTrial.wardrobe;
    const id = this.saveIdFor(characterId);
    let wardrobe = this.wardrobes.get(id);
    if (!wardrobe) {
      const saved = this.save.progressOf(id)?.wardrobe;
      wardrobe = saved ? structuredClone(saved) : createInitialWardrobeState();
      this.wardrobes.set(id, wardrobe);
    }
    return wardrobe;
  }

  /** 解析指定角色当前使用的美术模型 ID（区分基础职业男 / 女形象） */
  activeModelIdFor(characterId: CharacterId = this.state.characterId): string {
    if (this.careerTrial) return characterId;
    const saved = this.save.progressOf(this.saveIdFor(characterId));
    return modelIdFor(characterId, saved?.gender);
  }

  /** 解析指定角色当前的统一外观（装备品级 / 武器装扮 / 强化流光 / 时装 / 光环 / 宠物） */
  appearanceFor(characterId: CharacterId = this.state.characterId): ResolvedAppearance {
    // 主城与战斗跟随实际装备；武器装扮只在装扮页和商城试穿时覆盖。
    return resolveAppearance(
      characterId, this.bagFor(characterId), this.wardrobeFor(characterId),
      undefined, { weaponCosmetic: null }, this.activeModelIdFor(characterId),
    );
  }

  /** 当前开着的面板（null = 没开） */
  get currentPanel(): PanelKind | null {
    return this.panelKind;
  }

  /**
   * 开面板（已开着别的面板就先关）；战斗与城镇共用。
   * keyMode：'scene' = 键盘动作由战斗场景转发（页面不监听）；'dom' = 页面自己监听开关键 / Esc（城镇）。
   */
  openPanel(kind: PanelKind, options: { keyMode: 'dom' | 'scene'; current?: CurrentRun | null; onTown?: () => void; enhanceUid?: string }): void {
    this.closePanel();
    const parent = this.container();
    const keybinds = this.currentKeybinds;
    const characterId = this.state.characterId;
    const characterName = this.state.characterName;
    const onClose = (): void => {
      if (this.panelKind !== kind) return;
      this.panel = null;
      this.panelKind = null;
      delete this.root?.dataset.panel;
      // 页面自己关掉自己（再按一次开关键 / 页内 Esc / 右上角关闭按钮）：立即写盘并同步 BGM
      this.flushProgress();
      this.syncBgm();
    };
    const common = { parent, keybinds, keyMode: options.keyMode, onClose } as const;
    if (kind === 'inventory') {
      this.panel = showInventoryScreen({
        ...common,
        character: { name: characterName, characterId, modelId: this.activeModelIdFor(characterId), level: this.characterLevelFor(characterId) },
        bag: this.bagFor(characterId),
        fatigue: { value: this.state.fatigue, max: MAX_FATIGUE },
        wardrobe: this.wardrobeFor(characterId),
        onChange: () => this.townHandle?.refreshPlayerStats(),
        onOpenEnhance: (uid) => this.openPanel('enhance', { keyMode: 'dom', enhanceUid: uid }),
      });
    } else if (kind === 'character') {
      this.panel = showCharacterStatusScreen({
        parent,
        characterId,
        modelId: this.activeModelIdFor(characterId),
        name: characterName,
        level: this.characterLevelFor(characterId),
        bag: this.bagFor(characterId),
        fatigue: { value: this.state.fatigue, max: MAX_FATIGUE },
        wardrobe: this.wardrobeFor(characterId),
        keybinds,
        keyMode: options.keyMode,
        onChange: () => this.townHandle?.refreshPlayerStats(),
        onOpenEnhance: (uid) => this.openPanel('enhance', { keyMode: 'dom', enhanceUid: uid }),
        onClose: () => this.closePanel(),
      });
    } else if (kind === 'settings') {
      this.panel = showKeybindScreen({
        parent,
        characterId: this.saveIdFor(characterId),
        characterName,
        store: this.keybindStore,
        onSavePreset: () => this.savePersonalPreset(characterId, true),
        onRestorePreset: () => this.restorePersonalPreset(characterId),
        onImportPreset: () => this.importPersonalPresetFromPicker(characterId),
        volume: this.save.data.settings.volume,
        onVolumeChange: (v) => this.setBgmVolume(v),
        screenShake: this.screenShakeEnabled,
        onScreenShakeChange: (enabled) => this.setScreenShake(enabled),
        onBack: () => this.showTown(),
      });
    } else if (kind === 'skillPanel') {
      const tree = this.skillTreeFor(characterId);
      this.panel = showSkillWindowScreen({
        ...common,
        characterId,
        tree,
        getKeybinds: () => this.keybindsFor(characterId),
        onSavePreset: () => this.savePersonalPreset(characterId, true),
        onRestorePreset: () => this.restorePersonalPreset(characterId),
        onChange: () => {
          if (this.session && Array.isArray(this.session.slots)) {
            const target = this.session.slots as (string | null)[];
            for (let i = 0; i < target.length && i < tree.slots.length; i++) {
              target[i] = tree.slots[i] || null;
            }
          }
        },
      });
    } else if (kind === 'codex') {
      // 武器图鉴只读：数据全部来自数据表，不依赖战斗 / 城镇状态
      this.panel = showWeaponCodexScreen({ ...common });
    } else if (kind === 'enhance') {
      this.panel = showEnhanceScreen({
        parent,
        bag: this.bagFor(characterId),
        rng: this.rngView,
        initialUid: options.enhanceUid,
        onChange: () => this.townHandle?.refreshPlayerStats(),
        onClose,
      });
    } else if (kind === 'cashShop') {
      this.panel = showCashShopScreen({
        parent,
        characterId,
        modelId: this.activeModelIdFor(characterId),
        bag: this.bagFor(characterId),
        wardrobe: this.wardrobeFor(characterId),
        onSetLevel: (level) => this.setCharacterLevel(characterId, level),
        onChange: () => this.townHandle?.refreshPlayerStats(),
        onClose,
      });
    } else {
      this.panel = showMapWindowScreen({ ...common, entries: listDungeonEntries(), current: options.current ?? null, onTown: options.onTown });
    }
    this.panelKind = kind;
    this.container().dataset.panel = kind;
    this.syncBgm();
  }

  closePanel(): void {
    const panel = this.panel;
    this.panel = null;
    this.panelKind = null;
    delete this.root?.dataset.panel;
    panel?.dispose();
    // 面板里改了背包 / 键位：关面板即写盘（main-design §7.3）
    this.flushProgress();
    this.syncBgm();
  }

  /** 再按一次开关键 = 关闭 */
  togglePanel(kind: PanelKind, options: { keyMode: 'dom' | 'scene'; current?: CurrentRun | null; onTown?: () => void }): void {
    if (this.panelKind === kind) this.closePanel();
    else this.openPanel(kind, options);
  }

  // ---------------------------------------------------------------- 页面

  showTitle(initialFocus: TitleAction = 'start'): void {
    this.detachGame();
    if (this.careerTrial) {
      const { selectedId, draft } = this.careerTrial;
      this.careerTrial = null;
      this.showCreate(selectedId, draft);
      return;
    }
    this.setScreen('title');
    this.driver?.setMenuMode?.('title', 'swordmaster');
    this.show(
      () =>
        showTitleScreen({
          parent: this.container(),
          title: GAME_TITLE,
          initialFocus,
          onStart: () => this.showSelect(),
          onSettings: () => {
            const profile = this.save.data.characters.find((entry) => entry.id === this.activeProfileId)
              ?? this.save.data.characters.find((entry) => isCharacterId(entry.classId));
            this.setScreen('keybinds');
            this.show(() => showKeybindScreen({
              parent: this.container(),
              characterId: profile?.id ?? 'new-character',
              characterName: profile?.name ?? '新角色默认键位',
              store: profile ? this.keybindStore : this.newRoleKeybinds,
              volume: this.save.data.settings.volume,
              onVolumeChange: (v) => this.setBgmVolume(v),
              screenShake: this.screenShakeEnabled,
              onScreenShakeChange: (enabled) => this.setScreenShake(enabled),
              onBack: () => this.showTitle('settings'),
            }));
          },
        }),
    );
  }

  showSelect(selectedId = this.activeProfileId): void {
    this.detachGame();
    this.setScreen('select');
    this.show(() => showCharacterRosterScreen({
      parent: this.container(),
      profiles: this.save.data.characters,
      selectedId,
      notice: this.saveNotice,
      canCreate: this.save.persistent && this.save.data.characters.length < MAX_CHARACTERS,
      appearanceFor: (profile) =>
        isCharacterId(profile.classId)
          ? resolveAppearance(
              profile.classId,
              this.save.bagFor(profile.id),
              this.save.progressOf(profile.id)?.wardrobe,
              undefined,
              undefined,
              modelIdFor(profile.classId, profile.gender),
            )
          : null,
      onStart: (id) => {
        const profile = this.save.data.characters.find((entry) => entry.id === id);
        if (profile) this.enterTown(profile);
      },
      onCreate: (id) => this.showCreate(id),
      onBack: () => this.showTitle(),
    }));
  }

  private showCreate(selectedId: string | null, draft?: CareerDraft): void {
    if (!this.save.persistent || this.save.data.characters.length >= MAX_CHARACTERS) return;
    this.setScreen('create');
    this.show(() => showCharacterScreen({
      parent: this.container(),
      draft,
      onTrial: (characterId, nextDraft) => {
        if (!this.driver || this.careerTrial) return;
        this.setScreen('boot');
        this.closeScreen();
        this.careerTrial = {
          draft: nextDraft,
          selectedId,
          bag: createEpic12Bag(characterId, 'career-trial'),
          wardrobe: createInitialWardrobeState(),
          keybinds: this.newRoleKeybinds.get('new-character').keybinds,
        };
        const launch = launchFor(TRAINING_ENTRY, characterId, nextDraft.name.trim() || '转职试玩');
        this.driver.start(FLOW_SCENE.game, { ...launch, dungeonName: '转职试玩', subtitle: '修炼道场 · 可随时返回职业选择' });
      },
      onConfirm: (choice: CharacterChoice) => {
        const legacy = this.save.progressOf(choice.characterId);
        const isBase = isBaseProfessionId(choice.characterId);
        const result = this.save.createProfile((id) => ({
          id,
          classId: choice.characterId,
          name: choice.name,
          gender: choice.gender,
          level: isBase ? NEW_CHARACTER_LEVEL : LEVEL_CAP,
          bag: (isBase
            ? createStarterBag(choice.characterId, id, NEW_CHARACTER_GOLD)
            : createEpic12Bag(choice.characterId, id)
          ).toJSON(),
          slots: defaultSlotsFor(choice.characterId),
          keybinds: legacy?.keybinds ?? this.newRoleKeybinds.get('new-character').keybinds,
        }));
        if (!result.ok) return result.reason;
        this.showSelect(result.character.id);
        return null;
      },
      onBack: () => this.showSelect(selectedId),
    }));
  }

  showTown(): void {
    this.detachGame();
    this.setScreen('town');
    const keybinds = this.currentKeybinds;
    this.show(
      () =>
        showTownScreen({
          parent: this.container(),
          player: {
            name: this.state.characterName,
            characterId: this.state.characterId,
            modelId: this.activeModelIdFor(this.state.characterId),
            level: this.characterLevelFor(this.state.characterId),
            getLevel: () => this.characterLevelFor(this.state.characterId),
          },
          fatigue: { value: this.state.fatigue, max: MAX_FATIGUE },
          movement: this.driver?.townMovement,
          keybinds,
          bag: this.bagFor(this.state.characterId),
          questState: this.questStateFor(this.state.characterId),
          rng: this.rngView,
          onEnterDungeon: (entry: DungeonEntry) => this.enterDungeon(entry),
          onBackTitle: () => this.toTitle(),
          onOpenCharacter: () => this.togglePanel('character', { keyMode: 'dom' }),
          onOpenInventory: () => this.togglePanel('inventory', { keyMode: 'dom' }),
          onOpenSkillWindow: () => this.togglePanel('skillPanel', { keyMode: 'dom' }),
          onOpenEnhance: () => this.togglePanel('enhance', { keyMode: 'dom' }),
          onOpenCashShop: () => this.togglePanel('cashShop', { keyMode: 'dom' }),
          onOpenSettings: () => this.togglePanel('settings', { keyMode: 'dom' }),
          onOpenCodex: () => this.togglePanel('codex', { keyMode: 'dom' }),
          onAdvanceClass: (nextClassId) => this.advanceCharacterClass(nextClassId),
          overlayOpen: () => this.panelKind !== null,
        }),
    );
    this.townHandle = this.screenHandle as TownScreenHandle | null;
  }

  /** 表现层点中 NPC 或按 Space 交互：打开该 NPC 的对话（选项 → 出售 / 购买 / 强化 / 增幅 / 红字 / 分解 / 修理 / 附魔面板）；
   *  对话开着时 isTownModalOpen = true，表现层不再响应 Space / WASD（再按 Space 不会重复打开） */
  openNpcDialog(id: string): void {
    this.townHandle?.openNpcDialog(id);
  }

  /** 表现层点中传送阵或按 Space 交互：打开地下城列表 */
  openDungeonList(): void {
    this.townHandle?.openDungeonList();
  }

  setTownPortalInside(inside: boolean): void {
    this.townHandle?.setPortalInside(inside);
  }

  get canMoveInTown(): boolean {
    return this.state.screen === 'town' && this.panelKind === null
      && (!this.isTownModalOpen || !!this.townHandle?.isPortalSelectionOpen());
  }

  /** 保持弹层交互隔离，只有传送阵自动选图时例外允许移动。 */
  get isTownModalOpen(): boolean {
    return this.state.screen === 'town' && (this.panelKind !== null || (this.townHandle?.isModalOpen() ?? false));
  }

  // ---------------------------------------------------------------- 进本 / 回城

  private enterTown(profile: CharacterSave): void {
    if (!isCharacterId(profile.classId)) return;
    this.flushProgress();
    this.activeProfileId = profile.id;
    this.state.characterId = profile.classId;
    this.state.characterName = profile.name;
    this.state.fatigue = profile.fatigue;
    this.driver?.start(FLOW_SCENE.town, {
      characterId: profile.classId,
      modelId: modelIdFor(profile.classId, profile.gender),
      characterName: profile.name,
    });
  }

  private enterDungeon(entry: DungeonEntry): void {
    this.state.fatigue = spendFatigue(this.state.fatigue, entry.fatigue);
    this.save.setFatigue(this.saveIdFor(this.state.characterId), this.state.fatigue);
    this.flushProgress();
    const launch = launchFor(entry, this.state.characterId, this.state.characterName, this.activeModelIdFor(this.state.characterId));
    this.driver?.start(FLOW_SCENE.game, launch);
  }

  private toTitle(): void {
    this.flushProgress();
    this.driver?.start(FLOW_SCENE.menu, { openRoster: true });
  }

  // ---------------------------------------------------------------- 战斗挂钩

  /** 战斗场景 create() 调用；返回的 session 在 teardown 时 dispose() */
  bindGame(host: GameHost): GameSession {
    this.detachGame();
    this.closeScreen();
    this.host = host;
    const launch = host.launch;
    const rooms: RoomState[] = roomsFor(launch);
    const tracker = createRunTracker(host.events, host.heroId, {
      // 多房间地下城（非 Boss 房 15 怪群刷）由 GameScene 在击败最终 Boss 后显式调用 session.complete() 通关，避免击杀 10 只小怪就提前结算
      clearKills: launch.mode === 'dungeon' ? Number.MAX_SAFE_INTEGER : launch.clearKills,
      onClear: () => this.finishRun(session, 'clear'),
      onDeath: () => this.finishRun(session, 'failed'),
    });
    const session: GameSession = {
      launch,
      stats: tracker.stats,
      rooms,
      roomIndex: launch.roomIndex,
      objective: launch.objective,
      slots: host.slots,
      setTick: (tick) => { if (!tracker.stats.cleared) tracker.setTick(tick); },
      requestPause: () => this.openPause(session),
      requestPanel: (kind) => {
        if (this.session !== session || this.state.screen !== 'game' || this.careerTrial) return;
        this.togglePanel(kind, { keyMode: 'scene', current: this.currentRunOf(session), onTown: () => {
          this.closePanel();
          host.controls.toTown();
        } });
      },
      setRoom: (index, next, objective, isBoss) => {
        rooms.length = 0;
        rooms.push(...next);
        session.roomIndex = index;
        if (objective) session.objective = objective;
        if (typeof isBoss === 'boolean') this.isBossRoom = isBoss;
        if (this.panelKind === 'map') this.panel?.refresh?.();
        this.syncBgm();
      },
      requestClear: () => {
        if (this.session !== session || tracker.stats.cleared) return;
        tracker.stats.cleared = true;
        tracker.stats.combo = 0;
        tracker.dispose();
        this.finishRun(session, 'clear');
      },
      dispose: () => {
        tracker.dispose();
        if (this.session === session) {
          this.closePanel();
          this.session = null;
          this.host = null;
          this.closeScreen();
          this.setScreen('boot');
        }
      },
    };
    this.session = session;
    this.isBossRoom = false;
    this.setScreen('game');
    return session;
  }

  private openPause(session: GameSession): void {
    if (this.session !== session || this.state.screen !== 'game' || !this.host) return;
    // 面板开着时 Esc / 菜单键 = 先关面板（DNF 口径），不进暂停菜单
    if (this.panelKind) {
      this.closePanel();
      return;
    }
    this.host.controls.pause();
    this.showPauseMenu(session);
  }

  /** 状态窗口的「当前地下城」数据（房间 / 目标来自 session） */
  private currentRunOf(session: GameSession): CurrentRun {
    return {
      entry: getDungeonEntry(session.launch.dungeonId) ?? TRAINING_ENTRY,
      rooms: session.rooms,
      roomIndex: session.roomIndex,
      objective: session.objective,
    };
  }

  /** 暂停菜单（场景已暂停；从键盘设置返回时也走这里，不会再次 pause） */
  private showPauseMenu(session: GameSession): void {
    if (this.session !== session) return;
    const host = this.host;
    if (!host) return;
    // 菜单键的键码（默认 Esc；改键后暂停菜单的「继续」也认新键）
    const pauseKeys = this.keybindsFor(session.launch.characterId).pause;
    this.setScreen('pause');
    this.show(
      () =>
        showPauseScreen({
          parent: this.container(),
          trial: Boolean(this.careerTrial),
          pauseKeys,
          onResume: () => {
            this.closeScreen();
            this.setScreen('game');
            host.controls.resume();
          },
          onKeybinds: () => this.openKeybinds(session),
          onRestart: () => {
            this.closeScreen();
            host.controls.restart();
          },
          onFinish: () => this.finishRun(session, 'quit'),
          onTown: () => {
            this.closeScreen();
            host.controls.toTown();
          },
          onTitle: () => {
            this.closeScreen();
            host.controls.toTitle();
          },
        }),
    );
  }

  /** 键盘设置（暂停中）：改键立即持久化；返回时回到暂停菜单（场景保持暂停） */
  private openKeybinds(session: GameSession): void {
    if (this.session !== session) return;
    const { characterId, characterName } = session.launch;
    this.setScreen('keybinds');
    this.show(
      () =>
        showKeybindScreen({
          parent: this.container(),
          characterId: this.saveIdFor(characterId),
          characterName,
          store: this.keybindStore,
          onSavePreset: () => this.savePersonalPreset(characterId, true),
          onRestorePreset: () => this.restorePersonalPreset(characterId),
          onImportPreset: () => this.importPersonalPresetFromPicker(characterId),
          volume: this.save.data.settings.volume,
          onVolumeChange: (v) => this.setBgmVolume(v),
          screenShake: this.screenShakeEnabled,
          onScreenShakeChange: (enabled) => this.setScreenShake(enabled),
          onBack: () => this.showPauseMenu(session),
        }),
    );
  }

  private finishRun(session: GameSession, outcome: RunOutcome): void {
    if (this.session !== session || !this.host) return;
    if (this.state.screen !== 'game' && this.state.screen !== 'pause' && this.state.screen !== 'keybinds') return;
    const host = this.host;
    if (this.careerTrial) {
      this.closeScreen();
      host.controls.toTitle();
      return;
    }
    const launch = session.launch;
    const stats = session.stats;
    const cleared = outcome === 'clear';
    host.controls.pause();
    const score = scoreRun({ cleared, elapsedTicks: stats.elapsedTicks, maxCombo: stats.maxCombo });
    const rewardSeed = ((Date.now() ^ Math.imul(Math.floor(Math.random() * 0xffffffff), 0x85ebca6b) ^ stats.elapsedTicks) >>> 0) || 1;
    const rng = createRng(rewardSeed);
    const deck = prepareClearRewards(launch.category, score.grade, rng, EQUIPMENT_REGISTRY, launch.characterId);
    const bag = this.bagFor(launch.characterId);
    const result: RunResult = {
      outcome,
      launch,
      stats: { ...stats },
      score,
      drops: deck.count === 1 ? deck.claim(0, bag) : [],
    };
    this.state.lastResult = result;
    // 通关记录进存档（训练场不算地下城记录）；结算即写盘
    if (launch.category !== 'training') {
      this.save.recordDungeonRun(this.saveIdFor(launch.characterId), { dungeonId: launch.dungeonId, difficulty: 'normal', ticks: stats.elapsedTicks, cleared });
    }
    this.flushProgress();
    this.setScreen('result');
    this.show(
      () =>
        showResultScreen({
          parent: this.container(),
          result,
          cardCount: deck.count > 1 ? deck.count : 0,
          randomCard: () => rng.int(0, deck.count - 1),
          onCollect: () => {
            if (this.session === session && this.state.lastResult === result) host.controls.resume();
          },
          onClaim: (index) => {
            if (this.session !== session || this.state.screen !== 'result' || this.state.lastResult !== result) return [];
            const rewards = deck.claim(index, bag);
            if (rewards.length) {
              result.drops = rewards;
              this.flushProgress();
            }
            return rewards;
          },
          onTown: () => {
            this.flushProgress();
            this.closeScreen();
            host.controls.toTown();
          },
          onRetry: () => {
            this.flushProgress();
            this.closeScreen();
            host.controls.restart();
          },
          onTitle: () => {
            this.flushProgress();
            this.closeScreen();
            host.controls.toTitle();
          },
        }),
    );
  }

  // ---------------------------------------------------------------- 内部

  private detachGame(): void {
    this.session?.dispose();
    this.session = null;
    this.host = null;
    this.townHandle = null;
  }

  private container(): HTMLElement {
    if (!this.root || !this.root.isConnected) {
      const root = el('div', 'flow-root');
      getUiRoot().appendChild(root);
      this.root = root;
    }
    return this.root;
  }

  private setScreen(screen: FlowScreen): void {
    this.flushProgress();
    this.state.screen = screen;
    this.container().dataset.screen = screen;
    this.syncBgm();
  }

  setBgmVolume(volume: number): void {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.8));
    bgm.setVolume(clamped);
    this.save.patchSettings({ volume: clamped });
  }

  get screenShakeEnabled(): boolean {
    return this.save.data.settings.screenShake === true;
  }

  setScreenShake(enabled: boolean): void {
    const next = Boolean(enabled);
    setScreenShakeEnabled(next);
    this.save.patchSettings({ screenShake: next });
    this.flushProgress();
  }

  private syncBgm(): void {
    const screen = this.state.screen;
    if (screen === 'boot') return;
    let base: BgmContext;
    if (screen === 'town') {
      base = { kind: 'town' };
    } else if (screen === 'game' || screen === 'pause' || screen === 'result' || (screen === 'keybinds' && this.session)) {
      const launch = this.session?.launch;
      if (!launch || launch.mode === 'training') {
        base = { kind: 'training' };
      } else {
        base = {
          kind: 'dungeon',
          dungeonId: launch.dungeonId,
          dungeonName: launch.dungeonName,
          isBoss: this.isBossRoom,
        };
      }
    } else {
      base = { kind: 'title' };
    }
    const ctx: BgmContext = this.panelKind === 'cashShop' ? { kind: 'shop', fallback: base } : base;
    bgm.setContext(ctx);
  }

  private flushProgress(): void {
    if (this.careerTrial) return;
    const id = this.activeProfileId;
    const saved = id === null ? undefined : this.save.progressOf(id);
    if (saved) {
      const tree = this.skillTrees.get(saved.id);
      const quests = this.questStates.get(saved.id);
      const wardrobe = this.wardrobes.get(saved.id);
      const changes: Partial<CharacterProgress> = {
        ...(tree && {
          sp: tree.sp,
          skillLevels: tree.levels,
          slots: tree.slots.map((skill) => skill || null),
          commandLocks: tree.cmdLocked,
          autoFire: tree.autoFire,
        }),
        ...(quests && { quests }),
        ...(wardrobe && { wardrobe }),
      };
      const previous = Object.fromEntries(Object.keys(changes).map((key) => [key, saved[key as keyof CharacterProgress]]));
      if (JSON.stringify(previous) !== JSON.stringify(changes)) this.save.patch(saved.id, structuredClone(changes));
    }
    const result = this.save.flushIfDirty();
    if (result && !result.ok && this.save.persistent) this.saveNotice = result.reason ?? '本次进度未写入浏览器存档。';
  }

  /** 先撤掉当前页面，再挂新页面（新页面的 DOM 不会被 replaceChildren 误删） */
  private show(build: () => ScreenHandle): void {
    this.closeScreen();
    this.screenHandle = build();
  }

  private closeScreen(): void {
    this.closePanel();
    this.screenHandle?.dispose();
    this.screenHandle = null;
    this.root?.replaceChildren();
  }
}

function roomsFor(launch: GameLaunch): RoomState[] {
  const rooms: RoomState[] = [];
  for (let i = 0; i < launch.roomCount; i++) rooms.push(i < launch.roomIndex ? 'done' : i === launch.roomIndex ? 'current' : 'next');
  return rooms;
}

export const flow = new FlowController();
