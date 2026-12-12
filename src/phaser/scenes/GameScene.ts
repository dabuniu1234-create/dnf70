import Phaser from 'phaser';
import { BUFF_REGISTRY } from '../../data/buffs';
import { AS, asuraPassiveLayer } from '../../data/characters/asura';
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
  isAlive,
  isStunned,
  phaseAt,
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
import { RARITY_COLORS, type Rarity } from '../../sim/equipment';
import { canCancelAt } from '../../sim/core/frame-data';
import type { Keybinds } from '../../sim/keybinds';
import { createBerserkerWorld, type BerserkerCombatWorld } from '../../sim/skills/berserker';
import {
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
import { DEFAULT_CHARACTER_ID, MAX_FATIGUE, readGameLaunch } from '../../ui/flow-data';
import { createHud, type Hud, type HudBuff, type HudSkill } from '../../ui/overlay';
import { actionHint, type KeyHint } from '../../ui/keys';
import { COMBO_WINDOW_TICKS } from '../../ui/run-stats';
import { mountTouchControls, touchSkillLabels } from '../../ui/touch';
import { SCENE_KEYS } from '../config';
import { applyGameplayZoom, PixelStage } from '../pixel/stage';
import { themeForDungeon } from '../pixel/themes';
import { HeroAppearanceOverlay } from '../pixel/actor-appearance';
import { ActorLibrary } from '../pixel/actor-library';
import { skinForCharacter, type ActorSkin } from '../pixel/actor';
import type { CastPose } from '../pixel/actor-view';
import { requireTuning } from '../runtime';
import { queueAppearanceArt, queueCombatFx, queueHeroArt, queueStageArt, trackSceneLoading } from '../scene-assets';
import { StageProjection, type Placed } from '../ysort';
import { DummyView, HeroView, MonsterView, skinFromGreybox } from '../combat-view/actors';
import { CombatEffects } from '../combat-view/effects';

const DEFAULT_SEED = 70;
/** 剑魂训练场：换武器键 F1–F5 对应 WEAPON_TYPES 的顺序 */
const WEAPON_KEY_RE = /^F([1-5])$/;
/** t13：战斗中开 DOM 面板的动作（I / K / M / J，键位随角色键位表）；simStep 转发给 flow 的 GameSession.requestPanel */
const PANEL_ACTIONS: readonly Parameters<GameSession['requestPanel']>[0][] = ['inventory', 'skillPanel', 'map', 'codex'];

interface Respawn {
  ticks: number;
  pos: Vec3;
  deadId: number;
}

interface ActiveMonster {
  entity: CombatEntity;
  ai: MonsterAiState;
  view: MonsterView;
  spec: MonsterSpawnSpec;
}

interface DropViewEntry {
  drop: GroundDrop;
  gfx: Phaser.GameObjects.Graphics;
  label: Phaser.GameObjects.Text;
  gfxPlaced: Placed;
  labelPlaced: Placed;
}

const RARITY_HEX_COLOR: Readonly<Record<Rarity, string>> = {
  white: '#e2e8f0',
  blue: '#4da3ff',
  purple: '#c58cff',
  inherit: '#c58cff',
  brave: '#ff6668',
  pink: '#ff8ad4',
  ss: '#ffd43b',
};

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
  /** 待落到规则世界的切页 / 换武器请求（keydown 只登记，simStep 执行） */
  private pendingLoadoutIndex?: number;
  private pendingWeapon?: WeaponType;
  private hintsKeybinds: Keybinds | null = null;
  private hintsCache: readonly KeyHint[] = [];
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
  private readonly dropViews = new Map<number, DropViewEntry>();
  private dungeonRun: DungeonRunState | null = null;
  private roomGateOpen = false;
  private roomGateGfx?: Phaser.GameObjects.Graphics;
  private roomGateLabel?: Phaser.GameObjects.Text;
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
    queueStageArt(this, themeForDungeon(launch.dungeonId).id);
    queueHeroArt(this, launch.modelId || launch.characterId, true);
    queueAppearanceArt(this);
    queueCombatFx(this);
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

    // —— 规则世界（剑魂：SwordmasterCombatWorld；狂战士：BerserkerCombatWorld；阿修罗等：通用世界 + 职业被动层） ——
    const worldOptions = { tuning: this.resolved, rng: createRng(this.seed), events: this.simEvents, skills: SKILL_REGISTRY, buffs: BUFF_REGISTRY };
    this.swordmaster = launch.characterId === 'swordmaster' ? createSwordmasterWorld(worldOptions) : undefined;
    this.berserker = launch.characterId === 'berserker' ? createBerserkerWorld(worldOptions) : undefined;
    this.world = this.swordmaster ?? this.berserker ?? new CombatWorld(worldOptions);
    this.pendingLoadoutIndex = undefined;
    this.pendingWeapon = undefined;
    this.hintsKeybinds = null;
    this.hpPotions = 5;
    this.mpPotions = 5;
    this.clearDelayTicks = -1;
    this.roomGateOpen = false;
    // 每次进本独立采样真随机掉落种子，避免副本爆装序列固定（playtest.setSeed 仍可覆盖为确定性种子）
    const lootSeed = ((Date.now() ^ Math.imul(Math.floor(Math.random() * 0xffffffff), 0x9e3779b1)) >>> 0) || 1;
    this.lootRng = createRng(lootSeed);
    this.dropSeq = 1;
    const baseSlots = defaultSlotsFor(launch.characterId);
    const bag = flow.bagFor(launch.characterId);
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
      skills: new SkillRuntime(baseSlots),
      body: { hw: 16, hd: 8, z0: 0, z1: 60 },
    });
    if (this.swordmaster) {
      // 默认使用光剑 + 13 格连招全览页（直接设为光剑不触发开局疾影手 buff）
      this.swordmaster.rules.setWeapon(this.hero.id, 'light');
      this.swordmaster.setLoadout(this.hero, SWORDMASTER_DEFAULT_LOADOUT_ID);
    }
    const savedSlots = flow.configuredSkillSlots(launch.characterId);
    if (savedSlots && this.hero.skills) this.hero.skills.slots.splice(0, this.hero.skills.slots.length, ...savedSlots);

    // —— 表现：像素舞台（按副本主题生成天空 / 远景 / 中景 / 地面）+ 像素小人 ——
    applyGameplayZoom(this);
    this.room = new PixelStage(this, themeForDungeon(launch.dungeonId).id);
    this.actors = new ActorLibrary(this);
    this.actors.preload(this.skin.id, this.skin.palette);
    this.projection = new StageProjection(() => this.room?.groundY ?? 0);
    this.debugBoxes = this.add.graphics().setDepth(-500);
    this.heroView = new HeroView(this, this.actors, this.skin, this.projection, this.hero);
    this.heroAppearance = new HeroAppearanceOverlay(this, this.heroView.actorSprite, this.projection, this.hero.pos);
    this.effects = new CombatEffects(this, () => this.room?.groundY ?? 0, this.simEvents, {
      onHit: (targetId) => {
        this.dummies.get(targetId)?.hitFlash();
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
        const weapon = this.swordmaster?.rules.weaponOf(this.hero);
        this.effects?.playSkillCast(cast.skillId, this.hero.pos.x, this.hero.pos.y, this.hero.pos.z, this.hero.facing, weapon, def?.range?.reach ?? 64);
      }),
      this.simEvents.on('player:jump', (pos) => this.effects?.playDust(pos.x, pos.y, this.hero.facing)),
      this.simEvents.on('player:land', (pos) => this.effects?.playDust(pos.x, pos.y, this.hero.facing)),
    );

    // —— 进图自动开启本职业核心 Buff（持续时间无限 ∞）并弹出专属高清 Cut-in 插画 ——
    this.applyAutoOpeningBuffs(launch.characterId);

    this.bindKeyboard();
    this.mountTouch();
    this.hud = createHud(getUiRoot(), { showReadout: this.resolved.showReadout, onPause: () => this.session?.requestPause() });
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
    // t13：背包 / 技能窗口 / 状态窗口 / 武器图鉴（I / K / M / J）→ DOM 覆盖层面板；战斗不暂停，面板开着时 Esc = 先关面板（flow 处理）
    const panelAction = PANEL_ACTIONS.find((action) => frame.pressed.has(action));
    if (panelAction) {
      endStep(this.keys);
      this.session?.requestPanel(panelAction);
      return;
    }
    const acting = canAct(this.hero) && !this.world.casts.has(this.hero.id);
    if (acting) {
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
      const moveTuning = this.berserker ? this.berserker.tuningFor(this.hero, this.resolved) : this.resolved;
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
    if (this.swordmaster) this.swordmaster.setInputDirection(frame.moveX, frame.moveY);
    const inDungeon = this.dungeonRun !== null && flow.currentScreen === 'game' && flow.currentPanel === null;
    const curCast = this.world.casts.get(this.hero.id);

    // 普攻 X：单按立即施放；仅在副本战斗中支持按住连发（空闲或进入攻击取消窗自动衔接，受攻速控制）
    if (frame.pressed.has('attack')) {
      if (frame.moveX !== 0 && !curCast) this.hero.facing = frame.moveX;
      this.world.tryCast(this.hero.id, 0);
    } else if (inDungeon && frame.held.has('attack')) {
      const readyToStart = canAct(this.hero) && !curCast;
      const readyToChain = !!curCast && curCast.slot === 0 && canCancelAt(curCast.def.frame, curCast.frame, 'attack');
      if (readyToStart || readyToChain) {
        if (frame.moveX !== 0 && readyToStart) this.hero.facing = frame.moveX;
        this.world.tryCast(this.hero.id, 0);
      }
    }

    // 技能槽：单按立即施放；仅在副本战斗中对三段斩 / 五段斩开启按住连发（可随方向键实时转向）
    for (let slot = 1; slot < SLOT_COUNT; slot++) {
      const action = SLOT_ACTIONS[slot]!;
      if (frame.pressed.has(action)) {
        this.world.tryCast(this.hero.id, slot);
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
      if (canStartFresh || canChainSmTriple) {
        this.world.tryCast(this.hero.id, slot);
      }
    }
    endStep(this.keys);
    this.tickRespawns();
    this.stepMonsters(dt);
    this.stepDrops(dt);
    this.world.step(dt, frame.held);
    this.tickDungeonProgress();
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

  /** Tab / Shift+Tab 切技能页、F1–F5 换武器（只在战斗画面且角色是剑魂时接管这些键；返回是否已处理） */
  private handleSwordmasterKey(event: KeyboardEvent): boolean {
    if (!this.swordmaster || flow.currentScreen !== 'game' || !this.hero) return false;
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
    const swordmaster = this.swordmaster;
    if (!swordmaster || !this.hero) return null;
    const count = SWORDMASTER_LOADOUTS.length;
    const current = SWORDMASTER_LOADOUTS.findIndex((loadout) => loadout.id === swordmaster.loadoutIdOf(this.hero));
    const index = current >= 0 ? current : 0;
    const weapon = swordmaster.rules.weaponOf(this.hero);
    return { id: SWORDMASTER_LOADOUTS[index]?.id ?? '', index, count, name: SWORDMASTER_LOADOUTS[index]?.name ?? '', weapon, weaponName: WEAPON_NAMES[weapon] };
  }

  /** 剑魂专属按键提示（切页 / 选页 / 换武器 / 受身）；键位表引用不变时不重建 */
  private swordmasterHints(): readonly KeyHint[] {
    if (this.hintsKeybinds !== this.keybinds) {
      this.hintsKeybinds = this.keybinds;
      this.hintsCache = [
        { keys: ['Tab'], label: '切技能页' },
        { keys: ['F1', 'F2', 'F3', 'F4', 'F5'], label: '换武器' },
        actionHint('recover', '受身', this.keybinds),
      ];
    }
    return this.hintsCache;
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
    for (let i = 0; i < plan.spawns.length; i++) {
      const spec = plan.spawns[i]!;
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
      const view = new MonsterView(this, this.actors, skin, this.projection, entity, spec.role);
      this.monsters.set(entity.id, { entity, ai, view, spec });
    }
    const obj = plan.isBoss ? `击败领主：${plan.name}` : `清空房间：${plan.name}`;
    this.session?.setRoom(run.roomIndex, roomStatesOf(run), obj);
  }

  private clearMonstersAndGate(): void {
    for (const active of this.monsters.values()) {
      active.view.destroy();
      this.world.remove(active.entity.id);
    }
    this.monsters.clear();
    this.clearDrops();
    this.roomGateOpen = false;
    this.roomGateGfx?.destroy();
    this.roomGateGfx = undefined;
    this.roomGateLabel?.destroy();
    this.roomGateLabel = undefined;
  }

  private stepMonsters(dt: number): void {
    if (!this.dungeonRun) return;
    for (const active of this.monsters.values()) {
      stepMonsterAi(this.world, active.entity, this.hero, active.ai, dt);
    }
  }

  private onMonsterDied(active: ActiveMonster): void {
    if (!this.projection) return;
    const drops = rollMonsterDrops(
      this.lootRng,
      active.ai.role,
      active.entity.pos.x,
      active.entity.pos.y,
      EQUIPMENT_REGISTRY,
      () => this.dropSeq++,
    );
    for (const drop of drops) {
      this.groundDrops.push(drop);
      const gfx = this.add.graphics();
      const color = RARITY_COLORS[drop.rarity];
      const glowBeam = drop.rarity === 'pink' || drop.rarity === 'brave' || drop.rarity === 'ss';
      if (glowBeam) {
        gfx.fillStyle(color, 0.2).fillRect(-4, -90, 8, 90);
        gfx.fillStyle(0xffffff, 0.35).fillRect(-1, -85, 2, 85);
      }
      gfx.fillStyle(0x000000, 0.55).fillEllipse(0, 0, 18, 8);
      gfx.fillStyle(color, 0.95).fillCircle(0, -6, 6);
      gfx.lineStyle(1.5, 0xffffff, 0.9).strokeCircle(0, -6, 6);
      const label = this.add
        .text(drop.x, 0, drop.label, {
          resolution: this.cameras.main.zoom,
          fontFamily: '"Microsoft YaHei UI", "Microsoft YaHei", sans-serif',
          fontSize: '11px',
          fontStyle: 'bold',
          color: RARITY_HEX_COLOR[drop.rarity],
          stroke: '#000000',
          strokeThickness: 3,
        })
        .setOrigin(0.5, 1);
      const gfxPlaced = this.projection.add({ object: gfx, y: drop.y, z: drop.z, depthOffset: 0.15 });
      const labelPlaced = this.projection.add({ object: label, y: drop.y, z: drop.z + 16, depthOffset: 0.45 });
      this.dropViews.set(drop.id, { drop, gfx, label, gfxPlaced, labelPlaced });
    }
  }

  private stepDrops(dt: number): void {
    if (this.groundDrops.length === 0) return;
    stepGroundDrops(this.groundDrops, dt);
    const picked = collectNearbyDrops(this.groundDrops, this.hero.pos.x, this.hero.pos.y, 64);
    for (const drop of picked) {
      const entry = this.dropViews.get(drop.id);
      if (entry) {
        this.projection?.remove(entry.gfxPlaced);
        this.projection?.remove(entry.labelPlaced);
        entry.gfx.destroy();
        entry.label.destroy();
        this.dropViews.delete(drop.id);
      }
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

    const gy = this.room?.groundY ?? 0;
    const text = this.add
      .text(this.hero.pos.x, gy + this.hero.pos.y - this.hero.pos.z - 68, `拾取：${drop.label}`, {
        resolution: this.cameras.main.zoom,
        fontFamily: '"Microsoft YaHei UI", "Microsoft YaHei", sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: RARITY_HEX_COLOR[drop.rarity],
        stroke: '#000000',
        strokeThickness: 3,
      })
      .setOrigin(0.5, 1)
      .setDepth(10000);
    this.tweens.add({
      targets: text,
      y: text.y - 34,
      alpha: 0,
      duration: 750,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        if (text.scene) text.destroy();
      },
    });
  }

  private clearDrops(): void {
    for (const entry of this.dropViews.values()) {
      this.projection?.remove(entry.gfxPlaced);
      this.projection?.remove(entry.labelPlaced);
      entry.gfx.destroy();
      entry.label.destroy();
    }
    this.dropViews.clear();
    this.groundDrops = [];
  }

  private tickDungeonProgress(): void {
    const run = this.dungeonRun;
    if (!run || run.cleared) return;
    if (this.clearDelayTicks > 0) {
      this.clearDelayTicks--;
      if (this.clearDelayTicks === 0) {
        run.cleared = true;
        this.session?.requestClear();
      }
      return;
    }

    const anyAlive = [...this.monsters.values()].some((m) => isAlive(m.entity));
    if (anyAlive) return;

    const hasNext = run.roomIndex + 1 < run.rooms.length;
    if (!hasNext) {
      if (this.clearDelayTicks < 0) {
        this.clearDelayTicks = 75;
        this.session?.setRoom(run.roomIndex, roomStatesOf(run), '领主已击败！拾取战利品…');
      }
      return;
    }

    if (!this.roomGateOpen) {
      this.roomGateOpen = true;
      const gy = this.room?.groundY ?? 0;
      const gx = ROOM.width - 76;
      const g = this.add.graphics().setDepth(9000);
      g.fillStyle(0x5ce1ff, 0.22).fillEllipse(gx, gy + 70, 68, 120);
      g.lineStyle(2, 0x9fe8ff, 0.9).strokeEllipse(gx, gy + 70, 56, 108);
      this.roomGateGfx = g;
      this.roomGateLabel = this.add
        .text(gx, gy - 6, '进入下一房间 →', {
          resolution: this.cameras.main.zoom,
          fontFamily: '"Microsoft YaHei UI", "Microsoft YaHei", sans-serif',
          fontSize: '13px',
          fontStyle: 'bold',
          color: '#cfefff',
          stroke: '#000000',
          strokeThickness: 3,
        })
        .setOrigin(0.5, 1)
        .setDepth(9001);
      this.session?.setRoom(run.roomIndex, roomStatesOf(run), '房间已清空 · 前往右侧光门进入下一间');
    }

    if (this.hero.pos.x >= ROOM.width - 108) {
      advanceDungeonRoom(run);
      this.hero.pos.x = 130;
      this.hero.pos.y = 70;
      this.hero.vel.x = 0;
      this.hero.vel.y = 0;
      resetGaitTracker(this.heroGait);
      this.spawnRoomMonsters();
    }
  }

  private usePotion(kind: 'hp' | 'mp'): boolean {
    if (!isAlive(this.hero) || flow.currentScreen !== 'game') return false;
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
        if (this.handleSwordmasterKey(event)) return;
        // 按当前角色的键位表分发（改键后立即生效；规则层只认动作名）
        pressCode(this.keys, event.code, this.keybinds);
      };
      const onKeyUp = (event: KeyboardEvent): void => {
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

  /** 调试：施放有效帧时画出攻击框（白色半透明） */
  private drawDebugBoxes(): void {
    const g = this.debugBoxes;
    if (!g || !this.room) return;
    g.clear();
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

  private syncView(delta: number, snap: boolean): void {
    const camera = this.cameras.main;
    const target = Phaser.Math.Clamp(this.hero.pos.x - camera.displayWidth / 2, 0, Math.max(0, ROOM.width - camera.displayWidth));
    const blend = snap ? 1 : 1 - Math.pow(1 - this.resolved.cameraLerp, Math.max(1, delta / (1000 / 60)));
    camera.scrollX += (target - camera.scrollX) * blend;
    this.room?.sync(camera.scrollX, delta);

    if (this.heroView && this.projection) {
      this.heroView.sync(this.hero, this.heroCastPose(), this.projection, this.heroGait.gait);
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
    for (const m of this.monsters.values()) m.view.sync(this.projection!, m.ai.isWindingUp);
    for (const entry of this.dropViews.values()) {
      entry.gfx.x = entry.drop.x;
      entry.label.x = entry.drop.x;
      entry.gfxPlaced.y = entry.drop.y;
      entry.gfxPlaced.z = entry.drop.z;
      entry.labelPlaced.y = entry.drop.y;
      entry.labelPlaced.z = entry.drop.z + 16;
    }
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
    const last = this.world.lastHit;
    const stats = session?.stats;
    const launch = session?.launch;
    const loadout = this.loadoutState();
    const bossMonster = [...this.monsters.values()].find((m) => m.ai.role === 'boss' && isAlive(m.entity));
    this.hud?.update({
      name: this.hero.name,
      hp: this.hero.hp,
      maxHp: this.hero.maxHp,
      mp: this.hero.mp,
      maxMp: this.hero.maxMp,
      x: this.hero.pos.x,
      y: this.hero.pos.y,
      z: this.hero.pos.z,
      onGround: this.hero.onGround,
      fps: this.game.loop.actualFps,
      tick: this.world.tick,
      skills,
      extraLine: `顿帧 ${this.world.hitStopCount} 次 · 上次伤害 ${last ? last.damage.toLocaleString('en-US') : '—'}${last?.crit ? '（暴击）' : ''}`,
      // 剑魂：顶部说明行 + 左下专属提示（切页 / 选页 / 换武器 / 受身）
      loadoutLine: loadout ? `技能页 ${loadout.index + 1}/${loadout.count} · ${loadout.name} · ${loadout.weaponName}` : undefined,
      extraHints: this.swordmaster ? this.swordmasterHints() : undefined,
      stage: launch ? { name: launch.dungeonName, subtitle: launch.subtitle, objective: session?.objective ?? launch.objective } : undefined,
      fatigue: { value: flow.state.fatigue, max: MAX_FATIGUE },
      buffs,
      boss: bossMonster ? { name: bossMonster.entity.name, hp: bossMonster.entity.hp, maxHp: bossMonster.entity.maxHp } : undefined,
      potions: { hp: this.hpPotions, mp: this.mpPotions },
      combo: stats ? { count: stats.combo, idleTicks: stats.comboIdleTicks, windowTicks: COMBO_WINDOW_TICKS } : undefined,
      map: session ? { rooms: session.rooms, index: session.roomIndex } : undefined,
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
    camera.scrollX = Phaser.Math.Clamp(this.hero.pos.x - camera.displayWidth / 2, 0, Math.max(0, ROOM.width - camera.displayWidth));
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
    } else if (characterId === 'asura') {
      for (let i = 0; i < 5; i++) {
        this.world.applyBuff(this.hero, this.hero, AS.mark, { permanent: true });
      }
      this.world.applyBuff(this.hero, this.hero, AS.mind, { permanent: true });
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
      roomGateOpen: this.roomGateOpen,
      room: { width: ROOM.width, depth: ROOM.depth, bounds: DEFAULT_BOUNDS },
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
