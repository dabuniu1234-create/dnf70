import { isRelicId } from '../../sim/combat/relic-effects';
import { initRift, reactToSkill, stepRiftRoom } from '../../sim/rift-combat';
import { isOtherworld } from '../../sim/otherworld';
import { initVillage } from '../../sim/village-combat';
import { VILLAGE, BELL, CISTERN } from '../../sim/village-route';
import { showDropDetails } from '../../ui/item-tooltip';
import { LOOKOUT, TIDE } from '../../sim/pirate-route';
import { enterCaptainPhase, initPirate } from '../../sim/pirate-combat';
import { pirateReinforcements } from '../../sim/dungeon-run';
import Phaser from 'phaser';
import { BUFF_REGISTRY } from '../../data/buffs';
import { AS, asuraPassiveLayer } from '../../data/characters/asura';
import { asuraBaseSkillId, createAsuraWorld, type AsuraCombatWorld } from '../../sim/skills/asura';
import { SB, soulBenderPassiveLayer } from '../../data/characters/soul-bender';
import { createSoulBenderWorld, soulBenderBaseSkillId, type SoulBenderCombatWorld } from '../../sim/skills/soul-bender';
import { GB } from '../../data/characters/ghostblade';
import { createGhostbladeWorld, type GhostbladeCombatWorld } from '../../sim/skills/ghostblade';
import { LAUNCHER_PASSIVE_LAYER, LN } from '../../data/characters/launcher';
import { createLauncherWorld, launcherBaseSkillId, type LauncherCombatWorld } from '../../sim/skills/launcher';
import { EL, ELEMENTALIST_PASSIVE_LAYER } from '../../data/characters/elementalist';
import { createElementalistWorld, elementalistBaseSkillId, type ElementalistCombatWorld } from '../../sim/skills/elementalist';
import { EQUIPMENT_REGISTRY, heroStatsFor } from '../../data/equipment';
import { skillIconFor } from '../../data/icons';
import { GRADUATION_STATS } from '../../data/panels';
import { defaultSlotsFor } from '../../ui/skill-window-data';
import { SKILL_REGISTRY } from '../../data/skills';
import { DUMMY_RESPAWN_TICKS, TRAINING_DUMMY_SPAWNS, TRAINING_DUMMY_STATS, TRAINING_HERO } from '../../data/training';
import { setPlaytestTarget, type PlaytestTarget } from '../../playtest';
import {
  DEFAULT_BOUNDS,
  KNOCKBACK_FRICTION,
  ROOM,
  SLOT_ACTIONS,
  SLOT_COUNT,
  SkillRuntime,
  CombatWorld,
  advanceDungeonRoom,
  canAct,
  collectNearbyDrops,
  createDungeonRun,
  createBlock,
  createEventBus,
  createFixedStepper,
  createGaitTracker,
  createInputState,
  createMonsterAi,
  createRng,
  currentRoomPlan,
  effectiveMoveX,
  endStep,
  findNearestEquipmentDrop,
  isAlive,
  isStunned,
  phaseAt,
  pickupNearbyEquipment,
  pressAction,
  pressCode,
  readFrame,
  releaseAction,
  releaseAll,
  releaseCode,
  resetGaitTracker,
  rollMonsterDrops,
  roomStatesOf,
  setState,
  stepGait,
  stepGroundDrops,
  stepMonsterAi,
  stepPlayer,
  weaponAmplifyOf,
  type CombatEntity,
  type DungeonRunState,
  type GroundDrop,
  type MonsterAiState,
  type MonsterSpawnSpec,
  type SimEvents,
  type Vec3,
} from '../../sim';
import { canCancelAt, hitCountOf } from '../../sim/core/frame-data';
import { skillModifiersFor } from '../../sim/equipment/loadout';
import { RoomGate, queueRoomGate } from '../combat-view/room-gate';
import { BOSS_INTRO_TICKS, bossIntroScrollX } from '../combat-view/boss-intro';
import { atRoomExit, roomExits, roomIsEmpty } from '../../sim/dungeon-layout';
import { LootView, lootCaption, queueLootIcons } from '../combat-view/loot';
import type { Keybinds } from '../../sim/keybinds';
import { baseSkillId, BERSERKER_SLOT_PAGE_ORDER, createBerserkerWorld, type BerserkerCombatWorld } from '../../sim/skills/berserker';
import { BZ } from '../../data/characters/berserker';
import {
  baseSkillIdOf,
  createSwordmasterWorld,
  physicalCritBonus,
  presetPassiveLevels,
  SWORDMASTER_DEFAULT_LOADOUT_ID,
  SWORDMASTER_LOADOUTS,
  WEAPON_NAMES,
  WEAPON_TYPES,
  type SwordmasterCombatWorld,
  type WeaponType,
} from '../../sim/skills/swordmaster';
import { addLayers, defineLayer, withLayer, withWeaponElement } from '../../sim/stats/block';
import type { ResolvedTuning } from '../../sim/tuning';
import type { TuningStore } from '../../tuning';
import { getUiRoot } from '../../ui/dom';
import { flow, type GameSession } from '../../ui/flow';
import { DEFAULT_CHARACTER_ID, readGameLaunch } from '../../ui/flow-data';
import { createHud, type Hud, type HudBuff, type HudSkill } from '../../ui/overlay';
import { COMBO_WINDOW_TICKS } from '../../ui/run-stats';
import { mountTouchControls, touchSkillLabels } from '../../ui/touch';
import { SCENE_KEYS } from '../config';
import { applyGameplayZoom, DUNGEON_STAGE, edgePushScrollX, PixelStage, TRAINING_STAGE } from '../pixel/stage';
import { stageThemesForDungeon, themeForDungeonRoom } from '../pixel/themes';
import { HeroAppearanceOverlay } from '../pixel/actor-appearance';
import { ActorLibrary } from '../pixel/actor-library';
import { skinForCharacter, type ActorSkin } from '../pixel/actor';
import type { CastPose } from '../pixel/actor-view';
import { requireTuning } from '../runtime';
import { ghostArtFor } from '../ghost-train-art';
import { queueDungeonMonsters, queueAppearanceArt, queueCombatFx, queueHeroArt, queueStageArt, trackSceneLoading } from '../scene-assets';
import { StageProjection } from '../ysort';
import { DummyView, HeroView, MonsterView, skinFromGreybox } from '../combat-view/actors';
import { CombatEffects } from '../combat-view/effects';

const DEFAULT_SEED = 70;
/** 图内连发间隔（60Hz 下 15 tick = 250ms，即严格 1 秒敲击 4 次键盘） */
const AUTO_FIRE_INTERVAL_TICKS = 15;
/** 技能期间提前预输入连招缓冲窗口（36 tick = 0.60s，前招结束或进入可取消帧瞬间无缝接招） */
const SKILL_BUFFER_TICKS = 36;
/** 剑魂训练场：换武器键 F1–F5 对应 WEAPON_TYPES 的顺序 */
const WEAPON_KEY_RE = /^F([1-5])$/;
/** t13：战斗中开 DOM 面板的动作（I / K / M / J，键位随角色键位表）；simStep 转发给 flow 的 GameSession.requestPanel */
const PANEL_ACTIONS = ['inventory', 'skillPanel', 'map', 'codex'] as const;

interface Respawn {
  ticks: number;
  pos: Vec3;
  deadId: number;
}

const CORPSE_TICKS = 48;
const FADE_TICKS = 30;

interface ActiveMonster {
  diedAt?: number;
  entity: CombatEntity;
  ai: MonsterAiState;
  view: MonsterView;
  spec: MonsterSpawnSpec;
}

/**
 * 战斗场景（一期：训练场 + stub 副本入口）：灰盒房间里打木桩，能看到顿帧 / 击退 / 飘字 / 冷却。
 *
 * 职责边界：
 * - 规则推进只发生在 simStep()（固定 60Hz）：受控移动用 stepPlayer，其余交给 CombatWorld；
 * - syncView() 只读实体状态做投影 / 镜子 / HUD；特效只订阅 SimEvents；
 * - 顿帧期间玩家移动与输入边沿都冻结（边沿保留到解冻，相当于输入缓冲）；
 * - 流程（Esc 暂停 / 结算 / 回城）交给 src/ui/flow.ts 的 GameSession，场景只提供 pause / resume / restart / 切场景。
 *   启动参数 scene.start('Game', GameLaunch) 由城镇给出；直接 start('Game') 也能跑（回退训练场 + 剑魂）。
 * - 剑魂走 SwordmasterCombatWorld（分段表 / 被动 / 武器变体 / 技能页）：Tab / Shift+Tab 切技能页、F1–F5 换武器、
 *   Space 受身；按键只登记「待办」，统一在 simStep 里落到规则世界，HUD 顶部显示当前页与武器。
 */
export class GameScene extends Phaser.Scene implements PlaytestTarget {
  private tuning!: TuningStore;
  private resolved!: ResolvedTuning;
  private readonly simEvents = createEventBus<SimEvents>();
  private readonly stepper = createFixedStepper();
  private readonly keys = createInputState();
  private readonly heroGait = createGaitTracker();
  private world!: CombatWorld;
  /** 剑魂专用世界（其它角色为 undefined） */
  private swordmaster?: SwordmasterCombatWorld;
  /** 狂战士专用世界（其它角色为 undefined；自动激活重甲/巨剑/血气唤醒/鲜血之忆/汲血之力/双刀变体与增伤公式） */
  private berserker?: BerserkerCombatWorld;
  /** 阿修罗（天帝）专用世界（其它角色为 undefined；波动刻印 / 雷神之息全技能附光 / 绝对感知柔化 / 旧版不动 / 常驻降魔雷云） */
  private asura?: AsuraCombatWorld;
  /** 鬼泣（黑暗君主）专用世界 */
  private soulBender?: SoulBenderCombatWorld;
  /** 剑影（夜见罗刹）专用世界 */
  private ghostblade?: GhostbladeCombatWorld;
  /** 枪炮师（毁灭者）专用世界 */
  private launcher?: LauncherCombatWorld;
  /** 元素师（元素圣灵）专用世界 */
  private elementalist?: ElementalistCombatWorld;
  /** 阿修罗手搓指令时间戳（→+Space 刀魂之卡赞 / ←+→+Space 暗天波动眼 / ↓+Space 降魔杵巨剑） */
  private asLastLeftPressMs = -10_000;
  private asLastRightPressMs = -10_000;
  private asLastDownPressMs = -10_000;
  private asPendingCmdSkill?: string;
  private asLastSoftCancelGhostTick = -1;
  /** 狂战士当前技能页下标（0 = 血气页 / 1 = 觉醒页） */
  private berserkerPageIndex = 0;
  /** 狂战士手搓指令与左 Ctrl 按住持续大吸状态（keydown 登记，simStep 落规则层） */
  private bzLastDownPressMs = -10_000;
  private bzLastUpPressMs = -10_000;
  private bzPrevUpPressMs = -10_000;
  private bzPendingCmdSkill?: string;
  private bzCtrlHeld = false;
  private bzCtrlJustPressed = false;
  /** 图内全职业技能连发倒计时（按槽位 0..13，按住不松每 15 tick 敲击一次 = 4 次/秒） */
  private readonly autoFireTicks = new Map<number, number>();
  /** 技能/普攻释放期间提前预输入的连招缓冲（如崩山击未播完提前按抓头，结束后立马无缝释放） */
  private bufferedCast: { slot?: number; skillId?: string; expireTick: number; moveX: -1 | 0 | 1 } | null = null;
  /** 待落到规则世界的切页 / 换武器请求（keydown 只登记，simStep 执行） */
  private pendingLoadoutIndex?: number;
  private pendingWeapon?: WeaponType;
  private hero!: CombatEntity;
  private seed = DEFAULT_SEED;
  private session?: GameSession;

  private room?: PixelStage;
  private projection?: StageProjection;
  private heroView?: HeroView;
  private heroAppearance?: HeroAppearanceOverlay;
  private readonly dummies = new Map<number, DummyView>();
  private readonly monsters = new Map<number, ActiveMonster>();
  private groundDrops: GroundDrop[] = [];
  private equipPickupCooldown = 0;
  /** 狂战士高速冲刺 / 技能施放 / 柔化取消残影节流状态 */
  private lastAfterimageTick = -999;
  private lastSoftCancelGhostTick = -1;
  private readonly lootView = new LootView(
    this,
    (itemId, x, y) => {
      const canInspect = flow.currentScreen === 'game' || (flow.currentScreen === 'result' && Boolean(this.dungeonRun?.cleared));
      if (!canInspect || flow.currentPanel || this.bossIntro) return;
      return showDropDetails(flow.bagFor(this.characterId), itemId, x, y);
    },
    (drop) => {
      if (drop.collected || !isAlive(this.hero) || flow.currentPanel || this.bossIntro) return;
      const dist = Math.hypot(drop.x - this.hero.pos.x, (drop.y - this.hero.pos.y) * 1.4);
      if (dist > 110 || drop.z > 18) return;
      drop.collected = true;
      this.applyDropReward(drop);
      this.groundDrops = this.groundDrops.filter((d) => !d.collected);
    },
  );
  private dungeonRun: DungeonRunState | null = null;
  private insideGate = false;
  private roomGates: RoomGate[] = [];
  private readonly savedDrops = new Map<number, GroundDrop[]>();
  private bossIntro?: { tick: number; bossX: number };
  private clearDelayTicks = -1;
  private dropSeq = 1;
  private lootRng = createRng(DEFAULT_SEED + 7);
  private hpPotions = 5;
  private mpPotions = 5;
  private respawnQueue: Respawn[] = [];
  private effects?: CombatEffects;
  private debugBoxes?: Phaser.GameObjects.Graphics;
  private hud?: Hud;
  private readonly cleanups: (() => void)[] = [];
  private skin: ActorSkin = skinForCharacter('swordmaster');
  private actors?: ActorLibrary;
  private hudElapsedMs = 0;
  private characterId = DEFAULT_CHARACTER_ID;
  private modelId: string = DEFAULT_CHARACTER_ID;

  constructor() {
    super(SCENE_KEYS.game);
  }

  preload(): void {
    const launch = readGameLaunch(this.scene.settings.data);
    for (const theme of stageThemesForDungeon(launch.dungeonId)) {
      queueStageArt(this, theme.id);
    }
    queueDungeonMonsters(this, launch.dungeonId);
    queueHeroArt(this, launch.modelId || launch.characterId, true);
    queueAppearanceArt(this);
    queueCombatFx(this);
    queueLootIcons(this);
    queueRoomGate(this);
    trackSceneLoading(this, '正在加载地下城…');
  }

  /** 当前角色键位表（按角色存档）：键盘分发与 HUD 角标都用它；暂停菜单里改键后 flow 换新引用，立即生效 */
  private get keybinds(): Keybinds {
    return flow.keybindsFor(this.characterId);
  }

  create(): void {
    this.tuning = requireTuning(this);
    this.resolved = this.tuning.resolved();
    this.stepper.reset();
    // 场景实例会跨 restart 复用：InputState 是成员变量，上一局按着没松开的键（例如暂停用的 Esc）必须清掉，
    // 否则下一次按下会被当成系统重复 keydown 而不产生边沿
    releaseAll(this.keys);
    resetGaitTracker(this.heroGait);
    endStep(this.keys);
    this.seed = DEFAULT_SEED;

    // 启动参数：城镇给出 GameLaunch（角色 / 条目 / 通关条件）；缺省回退训练场 + 剑魂
    const launch = readGameLaunch(this.scene.settings.data);
    this.characterId = launch.characterId;
    this.modelId = launch.modelId || launch.characterId;
    this.skin = skinForCharacter(launch.characterId, this.modelId);
    const heroName = launch.characterName || TRAINING_HERO.name;

    const bag = flow.bagFor(launch.characterId);
    // 异界套 / 装备自带技能修改器（3/6/9 件攻击 +%、CD −%、CD −Ns、范围 +%、多段 +N 接入实战）
    const skillInfoOf = (skillId: string) => {
      const def = SKILL_REGISTRY.get(skillId);
      return def ? { cooldownTicks: def.cooldownTicks, hits: hitCountOf(def.frame) } : undefined;
    };
    const normalizeSkillId = (skillId: string): string => {
      if (launch.characterId === 'swordmaster') return baseSkillIdOf(skillId);
      if (launch.characterId === 'berserker') return baseSkillId(skillId);
      if (launch.characterId === 'asura') return asuraBaseSkillId(skillId);
      if (launch.characterId === 'soul-bender') return soulBenderBaseSkillId(skillId);
      if (launch.characterId === 'launcher') return launcherBaseSkillId(skillId);
      if (launch.characterId === 'elementalist') return elementalistBaseSkillId(skillId);
      return skillId;
    };
    const equipmentModifiers = (skillId: string) => {
      const activeBuffs = this.hero ? new Set(this.hero.buffs.all().map((b) => b.defId)) : undefined;
      return skillModifiersFor(bag.loadoutResult(), normalizeSkillId(skillId), { skillInfoOf }, activeBuffs);
    };

    // —— 规则世界（剑魂：SwordmasterCombatWorld；狂战士：BerserkerCombatWorld；阿修罗：AsuraCombatWorld） ——
    const worldOptions = {
      tuning: this.resolved,
      rng: createRng(this.seed),
      events: this.simEvents,
      skills: SKILL_REGISTRY,
      buffs: BUFF_REGISTRY,
      modifiers: equipmentModifiers,
    };
    this.swordmaster = launch.characterId === 'swordmaster' ? createSwordmasterWorld(worldOptions) : undefined;
    this.berserker = launch.characterId === 'berserker' ? createBerserkerWorld(worldOptions) : undefined;
    this.asura =
      launch.characterId === 'asura'
        ? createAsuraWorld({
            ...worldOptions,
            specialIdsProvider: () => new Set(bag.loadoutResult().specials.map((s) => s.effect.id)),
          })
        : undefined;
    this.soulBender = launch.characterId === 'soul-bender' ? createSoulBenderWorld(worldOptions) : undefined;
    this.ghostblade = launch.characterId === 'ghostblade' ? createGhostbladeWorld(worldOptions) : undefined;
    this.launcher = launch.characterId === 'launcher' ? createLauncherWorld(worldOptions) : undefined;
    this.elementalist = launch.characterId === 'elementalist' ? createElementalistWorld(worldOptions) : undefined;
    this.world =
      this.swordmaster ??
      this.berserker ??
      this.asura ??
      this.soulBender ??
      this.ghostblade ??
      this.launcher ??
      this.elementalist ??
      new CombatWorld(worldOptions);
    this.input.mouse?.disableContextMenu();
    this.pendingLoadoutIndex = undefined;
    this.pendingWeapon = undefined;
    this.autoFireTicks.clear();
    this.bufferedCast = null;
    this.equipPickupCooldown = 0;
    this.lastAfterimageTick = -999;
    this.lastSoftCancelGhostTick = -1;
    this.hpPotions = 5;
    this.mpPotions = 5;
    this.savedDrops.clear();
    this.clearDelayTicks = -1;
    this.insideGate = false;
    // 每次进本独立采样真随机掉落种子，避免副本爆装序列固定（playtest.setSeed 仍可覆盖为确定性种子）
    const lootSeed = ((Date.now() ^ Math.imul(Math.floor(Math.random() * 0xffffffff), 0x9e3779b1)) >>> 0) || 1;
    this.lootRng = createRng(lootSeed);
    this.dropSeq = 1;
    const baseSlots = defaultSlotsFor(launch.characterId);
    const level = flow.characterLevelFor(launch.characterId);
    const baseHeroStats = level !== undefined && level < GRADUATION_STATS[launch.characterId].level
      ? heroStatsFor(launch.characterId, bag.loadout, { level })
      : GRADUATION_STATS[launch.characterId];
    // 进图自动激活各职业被动层（剑魂物理暴击 LV10 + 武器奥义/斩铁/极限境界；狂战由 BerserkerCombatWorld 托管；阿修罗挫折意志/心眼/绝对感知）
    let heroBlock = baseHeroStats.block;
    if (heroBlock) {
      if (launch.characterId === 'swordmaster') {
        const passiveLayer = defineLayer({ pcrit: physicalCritBonus(presetPassiveLevels()) * 100 });
        heroBlock = withLayer(heroBlock, 'buff', addLayers(heroBlock.buff, passiveLayer));
      } else if (launch.characterId === 'asura') {
        heroBlock = withLayer(heroBlock, 'buff', addLayers(heroBlock.buff, asuraPassiveLayer()));
      } else if (launch.characterId === 'soul-bender') {
        heroBlock = withLayer(heroBlock, 'buff', addLayers(heroBlock.buff, soulBenderPassiveLayer()));
      } else if (launch.characterId === 'launcher') {
        heroBlock = withLayer(heroBlock, 'buff', addLayers(heroBlock.buff, LAUNCHER_PASSIVE_LAYER));
      } else if (launch.characterId === 'elementalist') {
        heroBlock = withLayer(heroBlock, 'buff', addLayers(heroBlock.buff, ELEMENTALIST_PASSIVE_LAYER));
      }
      const equippedWeapon = bag.loadout.weapon;
      if (equippedWeapon) {
        const wDef = EQUIPMENT_REGISTRY.items.get(equippedWeapon.itemId);
        const enchantEl = equippedWeapon.enchantId ? EQUIPMENT_REGISTRY.enchants.get(equippedWeapon.enchantId)?.elementAttack : undefined;
        heroBlock = withWeaponElement(heroBlock, enchantEl ?? wDef?.weaponElement);
      }
    }
    this.hero = this.world.spawn({
      kind: 'player',
      name: heroName,
      pos: { x: 200, y: 70 },
      // 武器强化 / 增幅伤害乘区：从流程层背包的武器部位读强化与红字增幅的较大者（amplify-rework-spec §2；2026-12-11 起强化与增幅同口径）
      stats: { ...baseHeroStats, block: heroBlock, weaponAmplify: weaponAmplifyOf(bag.loadout, EQUIPMENT_REGISTRY) },
      weaponId: bag.loadout.weapon?.itemId,
      relics: [...new Set(Object.values(bag.loadout).map(i => i?.itemId ?? '').filter(isRelicId))],
      skills: new SkillRuntime(baseSlots),
      body: { hw: 16, hd: 8, z0: 0, z1: 60 },
    });
    if (this.swordmaster) {
      // 默认使用光剑 + 13 格连招全览页（直接设为光剑不触发开局疾影手 buff）
      this.swordmaster.rules.setWeapon(this.hero.id, 'light');
      this.swordmaster.setLoadout(this.hero, SWORDMASTER_DEFAULT_LOADOUT_ID);
    }
    const savedSlots = flow.configuredSkillSlots(launch.characterId);
    const savedValid = Boolean(savedSlots && savedSlots.every((id) => id === null || SKILL_REGISTRY.has(id)));
    if (savedSlots && savedValid && this.hero.skills) {
      this.hero.skills.slots.splice(0, this.hero.skills.slots.length, ...savedSlots);
    }

    // —— 表现：像素舞台（按副本与房间主题生成天空 / 远景 / 中景 / 地面）+ 像素小人 ——
    applyGameplayZoom(this);
    this.room = new PixelStage(this, themeForDungeonRoom(launch.dungeonId, 0).id, launch.mode === 'dungeon' ? DUNGEON_STAGE : TRAINING_STAGE);
    this.actors = new ActorLibrary(this);
    this.actors.preload(this.skin.id, this.skin.palette);
    this.projection = new StageProjection(() => this.room?.groundY ?? 0);
    this.debugBoxes = this.add.graphics().setDepth(-500);
    this.heroView = new HeroView(this, this.actors, this.skin, this.projection, this.hero);
    this.heroAppearance = new HeroAppearanceOverlay(this, this.heroView.actorSprite, this.projection, this.hero.pos);
    this.effects = new CombatEffects(this, () => this.room?.groundY ?? 0, this.simEvents, {
      onHit: (targetId, heavy) => {
        this.dummies.get(targetId)?.hitFlash(heavy);
        this.monsters.get(targetId)?.view.hitFlash(heavy);
      },
      onDied: (id, kind) => {
        if (kind === 'dummy') {
          const view = this.dummies.get(id);
          if (!view) return;
          this.respawnQueue.push({ ticks: DUMMY_RESPAWN_TICKS, pos: { x: view.entity.pos.x, y: view.entity.pos.y, z: 0 }, deadId: id });
          return;
        }
        const m = this.monsters.get(id);
        if (m) {
          this.onMonsterDied(m);
        }
      },
      weaponOf: (entityId) => (entityId === this.hero.id ? this.swordmaster?.rules.weaponOf(this.hero) : undefined),
    });
    this.cleanups.push(
      this.simEvents.on('skill:cast', (cast) => {
        if (cast.id !== this.hero.id) return;
        const def = SKILL_REGISTRY.get(cast.skillId);
        // 当前技能表未记录无色消耗，单人版用长冷却技能触发感应。
        if (def && def.cooldownTicks >= 600 && isOtherworld(this.dungeonRun?.dungeonId ?? '')) reactToSkill(this.monsters.values());
        const weapon = this.swordmaster?.rules.weaponOf(this.hero);
        this.effects?.playSkillCast(cast.skillId, this.hero.pos.x, this.hero.pos.y, this.hero.pos.z, this.hero.facing, weapon, def?.range?.reach ?? 64);
      }),
      this.simEvents.on('player:jump', (pos) => this.effects?.playDust(pos.x, pos.y, this.hero.facing)),
      this.simEvents.on('player:land', (pos) => this.effects?.playDust(pos.x, pos.y, this.hero.facing)),
    );

    // —— 进图自动开启本职业核心 Buff（持续时间无限 ∞）并弹出专属高清 Cut-in 插画 ——
    this.applyAutoOpeningBuffs(launch.characterId);

    this.bindKeyboard();
    this.hud = createHud(getUiRoot(), {
      onPotion: (kind) => this.usePotion(kind),
      onPause: () => this.session?.requestPause(),
      onPanel: (kind) => this.session?.requestPanel(kind),
      onSwitchWeapon: this.swordmaster ? () => {
        if (this.bossIntro || !this.swordmaster || flow.currentScreen !== 'game' || flow.currentPanel) return;
        const current = this.pendingWeapon ?? this.swordmaster.rules.weaponOf(this.hero);
        this.pendingWeapon = WEAPON_TYPES[(WEAPON_TYPES.indexOf(current) + 1) % WEAPON_TYPES.length];
      } : undefined,
    });
    this.mountTouch();
    // 流程挂钩：Esc 暂停 / 结算 / 回城 由 src/ui/flow.ts 的 GameSession 负责，场景只提供控制
    flow.attach({ start: (key, data) => this.scene.start(key, data) });
    this.session = flow.bindGame({
      events: this.simEvents,
      heroId: this.hero.id,
      launch,
      // 技能窗口（K）预览用：场景当前技能栏
      slots: this.hero.skills?.slots ?? [],
      controls: {
        pause: () => this.scene.pause(),
        resume: () => {
          // 暂停期间 Phaser 收不到 keyup，先清空按键状态再恢复，避免「粘键」
          releaseAll(this.keys);
          resetGaitTracker(this.heroGait);
          endStep(this.keys);
          this.scene.resume();
        },
        restart: () => this.scene.restart(),
        toTown: () => this.scene.start(SCENE_KEYS.town, { characterId: launch.characterId, characterName: launch.characterName }),
        toTitle: () => this.scene.start(SCENE_KEYS.menu),
      },
    });
    this.cleanups.push(
      this.tuning.onChange(() => {
        this.resolved = this.tuning.resolved();
      }),
    );
    this.scale.on(Phaser.Scale.Events.RESIZE, this.layout, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.teardown, this);
    if (launch.dungeonId === 'training') {
      this.dungeonRun = null;
      for (const spawn of TRAINING_DUMMY_SPAWNS) this.spawnDummy(spawn.pos.x, spawn.pos.y);
    } else {
      this.dungeonRun = createDungeonRun(launch.dungeonId);
      this.spawnRoomMonsters();
    }
    setPlaytestTarget(this);
    this.syncView(0, true);
  }

  override update(_time: number, delta: number): void {
    const steps = this.stepper.advance(delta);
    for (let i = 0; i < steps; i++) this.simStep();
    this.syncView(delta, false);
    this.updateHud(delta);
  }

  // ---------- 规则 ----------

  /** 一个固定步。顿帧中只推进顿帧计数，玩家与输入边沿冻结。 */
  private simStep(): void {
    const dt = this.stepper.stepMs / 1000;
    if (this.world.hitStopTicks > 0) {
      this.world.step(dt);
      return;
    }
    const frame = readFrame(this.keys);
    if (frame.pressed.has('pause')) {
      endStep(this.keys);
      this.session?.requestPause();
      return;
    }
    if (this.bossIntro) {
      endStep(this.keys);
      if (++this.bossIntro.tick >= BOSS_INTRO_TICKS) this.endBossIntro();
      return;
    }
    const swordmaster = this.swordmaster;
    if (swordmaster) {
      // 切页 / 换武器（keydown 登记的待办）在这里落到规则世界；受身蹲伏：倒地时立即起身
      if (this.pendingLoadoutIndex !== undefined) {
        const loadout = SWORDMASTER_LOADOUTS[this.pendingLoadoutIndex];
        if (loadout) swordmaster.setLoadout(this.hero, loadout.id);
        this.pendingLoadoutIndex = undefined;
      }
      if (this.pendingWeapon) {
        const nextWeapon = this.pendingWeapon;
        const proc = swordmaster.setWeapon(this.hero, nextWeapon);
        this.effects?.playWeaponSwitch(this.hero.pos.x, this.hero.pos.y, this.hero.pos.z, WEAPON_NAMES[nextWeapon], proc);
        this.pendingWeapon = undefined;
      }
      if (frame.pressed.has('recover')) swordmaster.recover(this.hero);
    }
    const berserker = this.berserker;
    if (berserker) {
      if (this.pendingLoadoutIndex !== undefined) {
        const page = BERSERKER_SLOT_PAGE_ORDER[this.pendingLoadoutIndex % BERSERKER_SLOT_PAGE_ORDER.length];
        if (page) {
          this.berserkerPageIndex = this.pendingLoadoutIndex % BERSERKER_SLOT_PAGE_ORDER.length;
          berserker.setSlotPage(this.hero, page);
        }
        this.pendingLoadoutIndex = undefined;
      }
      if (frame.pressed.has('recover')) berserker.recover(this.hero);
    }
    if (this.asura && frame.pressed.has('recover')) {
      this.asura.recover(this.hero);
    }
    if (this.elementalist && frame.pressed.has('recover')) {
      this.elementalist.recover(this.hero);
    }
    // t13：背包 / 技能窗口 / 状态窗口 / 武器图鉴（I / K / M / J）→ DOM 覆盖层面板；战斗不暂停，面板开着时 Esc = 先关面板（flow 处理）
    const panelAction = PANEL_ACTIONS.find((action) => frame.pressed.has(action));
    if (panelAction) {
      endStep(this.keys);
      this.session?.requestPanel(panelAction);
      return;
    }
    const acting = canAct(this.hero) && !this.world.casts.has(this.hero.id);
    // 全职业通用 ↓ + C 后跳（跳跃+后移抛物线，速度加快 1/4；不占用快捷栏，与狂战士 S 键后跳兼容）
    let triggeredCommonBackstep = false;
    if (
      acting &&
      !this.dungeonRun?.cleared &&
      this.hero.onGround &&
      frame.pressed.has('jump') &&
      (frame.moveY > 0 || this.keys.held.has('down'))
    ) {
      const backstepId = this.berserker
        ? BZ.backstep
        : this.swordmaster
          ? 'sm_backstep'
          : this.asura
            ? AS.backstep
            : this.soulBender
              ? SB.backstep
              : this.ghostblade
                ? GB.backstep
                : this.launcher
                  ? LN.backstep
                  : this.elementalist
                    ? EL.backstep
                    : 'cb_backstep';
      const res = this.world.tryCastSkillId(this.hero.id, backstepId);
      if (!('rejected' in res)) {
        triggeredCommonBackstep = true;
        resetGaitTracker(this.heroGait);
      }
    }
    if (acting && !triggeredCommonBackstep) {
      if (
        frame.pressed.has('attack') ||
        frame.pressed.has('jump') ||
        SLOT_ACTIONS.some((action) => frame.pressed.has(action))
      ) {
        resetGaitTracker(this.heroGait);
      }
      const gait = stepGait(this.heroGait, frame.moveX, frame.moveY, this.stepper.stepMs);
      const moveX = effectiveMoveX(this.heroGait, frame.moveX);
      const speedScale = gait === 'run' ? 1.15 : gait === 'walk' ? 0.72 : 1;
      const moveFrame = moveX === frame.moveX ? frame : { ...frame, moveX };
      const moveTuning = this.berserker
        ? this.berserker.tuningFor(this.hero, this.resolved)
        : this.asura
          ? this.asura.tuningFor(this.hero, this.resolved)
          : this.launcher
            ? this.launcher.tuningFor(this.hero, this.resolved)
            : this.resolved;
      stepPlayer(this.hero, moveFrame, moveTuning, dt, DEFAULT_BOUNDS, this.simEvents, speedScale);
      if (
        (this.heroGait.autoRunDir === -1 && this.hero.pos.x <= DEFAULT_BOUNDS.minX + 0.5) ||
        (this.heroGait.autoRunDir === 1 && this.hero.pos.x >= DEFAULT_BOUNDS.maxX - 0.5)
      ) {
        resetGaitTracker(this.heroGait);
      }
      this.reflectLocomotion(moveX, frame.moveY);
    } else {
      resetGaitTracker(this.heroGait);
      this.world.stepBody(this.hero, dt, isStunned(this.hero.state) ? KNOCKBACK_FRICTION : undefined);
    }
    // DNF 经典手动拾取：装备类掉落不再自动拾取；人物走近装备按 X 优先拾取（含通关后 15s 自由扫地阶段）
    let pickedEquipmentThisStep = false;
    if (this.equipPickupCooldown > 0) this.equipPickupCooldown--;
    const canManualPickup =
      isAlive(this.hero) &&
      flow.currentPanel === null &&
      (flow.currentScreen === 'game' || (flow.currentScreen === 'result' && Boolean(this.dungeonRun?.cleared)));
    if (canManualPickup && this.groundDrops.length > 0) {
      const wantPickup = frame.pressed.has('attack') || (frame.held.has('attack') && this.equipPickupCooldown <= 0);
      if (wantPickup) {
        const pickedEquip = pickupNearbyEquipment(this.groundDrops, this.hero.pos.x, this.hero.pos.y, 76);
        if (pickedEquip) {
          pickedEquipmentThisStep = true;
          this.equipPickupCooldown = 10;
          this.applyDropReward(pickedEquip);
          this.groundDrops = this.groundDrops.filter((d) => !d.collected);
        }
      }
    }

    if (!this.dungeonRun?.cleared) {
      if (this.swordmaster) this.swordmaster.setInputDirection(frame.moveX, frame.moveY);
      if (this.berserker) {
        this.berserker.setInputDirection(frame.moveX, frame.moveY);
        // 左 Ctrl 按住持续释放嗜魂封魔斩（大吸）：按下起手吸附，松手或达最大时长立刻挥斩
        if (this.bzCtrlJustPressed) {
          this.bzCtrlJustPressed = false;
          this.berserker.startHoldDaxi(this.hero.id);
        }
        this.berserker.setDaxiHoldActive(this.hero.id, this.bzCtrlHeld);
        // 手搓指令（↓+Space 魔狱血刹一段/二段砸地、↑↑+Space 死亡抗拒）支持提前预输入缓冲
        if (this.bzPendingCmdSkill) {
          const cmdSkill = this.bzPendingCmdSkill;
          this.bzPendingCmdSkill = undefined;
          this.tryCastOrBuffer(undefined, cmdSkill, frame.moveX);
        }
      }
      if (this.asura) {
        this.asura.setInputDirection(frame.moveX, frame.moveY);
        if (this.asPendingCmdSkill) {
          const cmdSkill = this.asPendingCmdSkill;
          this.asPendingCmdSkill = undefined;
          this.tryCastOrBuffer(undefined, cmdSkill, frame.moveX);
        }
      }
      if (this.soulBender) {
        this.soulBender.setInputDirection(frame.moveX, frame.moveY);
      }
      const inDungeon = this.dungeonRun !== null && flow.currentScreen === 'game' && flow.currentPanel === null;
      const panelClosed = flow.currentScreen === 'game' && flow.currentPanel === null;

      // 优先消化提前预输入的连招技能（前一个技能刚结束或进入可取消帧立刻无缝打出，实现顺滑连招）
      this.flushBufferedCast(frame.moveX);

      // 全职业技能连发判定辅助：在 K 技能窗口勾选连发后，按住不松 = 每 15 tick（250ms，即 4 次/秒）敲击一次键盘
      const pollVirtualPress = (slot: number): boolean => {
        const action = SLOT_ACTIONS[slot]!;
        const slotSkillId = this.hero.skills?.slots[slot] ?? null;
        const autoOn = panelClosed && Boolean(slotSkillId && flow.isSkillAutoFire(this.characterId, slotSkillId));
        if (frame.pressed.has(action)) {
          if (autoOn) this.autoFireTicks.set(slot, AUTO_FIRE_INTERVAL_TICKS);
          else this.autoFireTicks.delete(slot);
          return true;
        }
        if (autoOn && frame.held.has(action)) {
          const rem = (this.autoFireTicks.get(slot) ?? AUTO_FIRE_INTERVAL_TICKS) - 1;
          if (rem <= 0) {
            this.autoFireTicks.set(slot, AUTO_FIRE_INTERVAL_TICKS);
            return true;
          }
          this.autoFireTicks.set(slot, rem);
          return false;
        }
        this.autoFireTicks.delete(slot);
        return false;
      };

      // 普攻 X：单按 / K 面板开启连发（按住 = 4 次/秒）/ 副本默认按住连发（若本帧已触发手动拾取装备则不空挥）
      const curCast = this.world.casts.get(this.hero.id);
      const attackPressed = pollVirtualPress(0);
      if (pickedEquipmentThisStep) {
        // 本帧 X 已用于拾取脚下装备，不重复挥砍
      } else if (attackPressed) {
        if (frame.moveX !== 0 && !curCast) this.hero.facing = frame.moveX;
        this.world.tryCast(this.hero.id, 0);
      } else if (panelClosed && frame.held.has('attack')) {
        const readyToStart = canAct(this.hero) && !curCast;
        const readyToChain = !!curCast && curCast.slot === 0 && canCancelAt(curCast.def.frame, curCast.frame, 'attack');
        if (readyToStart || readyToChain) {
          if (frame.moveX !== 0 && readyToStart) this.hero.facing = frame.moveX;
          this.world.tryCast(this.hero.id, 0);
        }
      }

      // 技能槽 1..13：支持全职业 K 面板连发（4次/秒）、X 普攻中瞬切技能、以及释放技能期间提前预输入连招缓冲
      for (let slot = 1; slot < SLOT_COUNT; slot++) {
        const action = SLOT_ACTIONS[slot]!;
        if (pollVirtualPress(slot)) {
          this.tryCastOrBuffer(slot, undefined, frame.moveX);
          continue;
        }
        if (!inDungeon || !frame.held.has(action)) continue;
        const slotSkillId = this.hero.skills?.slots[slot];
        if (!slotSkillId) continue;
        const baseId = slotSkillId.split('@')[0]!;
        if (!baseId.endsWith('_triple')) continue;
        const activeCast = this.world.casts.get(this.hero.id);
        const canStartFresh = canAct(this.hero) && !activeCast && (this.hero.skills?.isReady(slotSkillId) ?? false);
        const canChainSmTriple = baseId === 'sm_triple' && (this.swordmaster?.canChainTripleNow(this.hero.id) ?? false);
        const canChainBzTriple = baseId === 'bz_triple' && (this.berserker?.canChainTripleNow(this.hero.id) ?? false);
        const canChainAsTriple = baseId === AS.triple && (this.asura?.canChainTripleNow(this.hero.id) ?? false);
        if (canStartFresh || canChainSmTriple || canChainBzTriple || canChainAsTriple) {
          this.world.tryCast(this.hero.id, slot);
        }
      }
    }
    endStep(this.keys);
    this.tickRespawns();
    this.stepMonsters(dt);
    this.stepDrops(dt);
    this.world.step(dt, frame.held);
    this.tickDungeonProgress();
  }

  /** 立即施放技能；若当前正处于其他招式动画中暂不可取消，则写入 0.6s 预输入缓冲实现无缝连招 */
  private tryCastOrBuffer(slot: number | undefined, skillId: string | undefined, moveX: -1 | 0 | 1): void {
    const curCast = this.world.casts.get(this.hero.id);
    if (moveX !== 0 && !curCast) this.hero.facing = moveX;
    const attempt = skillId !== undefined
      ? this.world.tryCastSkillId(this.hero.id, skillId)
      : this.world.tryCast(this.hero.id, slot!);
    if (!('rejected' in attempt)) {
      this.bufferedCast = null;
      return;
    }
    if (attempt.rejected === 'busy' || attempt.rejected === 'state') {
      this.bufferedCast = { slot, skillId, expireTick: this.world.tick + SKILL_BUFFER_TICKS, moveX };
    }
  }

  /** 每拍检查预输入连招缓冲：当前招式刚结束或进入可取消帧时立刻触发缓冲中的下一个技能 */
  private flushBufferedCast(liveMoveX: -1 | 0 | 1): void {
    const buf = this.bufferedCast;
    if (!buf) return;
    if (this.world.tick > buf.expireTick) {
      this.bufferedCast = null;
      return;
    }
    const curCast = this.world.casts.get(this.hero.id);
    const inBzBasic = Boolean(this.berserker && curCast && curCast.skillId.startsWith('bz_basic_'));
    const inAsBasic = Boolean(this.asura && curCast && curCast.skillId.startsWith('as_basic_'));
    const ready =
      (!curCast && canAct(this.hero)) ||
      (!!curCast && (inBzBasic || inAsBasic || canCancelAt(curCast.def.frame, curCast.frame, 'skill')));
    if (!ready) return;
    const dir = liveMoveX !== 0 ? liveMoveX : buf.moveX;
    if (dir !== 0 && !curCast) this.hero.facing = dir;
    const attempt = buf.skillId !== undefined
      ? this.world.tryCastSkillId(this.hero.id, buf.skillId)
      : this.world.tryCast(this.hero.id, buf.slot!);
    if (!('rejected' in attempt)) {
      this.bufferedCast = null;
      return;
    }
    if (attempt.rejected !== 'busy' && attempt.rejected !== 'state') {
      this.bufferedCast = null;
    }
  }

  /** 把受控移动映射到 idle / move / jump 状态（HUD 与试玩桥可读） */
  private reflectLocomotion(moveX: -1 | 0 | 1, moveY: -1 | 0 | 1): void {
    if (!canAct(this.hero)) return;
    const wanted = !this.hero.onGround ? 'jump' : moveX !== 0 || moveY !== 0 ? 'move' : 'idle';
    if (this.hero.state !== wanted) setState(this.hero, wanted);
  }

  private spawnDummy(x: number, y: number): DummyView {
    if (!this.projection) throw new Error('projection 未就绪');
    const entity = this.world.spawn({ kind: 'dummy', name: '木桩', pos: { x, y }, stats: TRAINING_DUMMY_STATS, body: { hw: 18, hd: 8, z0: 0, z1: 56 } });
    const view = new DummyView(this, entity, this.projection);
    this.dummies.set(entity.id, view);
    return view;
  }

  // ---------- 剑魂：技能页 / 武器 ----------

  /** Tab / Shift+Tab 切技能页（剑魂与狂战士共用）、F1–F5 剑魂换武器 */
  private handleSwordmasterKey(event: KeyboardEvent): boolean {
    if (flow.currentScreen !== 'game' || !this.hero) return false;
    if (this.berserker && event.code === 'Tab') {
      event.preventDefault();
      const count = BERSERKER_SLOT_PAGE_ORDER.length;
      this.pendingLoadoutIndex = (this.berserkerPageIndex + (event.shiftKey ? count - 1 : 1)) % count;
      return true;
    }
    if (!this.swordmaster) return false;
    const count = SWORDMASTER_LOADOUTS.length;
    if (event.code === 'Tab') {
      event.preventDefault();
      // Tab 下一页，Shift+Tab 上一页
      this.pendingLoadoutIndex = ((this.loadoutState()?.index ?? 0) + (event.shiftKey ? count - 1 : 1)) % count;
      return true;
    }
    const weapon = WEAPON_KEY_RE.exec(event.code);
    if (weapon) {
      event.preventDefault();
      const next = WEAPON_TYPES[Number(weapon[1]) - 1];
      if (!next) return false;
      this.pendingWeapon = next;
      return true;
    }
    return false;
  }

  /** 当前技能页 / 武器（HUD 说明行与试玩桥快照共用） */
  private loadoutState(): { id: string; index: number; count: number; name: string; weapon: string; weaponName: string } | null {
    if (this.berserker && this.hero) {
      const count = BERSERKER_SLOT_PAGE_ORDER.length;
      const index = this.berserkerPageIndex % count;
      const pageId = BERSERKER_SLOT_PAGE_ORDER[index] ?? 'damage';
      return {
        id: `bz_page_${pageId}`,
        index,
        count,
        name: index === 0 ? '血气页' : '觉醒页',
        weapon: 'greatsword',
        weaponName: '巨剑',
      };
    }
    const swordmaster = this.swordmaster;
    if (!swordmaster || !this.hero) return null;
    const count = SWORDMASTER_LOADOUTS.length;
    const current = SWORDMASTER_LOADOUTS.findIndex((loadout) => loadout.id === swordmaster.loadoutIdOf(this.hero));
    const index = current >= 0 ? current : 0;
    const weapon = swordmaster.rules.weaponOf(this.hero);
    return { id: SWORDMASTER_LOADOUTS[index]?.id ?? '', index, count, name: SWORDMASTER_LOADOUTS[index]?.name ?? '', weapon, weaponName: WEAPON_NAMES[weapon] };
  }

  private tickRespawns(): void {
    for (let i = this.respawnQueue.length - 1; i >= 0; i--) {
      const entry = this.respawnQueue[i];
      if (!entry) continue;
      entry.ticks--;
      if (entry.ticks > 0) continue;
      this.respawnQueue.splice(i, 1);
      const view = this.dummies.get(entry.deadId);
      if (view) {
        view.destroy();
        this.dummies.delete(entry.deadId);
      }
      this.world.remove(entry.deadId);
      this.spawnDummy(entry.pos.x, entry.pos.y);
    }
  }

  // ---------- 多房间地下城 / 怪物 AI / 地面掉落 ----------

  private spawnRoomMonsters(): void {
    const run = this.dungeonRun;
    if (!run || !this.actors || !this.projection) return;
    this.clearMonstersAndGate();
    const plan = currentRoomPlan(run);
    this.groundDrops = this.savedDrops.get(run.roomIndex) ?? [];
    this.savedDrops.delete(run.roomIndex);
    for (const drop of this.groundDrops) this.lootView.add(drop);
    if (!run.completed.has(run.roomIndex)) this.spawnGroup(plan.spawns);
    const obj = plan.isBoss ? '击败领主：' + plan.name : '清空房间：' + plan.name;
    this.session?.setRoom(run.roomIndex, roomStatesOf(run), obj, plan.isBoss);
  }

  private spawnGroup(spawns: readonly MonsterSpawnSpec[], clone = false): void {
    const run = this.dungeonRun;
    if (!run || !this.actors || !this.projection) return;
    for (const spec of spawns) {
      const block = createBlock({ level: 70, base: { hp: spec.hp, pdef: spec.pdef, mdef: spec.mdef } });
      const entity = this.world.spawn({
        kind: 'enemy',
        rank: spec.role,
        name: spec.name,
        team: 'enemy',
        motion: 'world',
        facing: -1,
        pos: { x: spec.x, y: spec.y },
        stats: { hp: spec.hp, maxHp: spec.hp, level: 70, physicalAtk: spec.attackDamage, defense: spec.pdef, block },
        body: { hw: Math.round(16 * spec.scale), hd: Math.round(9 * spec.scale), z0: 0, z1: Math.round(58 * spec.scale) },
      });
      const ai = createMonsterAi(spec.role, { attackDamage: spec.attackDamage });
      if (run.dungeonId === 'pirates-train') initPirate(entity, ai);
      if (isOtherworld(run.dungeonId)) initRift(entity, ai, run.dungeonId, run.roomIndex, clone);
      if (run.dungeonId === VILLAGE) initVillage(entity, ai, run.completed, clone);
      const shape = spec.role === 'boss' && run.dungeonId === 'ghost-train' ? 'ghost' : 'humanoid';
      const skinKey = `m_${shape}_${spec.palette.body.toString(16)}_${spec.palette.accent.toString(16)}_${Math.round(spec.scale * 100)}`;
      const skin = skinFromGreybox(skinKey, {
        width: Math.round(44 * spec.scale),
        height: Math.round(64 * spec.scale),
        body: spec.palette.body,
        dark: spec.palette.dark,
        accent: spec.palette.accent,
        shape,
      });
      const art = ghostArtFor(run.dungeonId, spec.name);
      const view = new MonsterView(this, this.actors, skin, this.projection, entity, spec.role, art);
      this.monsters.set(entity.id, { entity, ai, view, spec });
      if (spec.role === 'boss') {
        this.bossIntro = { tick: 0, bossX: entity.pos.x };
        this.room?.layout(entity.pos.x);
      }
    }
  }

  private clearMonstersAndGate(): void {
    this.endBossIntro();
    for (const active of this.monsters.values()) {
      active.view.destroy();
      this.world.remove(active.entity.id);
    }
    this.monsters.clear();
    this.clearDrops();
    this.insideGate = false;
    this.clearGates();
  }

  private clearGates(): void {
    for (const gate of this.roomGates) gate.destroy();
    this.roomGates.length = 0;
  }

  private stepMonsters(dt: number): void {
    if (!this.dungeonRun) return;
    if (isOtherworld(this.dungeonRun.dungeonId)) stepRiftRoom(this.monsters.values());
    for (const active of this.monsters.values()) {
      if (active.diedAt !== undefined) {
        if (this.world.tick - active.diedAt >= CORPSE_TICKS) {
          active.view.destroy();
          this.world.remove(active.entity.id);
          this.monsters.delete(active.entity.id);
        }
        continue;
      }
      const phase = enterCaptainPhase(active.entity, active.ai, this.dungeonRun.completed);
      if (phase) {
        if (phase.summon) this.spawnGroup(pirateReinforcements());
        this.hud?.showPickup({ gold: false, color: '#7eefff', text: ['逆潮罗盘', phase.summon ? '援军登船' : '', phase.shield ? '潮盾展开' : '',
          !phase.shield && !phase.summon ? '罗盘失效' : ''].filter(Boolean).join(' · ') });
      }
      stepMonsterAi(this.world, active.entity, this.hero, active.ai, dt);
      const rift = active.ai.rift;
      if (rift?.summon && isAlive(active.entity)) {
        const name = rift.summon;
        rift.summon = '';
        if (active.ai.role === 'boss') this.hud?.showPickup({gold:false,color:'#ffda85',text:rift.city ? '龙卫降临 · 躲避晶雨' : '战车瓦解 · 躲避落雷'});
        const count = [...this.monsters.values()].filter(m => m.ai.rift?.clone && isAlive(m.entity)).length;
        const dirs = active.ai.role === 'boss' ? [-1,1] : [1];
        this.spawnGroup(dirs.slice(0, Math.max(0, 4-count)).map(dir => ({ ...active.spec, name, role:'mob',
          x: Phaser.Math.Clamp(this.hero.pos.x + dir*145,DEFAULT_BOUNDS.minX,DEFAULT_BOUNDS.maxX),
          y: this.hero.pos.y, scale:1, hp:1600, attackDamage:105 })), true);
      }
      const village = active.ai.village;
      if (village?.summon) {
        village.summon = false;
        this.spawnGroup([-1, 1].map(dir => ({ ...active.spec, name: '染疫盗贼', role: 'mob',
          x: Phaser.Math.Clamp(village.x + 110 * dir, DEFAULT_BOUNDS.minX, DEFAULT_BOUNDS.maxX),
          y: village.y, scale: 1, hp: 850, attackDamage: 85 })), true);
      }
      if (village?.clone && village.time >= 360) {
        active.view.destroy();
        this.world.remove(active.entity.id);
        this.monsters.delete(active.entity.id);
      }
    }
  }

  private onMonsterDied(active: ActiveMonster): void {
    if (active.diedAt !== undefined) return;
    active.diedAt = this.world.tick;
    if (active.ai.village?.clone || active.ai.rift?.clone) return;
    if (!this.projection) return;
    const dungeonId = this.dungeonRun?.dungeonId;
    const drops = rollMonsterDrops(
      this.lootRng,
      active.ai.role,
      active.entity.pos.x,
      active.entity.pos.y,
      EQUIPMENT_REGISTRY,
      () => this.dropSeq++,
      this.hero.level,
      this.dungeonRun && currentRoomPlan(this.dungeonRun).isBoss ? dungeonId : undefined,
      {
        dungeonCategory: dungeonId && isOtherworld(dungeonId) ? 'otherworld' : 'normal',
        characterId: this.characterId,
      },
    );
    for (const drop of drops) {
      this.groundDrops.push(drop);
      this.lootView.add(drop);
    }
  }

  private stepDrops(dt: number): void {
    if (this.groundDrops.length === 0) return;
    stepGroundDrops(this.groundDrops, dt);
    const picked = collectNearbyDrops(this.groundDrops, this.hero.pos.x, this.hero.pos.y, 64);
    for (const drop of picked) {
      this.applyDropReward(drop);
    }
    if (picked.length > 0) this.groundDrops = this.groundDrops.filter((d) => !d.collected);
  }

  private applyDropReward(drop: GroundDrop): void {
    const bag = flow.bagFor(this.characterId);
    if (drop.kind === 'gold') bag.addGold(drop.amount);
    else if (drop.kind === 'hp_potion') this.hpPotions += drop.amount;
    else if (drop.kind === 'mp_potion') this.mpPotions += drop.amount;
    else if (drop.kind === 'material' && drop.itemId) bag.addMaterial(drop.itemId, drop.amount);
    else if (drop.kind === 'equipment' && drop.itemId) bag.add(drop.itemId);

    const pos = this.hero.pos;
    this.hud?.showPickup(lootCaption(drop));
    this.lootView.pick(drop, pos.x, (this.room?.groundY ?? 0) + pos.y - pos.z);
  }

  private clearDrops(): void {
    this.hud?.clearPickups();
    this.lootView.clear();
    this.groundDrops = [];
  }

  private tickDungeonProgress(): void {
    const run = this.dungeonRun;
    if (!run || run.cleared) return;
    // 等最后一只怪物完成死亡淡出，同时检查战斗世界内的额外敌人。
    if (!roomIsEmpty(this.monsters.size, this.world.entities)) {
      this.clearDelayTicks = -1;
      this.clearGates();
      return;
    }
    if (!isAlive(this.hero)) return;
    if (this.clearDelayTicks > 0) {
      this.clearDelayTicks--;
      if (this.clearDelayTicks === 0) {
        advanceDungeonRoom(run);
        this.session?.requestClear();
      }
      return;
    }

    if (currentRoomPlan(run).isBoss) {
      if (this.clearDelayTicks < 0) {
        this.clearDelayTicks = 75;
        this.session?.setRoom(run.roomIndex, roomStatesOf(run), '领主已击败！拾取战利品…');
      }
      return;
    }

    if (!this.roomGates.length) {
      const exits = roomExits(run);
      this.roomGates = exits.map(exit => new RoomGate(this, exit));
      this.insideGate = exits.some(exit => atRoomExit(exit, this.hero.pos));
      if (run.dungeonId === 'pirates-train' && (run.roomIndex === LOOKOUT || run.roomIndex === TIDE)) {
        this.hud?.showPickup({ gold: false, color: '#7eefff', text: run.roomIndex === LOOKOUT ? '援军信号已切断' : '船长潮盾已解除' });
      }
      if (run.dungeonId === VILLAGE && [BELL, CISTERN].includes(run.roomIndex)) {
        if (run.roomIndex === CISTERN) this.room?.purifyCistern();
        this.hud?.showPickup({ gold: false, color: '#91ffe1', text: run.roomIndex === BELL ? '丧钟沉寂 · 祭坛震波解除' : '水源净化 · 祭坛毒池解除' });
      }
      const message = exits.length > 1 ? '金色主线 · 青色支线' : '房间已清空 · 前往光门';
      this.session?.setRoom(run.roomIndex, roomStatesOf(run), message);
      return;
    }

    const gate = this.roomGates.find(g => atRoomExit(g.exit, this.hero.pos));
    const entered = gate && !this.insideGate;
    this.insideGate = !!gate;
    if (entered && gate) {
      const previous = run.roomIndex;
      if (!advanceDungeonRoom(run, gate.exit.target)) return;
      const returning = run.roomIndex < previous;
      if ((run.dungeonId === VILLAGE || run.dungeonId === 'pirates-train') && gate.exit.direction !== 'right' && !returning) this.savedDrops.set(previous, this.groundDrops);
      this.hero.pos.x = returning ? gate.exit.x : 130;
      this.hero.pos.y = 70;
      this.hero.vel.x = 0;
      this.hero.vel.y = 0;
      resetGaitTracker(this.heroGait);
      this.cameras.main.scrollX = returning
        ? Math.max(0, ROOM.width - this.cameras.main.displayWidth)
        : 0;
      this.switchStageTheme(themeForDungeonRoom(run.dungeonId, run.roomIndex).id);
      this.spawnRoomMonsters();
    }
  }

  private switchStageTheme(themeId: string): void {
    if (this.room?.theme.id === themeId) return;
    this.room?.destroy();
    this.room = new PixelStage(this, themeId, DUNGEON_STAGE);
    this.room.sync(this.cameras.main.scrollX, 0);
  }

  private usePotion(kind: 'hp' | 'mp'): boolean {
    if (this.bossIntro || !isAlive(this.hero) || flow.currentScreen !== 'game') return false;
    if (kind === 'hp') {
      if (this.hpPotions <= 0 || this.hero.hp >= this.hero.maxHp) return false;
      this.hpPotions--;
      const heal = Math.round(this.hero.maxHp * 0.35);
      this.hero.hp = Math.min(this.hero.maxHp, this.hero.hp + heal);
      this.effects?.playPotionHeal(this.hero.pos.x, this.hero.pos.y, this.hero.pos.z, 'hp', heal);
      return true;
    }
    if (this.mpPotions <= 0 || this.hero.mp >= this.hero.maxMp) return false;
    this.mpPotions--;
    const restore = Math.round(this.hero.maxMp * 0.35);
    this.hero.mp = Math.min(this.hero.maxMp, this.hero.mp + restore);
    this.effects?.playPotionHeal(this.hero.pos.x, this.hero.pos.y, this.hero.pos.z, 'mp', restore);
    return true;
  }

  // ---------- 表现 ----------

  private bindKeyboard(): void {
    const keyboard = this.input.keyboard;
    if (keyboard) {
      // Tab（焦点切换）与 F1–F5（浏览器帮助等）只给切页 / 换武器用，不让浏览器处理
      keyboard.addCapture('SPACE,UP,DOWN,LEFT,RIGHT,TAB,F1,F2,F3,F4,F5');
      const onKeyDown = (event: KeyboardEvent): void => {
        if (!event.repeat && event.code === 'Digit1') {
          this.usePotion('hp');
          return;
        }
        if (!event.repeat && event.code === 'Digit2') {
          this.usePotion('mp');
          return;
        }
        if (!this.bossIntro && this.handleSwordmasterKey(event)) return;
        // 狂战士专属手搓与左 Ctrl 持续大吸（战斗画面且无弹窗时接管；倒地按 Space 保留给受身蹲伏）
        if (!this.bossIntro && this.berserker && flow.currentScreen === 'game' && !flow.currentPanel) {
          const now = performance.now();
          if (!event.repeat && event.code === 'ArrowDown') this.bzLastDownPressMs = now;
          if (!event.repeat && event.code === 'ArrowUp') {
            this.bzPrevUpPressMs = this.bzLastUpPressMs;
            this.bzLastUpPressMs = now;
          }
          if (event.code === 'ControlLeft') {
            const ctrlAction = this.keybinds.command.includes('ControlLeft') ? 'command' : undefined;
            const ctrlSlotSkill = ctrlAction ? this.hero.skills?.slots[13] : null;
            // 若玩家已把左 Ctrl 槽配置为非大吸技能，则放行给全职业技能栏释放；否则保留狂战士按住大吸操作
            if (!ctrlSlotSkill || ctrlSlotSkill === 'bz_daxi') {
              event.preventDefault();
              if (!event.repeat) {
                this.bzCtrlHeld = true;
                this.bzCtrlJustPressed = true;
              }
              return;
            }
          }
          if (!event.repeat && event.code === 'Space' && this.hero.state !== 'down') {
            // ↑↑ + Space：死亡抗拒
            if (now - this.bzPrevUpPressMs <= 480 && now - this.bzLastUpPressMs <= 480) {
              event.preventDefault();
              this.bzPendingCmdSkill = BZ.siwangKangju;
              this.bzPrevUpPressMs = -10_000;
              return;
            }
            // ↓ + Space：魔狱血刹（首次背巨剑，再次砸地喷发暗红熔岩）
            const downActive = this.keys.held.has('down') || now - this.bzLastDownPressMs <= 380;
            if (downActive) {
              event.preventDefault();
              this.bzPendingCmdSkill = BZ.moyuXuesha;
              return;
            }
          }
        }
        // 阿修罗手搓指令（→+Space 刀魂之卡赞 / ←+→+Space 一觉暗天波动眼开&爆 / ↓+Space 天雷·降魔杵巨剑砸击）
        if (!this.bossIntro && this.asura && flow.currentScreen === 'game' && !flow.currentPanel) {
          const now = performance.now();
          if (!event.repeat && event.code === 'ArrowLeft') this.asLastLeftPressMs = now;
          if (!event.repeat && event.code === 'ArrowRight') this.asLastRightPressMs = now;
          if (!event.repeat && event.code === 'ArrowDown') this.asLastDownPressMs = now;
          if (!event.repeat && event.code === 'Space' && this.hero.state !== 'down') {
            // 1. ← + → + Space（或 → + ← + Space）：一觉暗天波动眼（开启变身 / 再次按键满屏蓝瞳开眼爆炸）
            const bothLR =
              now - this.asLastLeftPressMs <= 540 &&
              now - this.asLastRightPressMs <= 540 &&
              Math.abs(this.asLastRightPressMs - this.asLastLeftPressMs) <= 460;
            if (bothLR) {
              event.preventDefault();
              this.asPendingCmdSkill = AS.antian;
              this.asLastLeftPressMs = -10_000;
              this.asLastRightPressMs = -10_000;
              return;
            }
            // 2. ↓ + Space：天雷·降魔杵主动巨剑砸击（前 4 身位爆炸，CD 40s，不影响雷云自动攻击）
            const downActive = this.keys.held.has('down') || now - this.asLastDownPressMs <= 380;
            if (downActive) {
              event.preventDefault();
              this.asPendingCmdSkill = AS.tianleiJiangmo;
              this.asLastDownPressMs = -10_000;
              return;
            }
            // 3. → + Space：刀魂之卡赞（鬼剑士通用红阵）
            const rightActive = this.keys.held.has('right') || now - this.asLastRightPressMs <= 380;
            if (rightActive) {
              event.preventDefault();
              this.asPendingCmdSkill = AS.kazan;
              this.asLastRightPressMs = -10_000;
              return;
            }
          }
        }
        // 全职业左 Ctrl 技能键防护：避免浏览器组合快捷键抢占输入
        if (event.code === 'ControlLeft' || (event.ctrlKey && flow.currentScreen === 'game' && !flow.currentPanel)) {
          event.preventDefault();
        }
        // 按当前角色的键位表分发（改键后立即生效；规则层只认动作名）
        pressCode(this.keys, event.code, this.keybinds);
      };
      const onKeyUp = (event: KeyboardEvent): void => {
        if (event.code === 'ControlLeft') this.bzCtrlHeld = false;
        releaseCode(this.keys, event.code);
      };
      keyboard.on('keydown', onKeyDown);
      keyboard.on('keyup', onKeyUp);
      this.cleanups.push(() => {
        keyboard.off('keydown', onKeyDown);
        keyboard.off('keyup', onKeyUp);
      });
    }
    const onBlur = (): void => {
      releaseAll(this.keys);
      resetGaitTracker(this.heroGait);
      this.bzCtrlHeld = false;
    };
    this.game.events.on(Phaser.Core.Events.BLUR, onBlur);
    this.cleanups.push(() => {
      this.game.events.off(Phaser.Core.Events.BLUR, onBlur);
    });
  }

  private mountTouch(): void {
    // t13：技能虚拟键（快捷栏 2 + 指令槽）键面 = 技能名短名，空槽变淡；与 HUD 上行同一批技能
    const skillKeys = touchSkillLabels(this.hero.skills?.slots ?? [], (id) => SKILL_REGISTRY.get(id)?.name);
    this.cleanups.push(
      mountTouchControls(
        getUiRoot(),
        {
          press: (action) => pressAction(this.keys, action),
          release: (action) => releaseAction(this.keys, action),
        },
        skillKeys,
      ),
    );
  }

  /** 调试：仅在显式开启攻击框调试（?debugBoxes=1）时画出攻击框，正常战斗隐藏以避免出现白色小方框 */
  private drawDebugBoxes(): void {
    const g = this.debugBoxes;
    if (!g || !this.room) return;
    g.clear();
    if (typeof window === 'undefined' || !new URLSearchParams(window.location.search).has('debugBoxes')) return;
    const gy = this.room.groundY;
    for (const cast of this.world.casts.values()) {
      const info = phaseAt(cast.def.frame, cast.frame, cast.hits);
      if (info.phase !== 'active' || !cast.def.range) continue;
      const box = this.world.attackBoxOf(this.hero, cast.def);
      if (!box) continue;
      const top = gy + box.cy - box.hd - box.z1;
      const bottom = gy + box.cy + box.hd - box.z0;
      g.lineStyle(1, 0xffffff, 0.45).strokeRect(box.cx - box.hw, top, box.hw * 2, bottom - top);
    }
  }

  private endBossIntro(): void {
    if (!this.bossIntro) return;
    const camera = this.cameras.main;
    camera.scrollX = edgePushScrollX(camera.scrollX, this.hero.pos.x, camera.displayWidth, ROOM.width);
    this.bossIntro = undefined;
  }

  private syncView(delta: number, snap: boolean): void {
    const camera = this.cameras.main;
    if (this.bossIntro) {
      const { tick, bossX } = this.bossIntro;
      camera.scrollX = bossIntroScrollX(tick, camera.displayWidth, this.hero.pos.x, bossX);
    } else {
      // 边缘触发推屏：人物在视口中央安全区活动时镜头完全静止，仅在靠近左右边缘继续移动时 1:1 推出新场景
      camera.scrollX = edgePushScrollX(camera.scrollX, this.hero.pos.x, camera.displayWidth, ROOM.width);
    }
    void snap;
    this.room?.sync(camera.scrollX, delta);

    if (this.heroView && this.projection) {
      this.heroView.sync(this.hero, this.heroCastPose(), this.projection, this.heroGait.gait);
      // 狂战士高速冲刺 / 技能施放 / 柔化取消残影拖尾（轻量 2~3 道半透明红/暗金分身）
      if (this.berserker && isAlive(this.hero)) {
        const bzProfile = this.berserker.profileOf(this.hero);
        const softTick = bzProfile?.lastSoftCancelTick ?? -1;
        if (softTick >= 0 && softTick !== this.lastSoftCancelGhostTick) {
          this.lastSoftCancelGhostTick = softTick;
          this.lastAfterimageTick = this.world.tick;
          this.heroView.spawnAfterimage(0xffa424, 0.66, 240, 1.05);
        } else {
          const activeCast = this.world.casts.get(this.hero.id);
          const castBase = activeCast ? baseSkillId(activeCast.skillId) : '';
          const isFastSkill =
            castBase === BZ.triple ||
            castBase === BZ.bengshan ||
            castBase === BZ.xuejian ||
            castBase === BZ.dabeng ||
            castBase === BZ.backstep ||
            castBase === BZ.xuemoShitian ||
            castBase === BZ.nuqi ||
            castBase === BZ.xueqiBaofa ||
            castBase === BZ.yuxueZhinu ||
            castBase === BZ.moshaXueyun;
          const isRunning = this.hero.state === 'move' && this.heroGait.gait === 'run';
          const interval = isFastSkill ? 3 : 5;
          if ((isFastSkill || isRunning) && this.world.tick - this.lastAfterimageTick >= interval) {
            this.lastAfterimageTick = this.world.tick;
            const useGoldTint = isFastSkill && (this.world.tick % 2 === 0);
            this.heroView.spawnAfterimage(useGoldTint ? 0xff7c24 : 0xe01c2c, isFastSkill ? 0.54 : 0.36, isFastSkill ? 200 : 160, 1.02);
          }
        }
      }
      if (this.asura && isAlive(this.hero)) {
        const asProfile = this.asura.profileOf(this.hero);
        const softTick = asProfile?.lastSoftCancelTick ?? -1;
        if (softTick >= 0 && softTick !== this.asLastSoftCancelGhostTick) {
          this.asLastSoftCancelGhostTick = softTick;
          this.lastAfterimageTick = this.world.tick;
          this.heroView.spawnAfterimage(0x9ceeff, 0.72, 240, 1.06);
        }
      }
      this.heroAppearance?.sync(
        flow.appearanceFor(this.characterId),
        this.hero.pos.x,
        this.hero.pos.y,
        this.hero.pos.z,
        this.hero.facing,
        this.time.now,
        this.hero.state === 'dead',
        this.hero.state === 'move' ? this.heroGait.gait : 'idle',
      );
    }
    for (const view of this.dummies.values()) view.sync(false);
    for (const m of this.monsters.values()) {
      const age = m.diedAt === undefined ? 0 : this.world.tick - m.diedAt;
      m.view.sync(m.ai, Math.max(0, Math.min(1, (CORPSE_TICKS - age) / FADE_TICKS)), age);
    }
    for (const gate of this.roomGates) gate.sync(this.room?.groundY ?? 0, this.world.tick);
    const canShowLootOverlay =
      (flow.currentScreen === 'game' || (flow.currentScreen === 'result' && Boolean(this.dungeonRun?.cleared))) &&
      !flow.currentPanel;
    if (!canShowLootOverlay) this.lootView.hidePreview();
    const nearestEquip =
      canShowLootOverlay && isAlive(this.hero)
        ? findNearestEquipmentDrop(this.groundDrops, this.hero.pos.x, this.hero.pos.y, 76)
        : undefined;
    this.lootView.sync(this.room?.groundY ?? 0, nearestEquip?.id);
    this.projection?.apply();
    this.effects?.sync(this.world);
    this.drawDebugBoxes();
  }

  private updateHud(delta: number): void {
    this.hudElapsedMs += delta;
    if (this.hudElapsedMs < 100) return;
    this.hudElapsedMs = 0;
    const skills: HudSkill[] = [];
    const slots = this.hero.skills?.slots ?? [];
    const hasWanjianAura = this.hero.buffs.has('sm_wanjian_aura');
    for (let i = 0; i < SLOT_COUNT; i++) {
      const id = slots[i];
      const def = id ? SKILL_REGISTRY.get(id) : undefined;
      const isWanjianReady = !!id && id.split('@')[0] === 'sm_wanjian' && hasWanjianAura;
      const cooldownTicks = isWanjianReady ? 0 : id ? (this.hero.skills?.remaining(id) ?? 0) : 0;
      skills.push({
        name: def?.name ?? '—',
        icon: def ? skillIconFor(def.id, def.type) : undefined,
        assigned: !!def,
        cooldownTicks,
        cooldownMaxTicks: def?.cooldownTicks ?? 0,
        affordable: isWanjianReady || !def || this.hero.mp >= def.mpCost,
        activeReady: isWanjianReady,
      });
    }
    const session = this.session;
    session?.setTick(this.world.tick);
    const buffs: HudBuff[] = this.hero.buffs.all().map((buff) => {
      const def = BUFF_REGISTRY.get(buff.defId);
      return {
        id: buff.defId,
        name: def?.name ?? buff.defId,
        remainingTicks: buff.permanent ? 0 : buff.remainingTicks,
        durationTicks: buff.permanent ? 0 : (def?.durationTicks ?? 0),
        stacks: buff.stacks,
      };
    });
    const stats = session?.stats;
    const launch = session?.launch;
    const bossMonster = [...this.monsters.values()].find((m) => m.ai.role === 'boss' && isAlive(m.entity));
    this.hud?.update({
      stage: launch?.dungeonName ?? '修炼道场',
      weapon: this.swordmaster ? WEAPON_NAMES[this.swordmaster.rules.weaponOf(this.hero)] : undefined,
      level: flow.characterLevelFor(this.characterId) ?? GRADUATION_STATS[this.characterId].level,
      exp: flow.questStateFor(this.characterId).exp,
      hp: this.hero.hp,
      maxHp: this.hero.maxHp,
      mp: this.hero.mp,
      maxMp: this.hero.maxMp,
      skills,
      buffs,
      boss: bossMonster ? { name: (currentRoomPlan(this.dungeonRun!).isSubBoss ? '副首领 · ' : '') + bossMonster.entity.name, hp: bossMonster.entity.hp, maxHp: bossMonster.entity.maxHp } : undefined,
      potions: { hp: this.hpPotions, mp: this.mpPotions },
      combo: stats ? { count: stats.combo, idleTicks: stats.comboIdleTicks, windowTicks: COMBO_WINDOW_TICKS } : undefined,
      trainingDamage: launch?.dungeonId === 'training' && stats
        ? { combo: stats.comboDamage, total: stats.damageDealt } : undefined,
      map: session ? {
        dungeonId: this.dungeonRun?.dungeonId,
        rooms: session.rooms,
        index: session.roomIndex,
        bossIndex: this.dungeonRun?.rooms.findIndex((room) => room.isBoss),
        x: (this.hero.pos.x - DEFAULT_BOUNDS.minX) / (DEFAULT_BOUNDS.maxX - DEFAULT_BOUNDS.minX),
        y: (this.hero.pos.y - DEFAULT_BOUNDS.minY) / (DEFAULT_BOUNDS.maxY - DEFAULT_BOUNDS.minY),
      } : undefined,
      keybinds: this.keybinds,
    });
  }

  /** 当前施放的阶段（表现层用：含帧号 / 蓄力 / 段数 / 武器类型，供暗夜孤影精细动画映射） */
  private heroCastPose(): CastPose | undefined {
    const cast = this.world.casts.get(this.hero.id);
    if (!cast) return undefined;
    const phase = phaseAt(cast.def.frame, cast.frame, cast.hits).phase;
    const style = cast.def.type === 'buff' || cast.def.type === 'sustained' || cast.def.type === 'area' || cast.def.type === 'grab' ? 'cast' : 'melee';
    return {
      phase,
      style,
      skillId: cast.skillId,
      frame: cast.frame,
      chargedTicks: cast.chargedTicks,
      hits: cast.hits,
      weapon: this.swordmaster?.rules.weaponOf(this.hero),
    };
  }

  private layout(): void {
    applyGameplayZoom(this);
    this.room?.layout();
    const camera = this.cameras.main;
    camera.scrollX = this.bossIntro
      ? bossIntroScrollX(this.bossIntro.tick, camera.displayWidth, this.hero.pos.x, this.bossIntro.bossX)
      : edgePushScrollX(camera.scrollX, this.hero.pos.x, camera.displayWidth, ROOM.width);
    this.room?.sync(camera.scrollX, 0);
    this.projection?.apply();
  }

  /** 进图自动开启本职业核心 Buff（持续时间无限 ∞）并弹出专属高清 Cut-in 插画 */
  private applyAutoOpeningBuffs(characterId: string): void {
    let title = '';
    if (this.swordmaster) {
      this.swordmaster.applyPersistentBuffs(this.hero, { permanent: true });
      title = '破极兵刃 · 刀魂之卡赞';
    } else if (this.berserker) {
      this.berserker.applyPermanentOpeningBuffs(this.hero);
      title = '暴走 · 血之狂暴 · 嗜血';
    } else if (this.asura) {
      this.asura.applyPermanentOpeningBuffs(this.hero);
      title = '波动刻印 · 杀意波动 · 降魔雷云';
    } else if (this.soulBender) {
      title = '残影之凯贾 · 鬼神契约';
    } else if (this.ghostblade) {
      title = '双魂共鸣 · 幻鬼降临';
    } else if (this.launcher) {
      this.launcher.applyPermanentOpeningBuffs(this.hero);
      title = '潜能爆发 · 卫星定位';
    } else if (this.elementalist) {
      this.elementalist.applyPermanentOpeningBuffs(this.hero);
      title = '元素点燃 · 魔法秀';
    } else if (characterId === 'asura') {
      title = '波动刻印 · 杀意波动';
    }
    if (!title) return;
    const timer = this.time.delayedCall(80, () => {
      if (!this.sys?.isActive()) return;
      this.effects?.playBuffCutin(characterId, title, 'left');
    });
    this.cleanups.push(() => timer.remove(false));
  }

  private teardown(): void {
    this.scale.off(Phaser.Scale.Events.RESIZE, this.layout, this);
    this.session?.dispose();
    this.session = undefined;
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    this.effects?.destroy();
    this.effects = undefined;
    this.hud?.destroy();
    this.hud = undefined;
    this.heroAppearance?.destroy();
    this.heroAppearance = undefined;
    this.heroView?.destroy();
    this.heroView = undefined;
    for (const view of this.dummies.values()) view.destroy();
    this.dummies.clear();
    this.clearMonstersAndGate();
    this.dungeonRun = null;
    this.respawnQueue = [];
    this.simEvents.clear();
    this.room?.destroy();
    this.room = undefined;
    this.projection = undefined;
    this.swordmaster = undefined;
    this.berserker = undefined;
    this.asura = undefined;
    this.soulBender = undefined;
    this.ghostblade = undefined;
    this.launcher = undefined;
    this.elementalist = undefined;
    this.asPendingCmdSkill = undefined;
    this.asLastSoftCancelGhostTick = -1;
    this.berserkerPageIndex = 0;
    this.bzCtrlHeld = false;
    this.bzCtrlJustPressed = false;
    this.bzPendingCmdSkill = undefined;
    this.autoFireTicks.clear();
    this.bufferedCast = null;
    setPlaytestTarget(null);
  }

  // ---------- OhMyGame 试玩桥 ----------

  snapshot(): unknown {
    const frame = readFrame(this.keys);
    return {
      scene: 'game',
      screen: flow.currentScreen,
      tick: this.world.tick,
      seed: this.seed,
      appearanceKey: flow.appearanceFor(this.characterId).cacheKey,
      launch: this.session?.launch,
      run: this.session
        ? {
            kills: this.session.stats.kills,
            combo: this.session.stats.combo,
            maxCombo: this.session.stats.maxCombo,
            elapsedTicks: this.session.stats.elapsedTicks,
            cleared: this.session.stats.cleared,
            dead: this.session.stats.dead,
            rooms: [...this.session.rooms],
            roomIndex: this.session.roomIndex,
            buffs: this.hero.buffs.all().map((buff) => ({ id: buff.defId, stacks: buff.stacks, remainingTicks: buff.remainingTicks })),
          }
        : null,
      player: {
        id: this.hero.id,
        x: this.hero.pos.x,
        y: this.hero.pos.y,
        z: this.hero.pos.z,
        vx: this.hero.vel.x,
        vy: this.hero.vel.y,
        vz: this.hero.vel.z,
        facing: this.hero.facing,
        onGround: this.hero.onGround,
        state: this.hero.state,
        gait: this.heroGait.gait,
        hp: this.hero.hp,
        maxHp: this.hero.maxHp,
        mp: this.hero.mp,
      },
      input: { moveX: frame.moveX, moveY: frame.moveY },
      // 剑魂：当前技能页 / 武器（null = 其它角色）
      loadout: this.loadoutState(),
      combat: {
        hitStopTicks: this.world.hitStopTicks,
        hitStopCount: this.world.hitStopCount,
        lastHit: this.world.lastHit,
        casting: [...this.world.casts.values()].map((cast) => ({ skillId: cast.skillId, frame: cast.frame, chargedTicks: cast.chargedTicks })),
        cooldowns: this.hero.skills?.cooldownSnapshot() ?? {},
        projectiles: this.world.projectiles.length,
        areas: this.world.areas.length,
      },
      dummies: [...this.dummies.values()].map((view) => ({ id: view.entity.id, x: view.entity.pos.x, y: view.entity.pos.y, z: view.entity.pos.z, hp: view.entity.hp, maxHp: view.entity.maxHp, state: view.entity.state, hitstunTicks: view.entity.hitstunTicks })),
      monsters: [...this.monsters.values()].map((m) => ({ id: m.entity.id, name: m.entity.name, role: m.ai.role, x: m.entity.pos.x, y: m.entity.pos.y, hp: m.entity.hp, maxHp: m.entity.maxHp, state: m.entity.state })),
      drops: this.groundDrops.map((d) => ({ id: d.id, kind: d.kind, label: d.label, rarity: d.rarity, x: d.x, y: d.y, z: d.z })),
      potions: { hp: this.hpPotions, mp: this.mpPotions },
      roomGateOpen: this.roomGates.length > 0,
      bossIntroTick: this.bossIntro?.tick ?? null,
      roomExits: this.roomGates.map(g => g.exit),
      roomExit: this.roomGates[0]?.exit ?? null,
      room: { width: ROOM.width, depth: ROOM.depth, bounds: DEFAULT_BOUNDS, themeId: this.room?.theme.id ?? null },
      view: { width: this.scale.width, height: this.scale.height, zoom: this.cameras.main.zoom, groundY: this.room?.groundY ?? 0, scrollX: this.cameras.main.scrollX, damageTexts: this.countDamageTexts() },
      tuning: this.resolved,
    };
  }

  private countDamageTexts(): number {
    let count = 0;
    this.children.list.forEach((child) => {
      if (child instanceof Phaser.GameObjects.Text) count++;
    });
    return count;
  }

  reset(): void {
    this.scene.restart();
  }

  setSeed(seed: number): void {
    this.seed = seed >>> 0;
    this.world.reseed(this.seed);
    this.lootRng = createRng((this.seed + 13) >>> 0);
  }

  /** 按真实时间推进规则（自动试玩用），不受单帧补帧上限影响 */
  step(milliseconds: number): void {
    let remaining = Math.max(0, Number.isFinite(milliseconds) ? milliseconds : 0);
    const stepMs = this.stepper.stepMs;
    while (remaining > 0) {
      const slice = Math.min(remaining, stepMs * this.stepper.maxCatchUp);
      remaining -= slice;
      let steps = this.stepper.advance(slice);
      while (steps-- > 0) this.simStep();
    }
    this.syncView(0, true);
  }
}
