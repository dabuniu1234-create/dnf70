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
 * - NPC 对话（NpcDialogScreen）：openNpcDialog(id) 由表现层 Space 走近 NPC / 点击 NPC 调用，isTownModalOpen 期间表现层不响应按键；
 *   对话里的出售 / 购买 / 强化 / 增幅等直接改 bagFor(characterId)，强化 / 增幅的随机用流程持有的带种子 townRng。
 */

import { resolveAppearance, type ResolvedAppearance } from '../data/appearance';
import { createInitialWardrobeState, type CashWardrobeState } from '../data/cash-shop';
import type { CharacterId } from '../data/characters';
import { createInitialQuestState, npcQuestMarker, type NpcQuestMarker, type QuestState } from '../data/quests';
import { EQUIPMENT_REGISTRY } from '../data/equipment';
import type { SkillSlots } from '../sim/combat/skills';
import type { EquipmentBag } from '../sim/equipment';
import type { SimEventBus } from '../sim/events';
import type { Keybinds } from '../sim/keybinds';
import { createRng, type Rng } from '../sim/rng';
import { spendFatigue } from '../save';
import { el, getUiRoot } from './dom';
import { DEFAULT_CHARACTER_ID, FLOW_SCENE, getDungeonEntry, launchFor, listDungeonEntries, MAX_FATIGUE, rollDrops, scoreRun, TRAINING_ENTRY, type DungeonEntry, type FlowSceneKey, type GameLaunch } from './flow-data';
import { createEpic12Bag } from './inventory-data';
import { createKeybindStore, KEYBIND_STORAGE_KEY, type KeybindStore } from './keybind-store';
import type { CurrentRun, RoomState } from './map-window-data';
import { createRunTracker, type RunStats } from './run-stats';
import { showCashShopScreen } from './screens/CashShopScreen';
import { showCharacterScreen, type CharacterChoice } from './screens/CharacterScreen';
import { showCharacterStatusScreen } from './screens/CharacterStatusScreen';
import { showEnhanceScreen } from './screens/EnhanceScreen';
import { showInventoryScreen } from './screens/InventoryScreen';
import { showKeybindScreen } from './screens/KeybindScreen';
import { showMapWindowScreen } from './screens/MapWindowScreen';
import { showPauseScreen } from './screens/PauseScreen';
import { showResultScreen, type RunOutcome, type RunResult } from './screens/ResultScreen';
import type { ScreenHandle } from './screens/screen';
import { showSkillWindowScreen } from './screens/SkillWindowScreen';
import { createInitialSkillTree, type SkillTreeState } from './skill-tree-data';
import { showTitleScreen } from './screens/TitleScreen';
import { showTownScreen, type TownScreenHandle } from './screens/TownScreen';
import { showWeaponCodexScreen } from './screens/WeaponCodexScreen';
import { SaveStore, browserStorage } from './storage';
import type { TouchHandlers } from './touch';
import { defaultSlotsFor } from './skill-window-data';

export type FlowScreen = 'boot' | 'title' | 'select' | 'town' | 'game' | 'pause' | 'keybinds' | 'result';

/** 小地图房间状态（HUD 与状态窗口共用；副本框架 setRoom 推进） */
export type { RoomState };

/** 战斗 / 城镇里可开的面板：背包 / 技能窗口 / 状态窗口 / 武器图鉴 / 强化 / 商城（动作名与 src/sim/input 一致） */
type GamePanelKind = 'inventory' | 'skillPanel' | 'map' | 'codex';
export type PanelKind = GamePanelKind | 'character' | 'settings' | 'enhance' | 'cashShop';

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
  /** 关卡推进（副本框架用）：更新小地图与目标文案 */
  setRoom(index: number, rooms: readonly RoomState[], objective?: string): void;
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
  private host: GameHost | null = null;
  private townHandle: TownScreenHandle | null = null;
  /** t13 面板（背包 / 技能窗口 / 状态窗口 / 武器图鉴）：同一时间只开一个；战斗中不暂停，城镇里也不挡场景 */
  private panel: (ScreenHandle & { refresh?: () => void }) | null = null;
  private panelKind: PanelKind | null = null;
  /** 技能加点与快捷栏状态（按角色存储） */
  private readonly skillTrees = new Map<CharacterId, SkillTreeState>();
  /** 商城点券与穿戴衣柜状态（按角色存储） */
  private readonly wardrobes = new Map<CharacterId, CashWardrobeState>();
  /** 城镇任务状态（按角色存储） */
  private readonly questStates = new Map<CharacterId, QuestState>();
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
  readonly saveNotice: string | null;
  /** 键位表按角色持久化（进版本化存档；浏览器禁用存储时退回内存：本局有效） */
  private readonly keybindStore: KeybindStore = createKeybindStore({ storage: browserStorage(), backing: this.save, defaultSlots: (characterId) => defaultSlotsFor(characterId as CharacterId) });
  /** 定时写盘（切页 / 关面板之外的兜底：面板开着时改了背包也会在 3 秒内落盘）；attach() 时才启动，node 测试不受影响 */
  private autosaveTimer: ReturnType<typeof setInterval> | undefined;
  /** 每个角色当前键位表的稳定引用：HUD / 页面提示靠引用比较决定是否重画，改键时清掉 */
  private readonly keybindCache = new Map<string, Keybinds>();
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
        ? `本地存档已损坏（${load.reason ?? '原因未知'}）。为避免覆盖坏档，本局进度暂时不会保存；确认不要旧档后可点「重新开始」新建存档。`
        : load.status === 'newer-version'
          ? `${load.reason ?? '存档来自更新版本'}。为避免降级损坏，本局进度暂时不会保存。`
            : load.status === 'unavailable'
              ? '浏览器禁用了本地存储：本局进度只在内存里，关闭页面会丢失。'
              : null;
    // 选角页的名字输入框预填存档里的角色名（已有角色不被随机名覆盖）
    const savedName = this.save.progressOf(this.state.characterId)?.name;
    if (savedName) this.state.characterName = savedName;
    this.keybindStore.subscribe((characterId) => this.keybindCache.delete(characterId));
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
      const flush = (): void => {
        this.save.flushIfDirty();
      };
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

  /** 某角色当前键位表（永远合法；同一份引用直到该角色改键）。战斗场景的输入映射与 HUD、各页面的键位提示都用它 */
  keybindsFor(characterId: string): Keybinds {
    let keybinds = this.keybindCache.get(characterId);
    if (!keybinds) {
      keybinds = this.keybindStore.get(characterId).keybinds;
      this.keybindCache.set(characterId, keybinds);
    }
    return keybinds;
  }

  /** 当前角色键位表（页面提示用；选角前 = 默认角色） */
  private get currentKeybinds(): Keybinds {
    return this.keybindsFor(this.state.characterId);
  }

  // ---------------------------------------------------------------- 背包 / 面板

  /** 某角色的背包（存档里没有这个角色时发一套 +12 史诗全身毕业配装作为初始装备；穿脱直接改它） */
  bagFor(characterId: string): EquipmentBag {
    return this.save.bagFor(characterId);
  }

  /** 某角色的城镇任务进度 */
  questStateFor(characterId: string): QuestState {
    let qs = this.questStates.get(characterId as CharacterId);
    if (!qs) {
      qs = createInitialQuestState();
      this.questStates.set(characterId as CharacterId, qs);
    }
    return qs;
  }

  /** 查询当前角色视角的 NPC 头顶任务标记（! / ? / 进行中） */
  npcQuestMarkerFor(npcId: string): NpcQuestMarker {
    return npcQuestMarker(this.questStateFor(this.state.characterId), npcId);
  }

  /** 某角色的技能树状态（SP 加点 / 指令锁 / 技能栏配置） */
  skillTreeFor(characterId: string): SkillTreeState {
    let tree = this.skillTrees.get(characterId as CharacterId);
    if (!tree) {
      tree = createInitialSkillTree(characterId as CharacterId);
      this.skillTrees.set(characterId as CharacterId, tree);
    }
    return tree;
  }

  /** 某角色的商城衣柜状态（点券 / 时装 / 宠物 / 光环） */
  wardrobeFor(characterId: string): CashWardrobeState {
    let wardrobe = this.wardrobes.get(characterId as CharacterId);
    if (!wardrobe) {
      wardrobe = createInitialWardrobeState();
      this.wardrobes.set(characterId as CharacterId, wardrobe);
    }
    return wardrobe;
  }

  /** 解析指定角色当前的统一外观（装备品级 / 武器装扮 / 强化流光 / 时装 / 光环 / 宠物） */
  appearanceFor(characterId: CharacterId = this.state.characterId): ResolvedAppearance {
    return resolveAppearance(characterId, this.bagFor(characterId), this.wardrobeFor(characterId));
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
      // 页面自己关掉自己（再按一次开关键 / 页内 Esc）：面板里改了背包 / 键位，同样立即写盘
      this.save.flushIfDirty();
    };
    const common = { parent, keybinds, keyMode: options.keyMode, onClose } as const;
    if (kind === 'inventory') {
      this.panel = showInventoryScreen({
        ...common,
        character: { name: characterName, characterId },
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
        name: characterName,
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
        parent, characterId, characterName, store: this.keybindStore, onBack: () => this.showTown(),
      });
    } else if (kind === 'skillPanel') {
      const tree = this.skillTreeFor(characterId);
      this.panel = showSkillWindowScreen({
        ...common,
        characterId,
        tree,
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
        bag: this.bagFor(characterId),
        wardrobe: this.wardrobeFor(characterId),
        onChange: () => this.townHandle?.refreshPlayerStats(),
        onClose,
      });
    } else {
      this.panel = showMapWindowScreen({ ...common, entries: listDungeonEntries(), current: options.current ?? null, onTown: options.onTown });
    }
    this.panelKind = kind;
    this.container().dataset.panel = kind;
  }

  closePanel(): void {
    const panel = this.panel;
    this.panel = null;
    this.panelKind = null;
    delete this.root?.dataset.panel;
    panel?.dispose();
    // 面板里改了背包 / 键位：关面板即写盘（main-design §7.3）
    this.save.flushIfDirty();
  }

  /** 再按一次开关键 = 关闭 */
  togglePanel(kind: PanelKind, options: { keyMode: 'dom' | 'scene'; current?: CurrentRun | null; onTown?: () => void }): void {
    if (this.panelKind === kind) this.closePanel();
    else this.openPanel(kind, options);
  }

  // ---------------------------------------------------------------- 页面

  showTitle(): void {
    this.detachGame();
    this.setScreen('title');
    this.driver?.setMenuMode?.('title', 'swordmaster');
    this.show(
      () =>
        showTitleScreen({
          parent: this.container(),
          title: GAME_TITLE,
          onStart: () => {
            const ready = (): void => this.showSelect();
            if (this.driver?.prepareSelect) this.driver.prepareSelect(ready);
            else ready();
          },
        }),
    );
  }

  showSelect(): void {
    this.detachGame();
    this.setScreen('select');
    this.driver?.setMenuMode?.('select', this.state.characterId);
    this.show(
      () =>
        showCharacterScreen({
          parent: this.container(),
          initialId: this.state.characterId,
          initialName: this.state.characterName,
          onPreview: (id) => this.driver?.previewCharacter?.(id),
          onConfirm: (choice: CharacterChoice) => this.enterTown(choice),
          onBack: () => this.showTitle(),
        }),
    );
  }

  showTown(): void {
    this.detachGame();
    this.setScreen('town');
    const keybinds = this.currentKeybinds;
    this.show(
      () =>
        showTownScreen({
          parent: this.container(),
          player: { name: this.state.characterName, characterId: this.state.characterId },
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

  /** 城镇弹层和流程面板均屏蔽场景移动。 */
  get isTownModalOpen(): boolean {
    return this.state.screen === 'town' && (this.panelKind !== null || (this.townHandle?.isModalOpen() ?? false));
  }

  // ---------------------------------------------------------------- 进本 / 回城

  private enterTown(choice: CharacterChoice): void {
    // 已有角色保留存档里的名字（选角页的随机名只给新角色）；角色记录 / 等级 / 疲劳随存档走，没有这个角色 = 新建
    const name = this.save.progressOf(choice.characterId)?.name || choice.name;
    this.state.characterId = choice.characterId;
    this.state.characterName = name;
    this.state.fatigue = this.save.ensureCharacter(choice.characterId, name).fatigue;
    this.save.flushIfDirty();
    this.driver?.start(FLOW_SCENE.town, { characterId: choice.characterId, characterName: choice.name });
  }

  private enterDungeon(entry: DungeonEntry): void {
    this.state.fatigue = spendFatigue(this.state.fatigue, entry.fatigue);
    this.save.setFatigue(this.state.characterId, this.state.fatigue);
    this.save.flush();
    const launch = launchFor(entry, this.state.characterId, this.state.characterName);
    this.driver?.start(FLOW_SCENE.game, launch);
  }

  private toTitle(): void {
    this.driver?.start(FLOW_SCENE.menu);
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
      clearKills: launch.clearKills,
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
      setTick: (tick) => tracker.setTick(tick),
      requestPause: () => this.openPause(session),
      requestPanel: (kind) => {
        if (this.session !== session || this.state.screen !== 'game') return;
        this.togglePanel(kind, { keyMode: 'scene', current: this.currentRunOf(session), onTown: () => {
          this.closePanel();
          host.controls.toTown();
        } });
      },
      setRoom: (index, next, objective) => {
        rooms.length = 0;
        rooms.push(...next);
        session.roomIndex = index;
        if (objective) session.objective = objective;
        if (this.panelKind === 'map') this.panel?.refresh?.();
      },
      requestClear: () => this.finishRun(session, 'clear'),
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
          stageName: session.launch.dungeonName,
          stageSubtitle: session.launch.subtitle,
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
          characterId,
          characterName,
          store: this.keybindStore,
          onBack: () => this.showPauseMenu(session),
        }),
    );
  }

  private finishRun(session: GameSession, outcome: RunOutcome): void {
    if (this.session !== session || !this.host) return;
    if (this.state.screen !== 'game' && this.state.screen !== 'pause' && this.state.screen !== 'keybinds') return;
    const host = this.host;
    const launch = session.launch;
    const stats = session.stats;
    const cleared = outcome === 'clear';
    host.controls.pause();
    const score = scoreRun({ cleared, elapsedTicks: stats.elapsedTicks, maxCombo: stats.maxCombo });
    const result: RunResult = {
      outcome,
      launch,
      stats: { ...stats },
      score,
      drops: cleared ? rollDrops(launch.category, score.grade) : [],
    };
    this.state.lastResult = result;
    // 通关记录进存档（训练场不算地下城记录）；结算即写盘
    if (launch.category !== 'training') {
      this.save.recordDungeonRun(launch.characterId, { dungeonId: launch.dungeonId, difficulty: 'normal', ticks: stats.elapsedTicks, cleared });
    }
    this.save.flushIfDirty();
    this.setScreen('result');
    this.show(
      () =>
        showResultScreen({
          parent: this.container(),
          result,
          onTown: () => {
            this.closeScreen();
            host.controls.toTown();
          },
          onRetry: () => {
            this.closeScreen();
            host.controls.restart();
          },
          onTitle: () => {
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
    // 切页前把改动写盘（背包 / 键位 / 疲劳 / 通关记录；main-design §7.3「改变后立即写」）
    this.save.flushIfDirty();
    this.state.screen = screen;
    this.container().dataset.screen = screen;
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
