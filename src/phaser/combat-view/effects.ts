/**
 * 战斗特效视图：订阅规则层事件并在 sync(world) 中按 ActiveCast.frame 精确同步像素刀光、
 * 命中火花、8 帧透视旋转法阵、飞行剑气精灵与暴击弹跳飘字。
 * 只读事件与世界状态，不写规则状态。
 */

import Phaser from 'phaser';
import { JAVELIN } from '../../sim/pirate-combat';
import { javelin } from './pirate-fx';
import { isEnemyShot, type EnemyShot } from './village-fx';
import { drawVillageShot, villageImpact } from './village-fx';
import type { SimEventBus, SimEvents } from '../../sim/events';
import type { CombatWorld } from '../../sim/combat/combat';
import { SLOT_KEYS } from '../../sim/combat/skills';
import { baseSkillId, combatFxKey, smFxKey, smHdFxKey } from '../assets';
import { SM } from '../../sim/skills/swordmaster/common';
import type { SwordmasterCombatWorld } from '../../sim/skills/swordmaster/world';
import type { BerserkerCombatWorld } from '../../sim/skills/berserker/world';
import { BZ_BUFF } from '../../data/characters/berserker';
import { AS_BUFF } from '../../data/characters/asura';
import { AsuraFxController } from '../fx/asura-fx';
import { BerserkerFxController, shakeTierForBerserkerSkill } from '../fx/berserker-fx';
import { DawnbreakFxController } from '../fx/dawnbreak-fx';
import { ElementalistFxController, ELEMENTALIST_CUTIN_KEY } from '../fx/elementalist-fx';
import { GhostbladeFxController, GHOSTBLADE_CUTIN_KEY } from '../fx/ghostblade-fx';
import { LauncherFxController, CUTIN_LAUNCHER_KEY } from '../fx/launcher-fx';
import { FxTextureLibrary } from '../fx/library';
import { FX_PALETTES, paletteForWeapon } from '../fx/palettes';
import { SoulBenderFxController, SB_CUTIN_KEY } from '../fx/soul-bender-fx';
import { SwordmasterFxController } from '../fx/swordmaster-fx';
import { SoulBenderCombatWorld } from '../../sim/skills/soul-bender';
import { GhostbladeCombatWorld } from '../../sim/skills/ghostblade';
import { LauncherCombatWorld } from '../../sim/skills/launcher';
import { ElementalistCombatWorld } from '../../sim/skills/elementalist';
import { textResolutionFor } from '../pixel/stage';
import { shakeCamera } from '../screen-shake';

const FIELD_PHASE_STEPS = 8;
const TEX_CRIT_BADGE = 'combat_fx_crit_jagged_badge_v1';
const TEX_RADIANT_BURST = 'combat_fx_radiant_burst_v1';

interface CalloutEntry {
  readonly container: Phaser.GameObjects.Container;
  readonly kind: 'counter' | 'back';
}

interface AreaSpriteEntry {
  img: Phaser.GameObjects.Image;
  rx: number;
  ry: number;
  runes: number;
  spokes: number;
  palette: typeof FX_PALETTES.kazan | typeof FX_PALETTES.lightsabre | typeof FX_PALETTES.swordmaster | typeof FX_PALETTES.berserker;
}

export interface EffectHooks {
  onHit(targetId: number, heavy?: boolean): void;
  onDied(id: number, kind: string): void;
  weaponOf?(entityId: number): string | undefined;
}

export class CombatEffects {
  private readonly unsub: (() => void)[] = [];
  private readonly spears = new Map<number, Phaser.GameObjects.Graphics>();
  private readonly enemyShots = new Map<number, { sprite: Phaser.GameObjects.Graphics; kind: EnemyShot }>();
  private readonly impacts = new Set<Phaser.GameObjects.Graphics>();
  private readonly projectiles = new Map<number, Phaser.GameObjects.Image>();
  private readonly areas = new Map<number, AreaSpriteEntry>();
  /** 按 casterId 记录当前施放与已派发过的最大 cast.frame（兼容高攻速单拍跨帧不漏刀光，顿帧期间完全冻结） */
  private readonly lastCastState = new Map<number, { castKey: string; frame: number }>();
  /** 已播放过的最近一次万剑诀二段终结 id（防重播） */
  private lastWanjianFinisherId = 0;
  /** 已播放过的最近一次天降流星剑事件 id（防重播、防漏播） */
  private lastWanjianMeteorId = 0;
  /** 已播放过的狂战士血剑必爆 / 魔狱二段砸剑 / 血魔二觉核爆 tick（按 casterId 防重播） */
  private readonly lastXuejianTick = new Map<number, number>();
  private readonly lastMoyuFinisherTick = new Map<number, number>();
  private readonly lastXuemoNukeTick = new Map<number, number>();
  /** 节流：重击放射爆闪 / 紫色「出血」字 / 右侧破招背击条幅 */
  private lastBurstAt = 0;
  private readonly lastBleedLabelAt = new Map<number, number>();
  private readonly lastCalloutAt = new Map<'counter' | 'back', number>();
  /** 75 级破空斩 / 80 级瞬斩按受击目标统计多段命中序（与伤害跳数 1:1 严格对齐，替换怪物身上圆光球为棱形多段爆炸） */
  private readonly diamondHitSeq = new Map<string, { count: number; lastAt: number }>();
  private readonly activeCallouts: CalloutEntry[] = [];
  private readonly transientFx = new Set<Phaser.GameObjects.GameObject>();
  private readonly lib: FxTextureLibrary;
  private readonly swordFx: SwordmasterFxController;
  private readonly berserkerFx: BerserkerFxController;
  private readonly asuraFx: AsuraFxController;
  private readonly soulBenderFx: SoulBenderFxController;
  private readonly ghostbladeFx: GhostbladeFxController;
  private readonly launcherFx: LauncherFxController;
  private readonly elementalistFx: ElementalistFxController;
  private readonly dbFx: DawnbreakFxController;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly groundY: () => number,
    events: SimEventBus,
    private readonly hooks: EffectHooks,
  ) {
    this.lib = new FxTextureLibrary(scene);
    this.swordFx = new SwordmasterFxController(scene, groundY);
    this.berserkerFx = new BerserkerFxController(scene, groundY);
    this.asuraFx = new AsuraFxController(scene, groundY);
    this.soulBenderFx = new SoulBenderFxController(scene, groundY);
    this.ghostbladeFx = new GhostbladeFxController(scene, groundY);
    this.launcherFx = new LauncherFxController(scene, groundY);
    this.elementalistFx = new ElementalistFxController(scene, groundY);
    this.dbFx = new DawnbreakFxController(scene, groundY);
    this.ensureFeedbackTextures();

    this.unsub.push(
      events.on('combat:hit', (hit) => {
        const skillId = hit.skillId ?? undefined;
        const base = skillId ? baseSkillId(skillId) : '';
        const isBz = Boolean(base.startsWith('bz_'));
        const isAs = Boolean(base.startsWith('as_'));
        const isDiamondSkill = base === 'sm_shenkong' || base === 'sm_shunzhan';
        const heavy = hit.crit || (isBz && shakeTierForBerserkerSkill(skillId) >= 3);
        hooks.onHit(hit.targetId, heavy);
        this.damageText(hit);
        if (hit.counter) this.pushSideCallout('counter');
        else if (hit.backAttack) this.pushSideCallout('back');
        if (isDiamondSkill) {
          // 破空斩 / 瞬斩：删除怪物身上原有圆光球爆炸，改由每跳伤害 1:1 在受击怪物中心爆发棱形多段交叉斩爆！
          const now = this.scene.time?.now ?? 0;
          const seqKey = `${hit.targetId}:${base}`;
          const prev = this.diamondHitSeq.get(seqKey);
          const count = prev && now - prev.lastAt < 1350 && prev.count < 30 ? prev.count + 1 : 1;
          this.diamondHitSeq.set(seqKey, { count, lastAt: now });
          this.swordFx.playDiamondHitBurst(base, hit.x, hit.y, hit.z, hit.crit, count, count >= 30);
          return;
        }
        if (heavy) {
          this.playRadiantBurst(hit.x, hit.y, hit.z, hit.crit, isBz);
        }
        const facing: 1 | -1 = hit.attackerId <= hit.targetId ? 1 : -1;
        if (isBz) {
          this.berserkerFx.playBloodHit(hit.x, hit.y, hit.z, facing, hit.crit, skillId);
          this.berserkerFx.playMoyuBloodReturn(hit.attackerId, hit.x, hit.y, hit.z);
          return;
        }
        if (isAs) {
          this.asuraFx.playAsuraHit(hit.x, hit.y, hit.z, hit.crit, hit.element);
          return;
        }
        this.swordFx.playHitSpark(hit.x, hit.y, hit.z, hit.crit, hooks.weaponOf?.(hit.attackerId));
        if (hit.element) {
          this.swordFx.playElementHitOrb(hit.x, hit.y, hit.z, hit.element);
        }
        this.dbFx.playHitSpark(hit.x, hit.y, hit.z, facing, hit.crit);
        shakeCamera(this.scene, 60, hit.crit ? 0.0032 : 0.0014);
      }),
    );
    this.unsub.push(events.on('entity:died', (died) => hooks.onDied(died.id, died.kind)));
    this.unsub.push(events.on('weapon:proc', (ev) => this.dbFx.playWeaponProc(ev)));
    // 监听怪物逐秒出血跳动（持续 5 秒、再次被击刷新）：不弹小数字，喷出鲜红飙血与下落血滴并弹独立紫色「出血」标签
    this.unsub.push(
      events.on('buff:tick', (ev) => {
        if (
          ev.buffId === BZ_BUFF.bleed ||
          ev.buffId === BZ_BUFF.bleedYuxue ||
          ev.buffId === BZ_BUFF.bleedSpecial ||
          ev.buffId === 'wpn_bleed' ||
          ev.buffId === 'sm_bleed'
        ) {
          this.berserkerFx.playBleedTick(ev.x, ev.y, ev.z);
          this.playBleedLabel(ev.id, ev.x, ev.y, ev.z);
        } else if (ev.buffId === AS_BUFF.shock) {
          this.asuraFx.playStatusTick('shock', ev.x, ev.y, ev.z);
          this.playStatusLabel(ev.id, ev.x, ev.y, ev.z, '感电', '#8ceeff', '#082c48');
        } else if (ev.buffId === AS_BUFF.burn) {
          this.asuraFx.playStatusTick('burn', ev.x, ev.y, ev.z);
          this.playStatusLabel(ev.id, ev.x, ev.y, ev.z, '灼伤', '#ffaa52', '#4a1204');
        } else if (ev.buffId === AS_BUFF.freeze) {
          this.asuraFx.playStatusTick('freeze', ev.x, ev.y, ev.z);
          this.playStatusLabel(ev.id, ev.x, ev.y, ev.z, '冰冻', '#a4f0ff', '#093058');
        }
      }),
    );

    this.unsub.push(
      events.on('projectile:spawn', (spawn) => {
        const kind = spawn.skillId.startsWith('rift_') ? spawn.skillId.slice(5) : spawn.skillId.startsWith('village_') ? spawn.skillId.slice(8) : '';
        if (isEnemyShot(kind)) {
          this.enemyShots.set(spawn.id, { sprite: this.scene.add.graphics(), kind });
          return;
        }
        if (spawn.skillId === JAVELIN) {
          const spear = this.scene.add.graphics();
          javelin(spear, true);
          this.spears.set(spawn.id, spear);
          return;
        }
        const base = baseSkillId(spawn.skillId);
        if (base.startsWith('as_') || base.startsWith('sb_') || base.startsWith('gb_') || base.startsWith('ln_') || base.startsWith('el_')) return;
        const ownerWeapon = hooks.weaponOf?.(spawn.ownerId);
        const isBigDabadao = base === 'sm_dabadao';
        const c = base === 'sm_ghostslash' ? FX_PALETTES.ghost : paletteForWeapon(ownerWeapon);
        const wpnKey =
          base === 'wpn_proc_guangyan'
            ? combatFxKey('fireball')
            : base === 'wpn_proc_juguang'
              ? combatFxKey('wave')
              : base === 'wpn_proc_cross'
                ? combatFxKey('crossx')
                : '';
        const dbKey = wpnKey;
        const useSmWave = isBigDabadao && this.scene.textures.exists(smHdFxKey('sm_jianwu_wave'));
        const useSmBasicQi = base.startsWith('sm_basic_') && this.scene.textures.exists(smHdFxKey('sm_slash_arc_light'));
        const key = useSmWave
          ? smHdFxKey('sm_jianwu_wave')
          : useSmBasicQi
            ? smHdFxKey('sm_slash_arc_light')
            : dbKey && this.scene.textures.exists(dbKey)
              ? dbKey
              : isBigDabadao
                ? this.lib.crescent(96, 112, true, c)
                : this.lib.crescent(52, 60, true, c);
        const img = this.scene.add
          .image(spawn.x, this.groundY() + spawn.y - spawn.z - 28, key)
          .setOrigin(0.5, 0.5)
          .setFlipX(spawn.vx < 0)
          .setDepth(Math.round(spawn.y) + 0.9)
          .setBlendMode(Phaser.BlendModes.ADD);
        if (useSmWave) {
          img.setScale(0.62, 0.58);
        } else if (useSmBasicQi) {
          img.setScale(0.28, 0.24);
        } else if (base === 'wpn_proc_guangyan' && this.scene.textures.exists(dbKey)) {
          img.setScale(0.42).setTint(0xffdf7a);
        } else if (base === 'wpn_proc_juguang' && this.scene.textures.exists(dbKey)) {
          img.setScale(0.52).setTint(0x70ff9c);
        } else if (base === 'wpn_proc_cross' && this.scene.textures.exists(dbKey)) {
          img.setScale(0.46).setTint(0xff3a4a);
        } else if (dbKey && this.scene.textures.exists(dbKey)) {
          img.setScale(base === 'as_evil' ? 0.65 : base === 'as_orb' ? 0.36 : 0.45);
          if (base === 'as_orb') img.setTint(0xb896ff);
          else img.setTint(0xa892ff);
        }
        this.projectiles.set(spawn.id, img);
      }),
    );

    this.unsub.push(
      events.on('projectile:end', (end) => {
        const shot = this.enemyShots.get(end.id);
        if (shot) {
          this.enemyShots.delete(end.id);
          const { sprite, kind } = shot;
          villageImpact(sprite, kind);
          sprite.setPosition(end.x, this.groundY() + end.y - end.z).setDepth(Math.max(240, Math.round(end.y) + 4));
          this.impacts.add(sprite);
          this.scene.tweens.add({
            targets: sprite, alpha: 0, scaleX: 1.8, scaleY: 1.8, duration: 180,
            onComplete: () => { this.impacts.delete(sprite); sprite.destroy(); },
          });
          return;
        }
        const spear = this.spears.get(end.id);
        if (spear) {
          this.spears.delete(end.id);
          spear.destroy();
          return;
        }
        const img = this.projectiles.get(end.id);
        if (!img) return;
        this.projectiles.delete(end.id);
        this.scene.tweens.add({
          targets: img,
          alpha: 0,
          scaleX: 1.4,
          scaleY: 1.4,
          duration: 140,
          onComplete: () => {
            if (img.scene) img.destroy();
          },
        });
      }),
    );

    this.unsub.push(
      events.on('area:spawn', (spawn) => {
        const base = baseSkillId(spawn.skillId);
        // 剑魂（大拔刀/破空斩/暴风式/流星落）、狂战士与阿修罗均使用专属高清 2.5D 旋转大阵，不叠加通用像素白圈
        if (
          base === 'sm_dabadao' ||
          base === 'sm_shenkong' ||
          base === 'sm_baofeng' ||
          base === 'sm_liuxing' ||
          base.startsWith('bz_') ||
          base.startsWith('as_') ||
          base.startsWith('sb_') ||
          base.startsWith('gb_') ||
          base.startsWith('ln_') ||
          base.startsWith('el_')
        ) {
          return;
        }
        const isBz = base.startsWith('bz_');
        const palette = isBz
          ? FX_PALETTES.berserker
          : base === 'sm_kazan'
            ? FX_PALETTES.kazan
            : base === 'sm_liuxing'
              ? FX_PALETTES.lightsabre
              : FX_PALETTES.swordmaster;
        const rx = Math.max(48, Math.round(spawn.radius * 0.85));
        const ry = Math.max(20, Math.round(rx * 0.4));
        const runes = base === 'sm_kazan' ? 8 : 12;
        const spokes = base === 'sm_baofeng' ? 6 : 4;
        const key = this.lib.field(rx, ry, runes, spokes, palette, 0, FIELD_PHASE_STEPS);
        const img = this.scene.add
          .image(spawn.x, this.groundY() + spawn.y, key)
          .setOrigin(0.5, 0.5)
          .setDepth(Math.round(spawn.y) - 0.35)
          .setBlendMode(Phaser.BlendModes.ADD)
          .setAlpha(0.85);
        this.areas.set(spawn.id, { img, rx, ry, runes, spokes, palette });
      }),
    );

    this.unsub.push(
      events.on('area:end', (end) => {
        const entry = this.areas.get(end.id);
        if (!entry) return;
        this.areas.delete(end.id);
        this.scene.tweens.add({
          targets: entry.img,
          alpha: 0,
          duration: 240,
          onComplete: () => {
            if (entry.img.scene) entry.img.destroy();
          },
        });
      }),
    );
  }

  /** 起手瞬间（skill:cast）通知剑魂、狂战士与 Dawnbreak 特效层，并对核心 Buff / 觉醒弹出立绘插画 */
  playSkillCast(skillId: string, x: number, y: number, z: number, facing: 1 | -1, weapon?: string, _reach = 64): void {
    const base = baseSkillId(skillId);
    const bzBase = base.endsWith('_kb') ? base.slice(0, -3) : base;
    if (bzBase.startsWith('bz_')) {
      this.berserkerFx.playCastStart(skillId, x, y, z, facing);
    } else if (bzBase.startsWith('as_')) {
      this.asuraFx.playCastStart(skillId, x, y, z, facing);
    } else if (bzBase.startsWith('sb_')) {
      this.soulBenderFx.playCastStart(skillId, x, y, z, facing);
    } else if (bzBase.startsWith('gb_') || bzBase.startsWith('ln_') || bzBase.startsWith('el_')) {
      // 剑影 / 枪炮师 / 元素师技能视觉由各自 FxController.sync(world) 经 fxEvents 精确驱动
    } else {
      this.swordFx.playCastStart(skillId, x, y, z, facing, weapon);
      this.dbFx.playSkillStart(skillId, x, y, z, facing);
    }
    switch (bzBase) {
      case 'sm_kazan':
        this.playBuffCutin('swordmaster', '刀魂之卡赞');
        break;
      case 'bz_baozou':
        this.playBuffCutin('berserker', '暴走');
        break;
      case 'bz_xuezhi_kuangbao':
        this.playBuffCutin('berserker', '血之狂暴');
        break;
      case 'bz_shixue':
        this.playBuffCutin('berserker', '嗜血');
        break;
      case 'bz_moyu_xuesha':
        this.playBuffCutin('berserker', '魔狱血刹', 'center');
        break;
      case 'bz_xuemo_shitian':
        this.playBuffCutin('berserker', '血魔·弑天', 'center');
        break;
      case 'as_kazan':
        this.playBuffCutin('asura', '刀魂之卡赞');
        break;
      case 'as_antian':
        this.playBuffCutin('asura', '暗天波动眼', 'center');
        break;
      case 'as_leishen_jiangshi':
        this.playBuffCutin('asura', '雷神降世·裁决', 'center');
        break;
      default:
        break;
    }
  }

  /** 三职业 Buff / 进图自动开启专属高清 Cut-in 插画 */
  playBuffCutin(characterId: string, title: string, side: 'left' | 'center' = 'left'): void {
    if (characterId === 'berserker') {
      this.swordFx.playJobCutin(combatFxKey('cutin_berserker'), title, '#ffd8d8', '#4a090c', side, 820);
      return;
    }
    if (characterId === 'asura') {
      this.swordFx.playJobCutin(combatFxKey('cutin_asura'), title, '#f4e8ff', '#25104a', side, 820);
      return;
    }
    if (characterId === 'soul-bender') {
      this.swordFx.playJobCutin(SB_CUTIN_KEY, title, '#e6d4ff', '#1c0f38', side, 820);
      return;
    }
    if (characterId === 'ghostblade') {
      this.swordFx.playJobCutin(GHOSTBLADE_CUTIN_KEY, title, '#c8fff4', '#0e2836', side, 820);
      return;
    }
    if (characterId === 'launcher') {
      this.swordFx.playJobCutin(CUTIN_LAUNCHER_KEY, title, '#ffe8c2', '#3a1b08', side, 820);
      return;
    }
    if (characterId === 'elementalist') {
      this.swordFx.playJobCutin(ELEMENTALIST_CUTIN_KEY, title, '#f2e0ff', '#2a124a', side, 820);
      return;
    }
    this.swordFx.playJobCutin(smFxKey('sm_cutin'), title, '#e8f8ff', '#0a192f', side, 820);
  }

  playPotionHeal(x: number, y: number, z: number, kind: 'hp' | 'mp', amount: number): void {
    this.dbFx.playHealEffect(x, y, z, kind === 'hp');
    const color = kind === 'hp' ? '#6af79d' : '#6cc6ff';
    const label = `${kind === 'hp' ? 'HP' : 'MP'} +${Math.round(amount)}`;
    const text = this.scene.add
      .text(x, this.groundY() + y - z - 56, label, {
        resolution: textResolutionFor(this.scene),
        fontFamily: '"Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
        fontSize: '15px',
        fontStyle: 'bold',
        color,
        stroke: '#000000',
        strokeThickness: 3,
      })
      .setOrigin(0.5, 1)
      .setDepth(10000);
    this.scene.tweens.add({
      targets: text,
      y: text.y - 40,
      alpha: 0,
      duration: 680,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        if (text.scene) text.destroy();
      },
    });
  }

  /** 切武器瞬闪提示 */
  playWeaponSwitch(x: number, y: number, z: number, weaponName: string, proc: boolean): void {
    this.swordFx.playWeaponSwitch(x, y, z, weaponName, proc);
  }

  /** 起跳 / 落地尘土 */
  playDust(x: number, y: number, facing: 1 | -1 = 1): void {
    this.swordFx.playDust(x, y, facing);
  }

  /** 兼容旧调用方的弧光接口 */
  slash(x: number, y: number, z: number, facing: 1 | -1, reach: number, _color = 0xffffff): void {
    this.swordFx.playCastFrame('sm_basic_1', 4, x, y, z, facing, undefined, reach);
  }

  /** 每帧：同步投射物、8 帧符文旋转法阵，以及随 ActiveCast.frame 精准推进的技能刀光 */
  sync(world: CombatWorld): void {
    const gy = this.groundY();

    const smWorld = world as Partial<SwordmasterCombatWorld>;
    const bzWorld = world as Partial<BerserkerCombatWorld>;
    for (const [casterId, cast] of world.casts) {
      const caster = world.get(casterId);
      if (!caster) continue;
      const castKey = `${cast.startTick}:${cast.skillId}`;
      const prev = this.lastCastState.get(casterId);
      const prevFrame = prev && prev.castKey === castKey ? prev.frame : 0;
      if (cast.frame <= prevFrame) continue;
      this.lastCastState.set(casterId, { castKey, frame: cast.frame });
      const isBzSkill = baseSkillId(cast.skillId).startsWith('bz_');
      const ml = smWorld.menglongStateOf?.(casterId);
      const menglongFinal = !!ml && ml.stage >= ml.maxStages;
      const tripleStage = smWorld.tripleStateOf?.(casterId)?.stage ?? 1;
      for (let f = prevFrame + 1; f <= cast.frame; f++) {
        const bId = baseSkillId(cast.skillId);
        if (isBzSkill) {
          this.berserkerFx.playCastFrame(cast.skillId, f, caster.pos.x, caster.pos.y, caster.pos.z, caster.facing);
        } else if (
          !bId.startsWith('as_') &&
          !bId.startsWith('sb_') &&
          !bId.startsWith('gb_') &&
          !bId.startsWith('ln_') &&
          !bId.startsWith('el_')
        ) {
          this.swordFx.playCastFrame(
            cast.skillId,
            f,
            caster.pos.x,
            caster.pos.y,
            caster.pos.z,
            caster.facing,
            this.hooks.weaponOf?.(casterId),
            cast.def.range?.reach ?? 64,
            menglongFinal,
            tripleStage,
            cast.hits,
          );
        }
      }
    }

    // 同步猛龙断空斩场上的巨型银白色追踪龙卷风
    if (smWorld.menglongTornadoes) {
      this.swordFx.syncTornadoes(smWorld.menglongTornadoes, world.tick);
    }

    // 同步剑魂与狂战士常驻视觉（万剑仙剑翼 / 流星落准星 / 魔狱血刹背后悬浮巨剑 + 血剑必爆 & 魔狱二段砸剑）
    for (const entity of world.entities) {
      if (entity.kind !== 'player') continue;
      const cast = world.casts.get(entity.id);
      const isLiuxingAir = !!cast && baseSkillId(cast.skillId) === SM.liuxing && cast.frame >= 4 && cast.frame <= 145;
      this.swordFx.syncPersistentVisuals(
        entity.id,
        entity.pos.x,
        entity.pos.y,
        entity.pos.z,
        entity.facing,
        world.tick,
        entity.buffs.has(SM.wanjianAura),
        isLiuxingAir,
      );
      this.berserkerFx.syncPersistentVisuals(
        entity.id,
        entity.pos.x,
        entity.pos.y,
        entity.pos.z,
        entity.facing,
        world.tick,
        entity.buffs.has(BZ_BUFF.moyuXuesha),
      );
      const bzProfile = bzWorld.profileOf?.(entity);
      if (bzProfile?.lastXuejianExplosion) {
        const exp = bzProfile.lastXuejianExplosion;
        if (this.lastXuejianTick.get(entity.id) !== exp.tick) {
          this.lastXuejianTick.set(entity.id, exp.tick);
          this.berserkerFx.playXuejianExplosion(exp.x, exp.y, entity.facing);
        }
      }
      if (bzProfile?.lastMoyuFinisher) {
        const fin = bzProfile.lastMoyuFinisher;
        if (this.lastMoyuFinisherTick.get(entity.id) !== fin.tick) {
          this.lastMoyuFinisherTick.set(entity.id, fin.tick);
          this.berserkerFx.playMoyuFinisher(fin.x, fin.y, entity.facing);
        }
      }
      if (bzProfile?.lastXuemoNuke) {
        const nuke = bzProfile.lastXuemoNuke;
        if (this.lastXuemoNukeTick.get(entity.id) !== nuke.tick) {
          this.lastXuemoNukeTick.set(entity.id, nuke.tick);
          this.berserkerFx.playXuemoNuke(nuke.x, nuke.y, entity.facing);
        }
      }
    }

    // 万剑归宗 30s 背剑浮游态：规则层高概率（75%）触发的天降流星剑穿插攻击
    if (smWorld.wanjianMeteorEvents) {
      for (const strike of smWorld.wanjianMeteorEvents) {
        if (strike.id <= this.lastWanjianMeteorId) continue;
        this.lastWanjianMeteorId = strike.id;
        this.swordFx.playWanjianSkyMeteor(strike.x, strike.y, strike.z, strike.facing);
      }
    }

    // 万剑诀二段「悬空吊起控制 → 大批量精雕圣剑穿心 → 苍蓝满月终结大爆炸」规则 tick 1:1 驱动（免疫顿帧漂移）
    this.swordFx.syncWanjianFinisher(smWorld.activeWanjianFinisher ?? null);
    const fin = smWorld.lastWanjianFinisher;
    if (fin && fin.id !== this.lastWanjianFinisherId) {
      this.lastWanjianFinisherId = fin.id;
    }

    // 同步阿修罗 / 鬼泣 / 剑影 / 枪炮师 / 元素师专属 GPU 常驻与脱手视觉
    if (typeof (world as { isAsura?: unknown }).isAsura === 'function') {
      this.asuraFx.sync(world);
    } else if (world instanceof SoulBenderCombatWorld) {
      this.soulBenderFx.sync(world);
    } else if (world instanceof GhostbladeCombatWorld) {
      this.ghostbladeFx.sync(world, 16.67);
    } else if (world instanceof LauncherCombatWorld) {
      this.launcherFx.sync(world);
    } else if (world instanceof ElementalistCombatWorld) {
      this.elementalistFx.sync(world);
    }

    for (const projectile of world.projectiles) {
      const shot = this.enemyShots.get(projectile.id);
      if (shot) {
        const { pos, vel } = projectile;
        drawVillageShot(shot.sprite, shot.kind, world.tick);
        shot.sprite.setPosition(pos.x, gy + pos.y - pos.z)
          .setRotation(Math.atan2(vel.y - vel.z, vel.x)).setDepth(180 + pos.y / 140);
        continue;
      }
      const spear = this.spears.get(projectile.id);
      if (spear) {
        const { pos, vel } = projectile;
        spear.setPosition(pos.x, gy + pos.y - pos.z)
          .setRotation(Math.atan2(-vel.z, vel.x)).setDepth(Math.round(pos.y) + 1);
        continue;
      }
      const img = this.projectiles.get(projectile.id);
      if (!img) continue;
      img.setPosition(projectile.pos.x, gy + projectile.pos.y - projectile.pos.z - 28);
      img.setDepth(Math.round(projectile.pos.y) + 0.9);
    }

    const phaseIdx = Math.floor(world.tick / 3) % FIELD_PHASE_STEPS;
    for (const area of world.areas) {
      const entry = this.areas.get(area.id);
      if (!entry) continue;
      entry.img.setPosition(area.pos.x, gy + area.pos.y);
      entry.img.setDepth(Math.round(area.pos.y) - 0.35);
      entry.img.setTexture(this.lib.field(entry.rx, entry.ry, entry.runes, entry.spokes, entry.palette, phaseIdx, FIELD_PHASE_STEPS));
      entry.img.setAlpha(0.72 + 0.22 * Math.sin(world.tick * 0.24));
    }
  }

  /** 预烘焙暴击锯齿爆发底徽与重击四层白炽辐射爆球（只生成一次，全走 WebGL 硬件叠加，不卡顿） */
  private ensureFeedbackTextures(): void {
    // 1. 暴击锯齿金红爆发底徽（220×92）
    if (!this.scene.textures.exists(TEX_CRIT_BADGE)) {
      const W = 220;
      const H = 92;
      const cx = W / 2;
      const cy = H / 2;
      const tex = this.scene.textures.createCanvas(TEX_CRIT_BADGE, W, H);
      if (tex) {
        const ctx = tex.getContext();
        ctx.clearRect(0, 0, W, H);
        const drawStar = (rxOut: number, ryOut: number, rxIn: number, ryIn: number, spikes: number) => {
          ctx.beginPath();
          for (let i = 0; i < spikes * 2; i++) {
            const ang = (i * Math.PI) / spikes;
            const isOut = i % 2 === 0;
            const rx = isOut ? rxOut : rxIn;
            const ry = isOut ? ryOut : ryIn;
            const px = cx + Math.cos(ang) * rx;
            const py = cy + Math.sin(ang) * ry;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
        };
        // 外层炽红锯齿
        drawStar(98, 40, 62, 22, 14);
        ctx.fillStyle = 'rgba(214, 24, 16, 0.88)';
        ctx.fill();
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = 'rgba(72, 6, 4, 0.95)';
        ctx.stroke();

        // 中层橙金锐刺
        drawStar(80, 31, 48, 17, 14);
        const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, 80);
        g.addColorStop(0, 'rgba(255, 244, 176, 0.96)');
        g.addColorStop(0.55, 'rgba(255, 168, 28, 0.9)');
        g.addColorStop(1, 'rgba(228, 42, 18, 0.72)');
        ctx.fillStyle = g;
        ctx.fill();

        tex.refresh();
        tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
      }
    }

    // 2. 重击 / 暴击四层辐射爆闪球（192×192：外圈炽红锯齿射线 → 橙金环 → 亮黄 → 纯白炽核）
    if (!this.scene.textures.exists(TEX_RADIANT_BURST)) {
      const S = 192;
      const c = S / 2;
      const tex = this.scene.textures.createCanvas(TEX_RADIANT_BURST, S, S);
      if (tex) {
        const ctx = tex.getContext();
        ctx.clearRect(0, 0, S, S);
        ctx.globalCompositeOperation = 'lighter';

        // 20 道锐利锯齿放射血焰射线
        const rays = 20;
        for (let i = 0; i < rays; i++) {
          const ang = (i / rays) * Math.PI * 2;
          const len = i % 2 === 0 ? 84 : 66;
          const half = i % 2 === 0 ? 0.11 : 0.08;
          const rg = ctx.createRadialGradient(c, c, 6, c, c, len);
          rg.addColorStop(0, 'rgba(255, 248, 210, 0.95)');
          rg.addColorStop(0.32, 'rgba(255, 198, 42, 0.85)');
          rg.addColorStop(0.68, 'rgba(236, 36, 28, 0.7)');
          rg.addColorStop(1, 'rgba(180, 12, 18, 0)');
          ctx.beginPath();
          ctx.moveTo(c, c);
          ctx.arc(c, c, len, ang - half, ang + half);
          ctx.closePath();
          ctx.fillStyle = rg;
          ctx.fill();
        }

        // 中央同心炽红→金黄→白炽球核
        const core = ctx.createRadialGradient(c, c, 2, c, c, 60);
        core.addColorStop(0, 'rgba(255, 255, 250, 1)');
        core.addColorStop(0.24, 'rgba(255, 240, 146, 0.96)');
        core.addColorStop(0.52, 'rgba(255, 120, 22, 0.78)');
        core.addColorStop(0.82, 'rgba(224, 24, 24, 0.42)');
        core.addColorStop(1, 'rgba(180, 10, 16, 0)');
        ctx.fillStyle = core;
        ctx.beginPath();
        ctx.arc(c, c, 60, 0, Math.PI * 2);
        ctx.fill();

        tex.refresh();
        tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
      }
    }
  }

  /** 重击/暴击命中瞬间：白炽核 → 金黄 → 炽红锯齿辐射爆闪 */
  private playRadiantBurst(x: number, y: number, z: number, crit: boolean, isBz: boolean): void {
    const now = this.scene.time?.now ?? 0;
    if (now - this.lastBurstAt < 45) return;
    this.lastBurstAt = now;
    if (!this.scene.textures.exists(TEX_RADIANT_BURST)) return;

    const sy = this.groundY() + y - z - 16;
    const baseScale = crit ? (isBz ? 0.56 : 0.48) : 0.44;
    const burst = this.scene.add
      .image(x, sy, TEX_RADIANT_BURST)
      .setDepth(Math.round(y) + 5.2)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setScale(baseScale * 0.52)
      .setAngle(((x * 7 + y * 13) % 360))
      .setAlpha(0.96);
    this.transientFx.add(burst);
    this.scene.tweens.add({
      targets: burst,
      scaleX: baseScale * 1.24,
      scaleY: baseScale * 1.24,
      angle: burst.angle + 22,
      alpha: 0,
      duration: crit ? 195 : 155,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        this.transientFx.delete(burst);
        if (burst.scene) burst.destroy();
      },
    });
  }

  /** 怪物逐秒出血时在头顶上方弹独立紫色「出血」专字（不弹干扰小数字，按目标限流防叠字） */
  private playBleedLabel(targetId: number, x: number, y: number, z: number): void {
    const now = this.scene.time?.now ?? 0;
    const prev = this.lastBleedLabelAt.get(targetId) ?? 0;
    if (now - prev < 360) return;
    this.lastBleedLabelAt.set(targetId, now);

    const sy = this.groundY() + y - z - 18;
    const label = this.scene.add
      .text(x, sy, '出血', {
        resolution: textResolutionFor(this.scene),
        fontFamily: '"Microsoft YaHei UI", "Microsoft YaHei", sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#e57dff',
        stroke: '#240533',
        strokeThickness: 3,
      })
      .setOrigin(0.5, 1)
      .setDepth(10002)
      .setScale(1.18);
    this.transientFx.add(label);
    this.scene.tweens.add({
      targets: label,
      y: sy - 26,
      scaleX: 1,
      scaleY: 1,
      alpha: 0,
      duration: 620,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        this.transientFx.delete(label);
        if (label.scene) label.destroy();
      },
    });
  }

  /** 阿修罗异常状态飘字标签（感电 / 冰冻 / 灼伤，按目标节流防刷屏） */
  private playStatusLabel(targetId: number, x: number, y: number, z: number, textStr: string, color: string, stroke: string): void {
    const now = this.scene.time?.now ?? 0;
    const key = targetId * 10 + (textStr === '感电' ? 1 : textStr === '冰冻' ? 2 : 3);
    if (now - (this.lastBleedLabelAt.get(key) ?? 0) < 900) return;
    this.lastBleedLabelAt.set(key, now);
    const sy = this.groundY() + y - z - 38;
    const label = this.scene.add
      .text(x, sy, textStr, {
        resolution: textResolutionFor(this.scene),
        fontFamily: '"Microsoft YaHei UI", "Microsoft YaHei", sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color,
        stroke,
        strokeThickness: 3,
      })
      .setOrigin(0.5, 1)
      .setDepth(10002)
      .setScale(1.14);
    this.transientFx.add(label);
    this.scene.tweens.add({
      targets: label,
      y: sy - 24,
      scaleX: 1,
      scaleY: 1,
      alpha: 0,
      duration: 580,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        this.transientFx.delete(label);
        if (label.scene) label.destroy();
      },
    });
  }

  /** 屏幕右侧切入端游同款战斗反馈条幅（「破招 Counter」金橙条 / 「背击!」冰蓝条） */
  private pushSideCallout(kind: 'counter' | 'back'): void {
    const now = this.scene.time?.now ?? 0;
    if (now - (this.lastCalloutAt.get(kind) ?? 0) < 360) return;
    this.lastCalloutAt.set(kind, now);

    const cam = this.scene.cameras?.main;
    if (!cam) return;
    // 在 960×540 逻辑视口（zoom 缩放下）换算右侧 HUD 屏幕坐标，避开右上角连击区
    const viewW = cam.width / cam.zoom;
    const viewH = cam.height / cam.zoom;
    const rightEdge = cam.width / 2 + viewW / 2 - 14;
    const baseTop = cam.height / 2 - viewH / 2 + 126;

    // 最多保留 3 条，超出移除最旧一条
    while (this.activeCallouts.length >= 3) {
      const oldest = this.activeCallouts.shift();
      if (oldest) {
        this.scene.tweens.killTweensOf(oldest.container);
        if (oldest.container.scene) oldest.container.destroy();
      }
    }

    const isCounter = kind === 'counter';
    const textStr = isCounter ? '破招 Counter' : '背击!';
    const barW = isCounter ? 96 : 64;
    const barH = 20;

    const container = this.scene.add.container(rightEdge + 46, baseTop).setScrollFactor(0).setDepth(10050);
    const bg = this.scene.add.graphics();
    bg.fillStyle(isCounter ? 0x6b1e08 : 0x0b2a4d, 0.86);
    bg.fillPoints(
      [
        { x: -barW + 8, y: -barH / 2 },
        { x: 0, y: -barH / 2 },
        { x: -6, y: barH / 2 },
        { x: -barW, y: barH / 2 },
      ],
      true,
    );
    bg.lineStyle(1.4, isCounter ? 0xffc842 : 0x7fd4ff, 0.95);
    bg.strokePoints(
      [
        { x: -barW + 8, y: -barH / 2 },
        { x: 0, y: -barH / 2 },
        { x: -6, y: barH / 2 },
        { x: -barW, y: barH / 2 },
      ],
      true,
    );
    const txt = this.scene.add
      .text(-barW / 2 - 1, 0, textStr, {
        resolution: textResolutionFor(this.scene),
        fontFamily: '"Microsoft YaHei UI", "Microsoft YaHei", sans-serif',
        fontSize: '11px',
        fontStyle: 'bold',
        color: isCounter ? '#ffe47a' : '#d6f2ff',
        stroke: isCounter ? '#4a0c04' : '#061930',
        strokeThickness: 2.5,
      })
      .setOrigin(0.5, 0.5);
    container.add([bg, txt]);

    const entry: CalloutEntry = { container, kind };
    this.activeCallouts.push(entry);
    // 已有条幅整体下移一行，新条幅滑入顶行
    for (let i = 0; i < this.activeCallouts.length; i++) {
      const idxFromTop = this.activeCallouts.length - 1 - i;
      const item = this.activeCallouts[i]!;
      item.container.y = baseTop + idxFromTop * 23;
    }

    this.scene.tweens.add({
      targets: container,
      x: rightEdge,
      duration: 110,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        if (!container.scene) return;
        this.scene.tweens.add({
          targets: container,
          alpha: 0,
          x: rightEdge + 18,
          delay: 420,
          duration: 180,
          ease: 'Quad.easeIn',
          onComplete: () => {
            const idx = this.activeCallouts.indexOf(entry);
            if (idx >= 0) this.activeCallouts.splice(idx, 1);
            if (container.scene) container.destroy();
          },
        });
      },
    });
  }

  private damageText(hit: SimEvents['combat:hit']): void {
    const crit = hit.crit;
    const whiteDmg = hit.whiteDamage && hit.whiteDamage > 0 && hit.damage > hit.whiteDamage ? hit.whiteDamage : 0;
    const mainDmg = whiteDmg > 0 ? hit.damage - whiteDmg : hit.damage;
    const style: Phaser.Types.GameObjects.Text.TextStyle = {
      resolution: textResolutionFor(this.scene),
      fontFamily: '"Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
      fontSize: crit ? '27px' : '16px',
      fontStyle: crit ? 'bold' : 'normal',
      color: crit ? '#ffe761' : '#ffffff',
      stroke: crit ? '#7c0f06' : '#000000',
      strokeThickness: crit ? 5 : 3,
    };
    const label = crit ? `${mainDmg.toLocaleString('en-US')}!` : mainDmg.toLocaleString('en-US');
    const baseY = this.groundY() + hit.y - hit.z - 8;
    const drift = hit.attackerId < hit.targetId ? 1 : -1;

    // 暴击锯齿金红爆发底徽：衬托大号暴击数字，清晰拉开普攻/暴击视觉层次
    if (crit && this.scene.textures.exists(TEX_CRIT_BADGE)) {
      const badgeW = Math.min(132, Math.max(66, label.length * 16 + 24));
      const badge = this.scene.add
        .image(hit.x, baseY - 14, TEX_CRIT_BADGE)
        .setDepth(9999.5)
        .setDisplaySize(badgeW * 1.22, 46)
        .setAlpha(0.9);
      this.transientFx.add(badge);
      this.scene.tweens.add({
        targets: badge,
        y: badge.y - 58,
        x: badge.x + drift * 12,
        scaleX: badge.scaleX * 0.86,
        scaleY: badge.scaleY * 0.86,
        alpha: 0,
        duration: 620,
        ease: 'Cubic.easeOut',
        onComplete: () => {
          this.transientFx.delete(badge);
          if (badge.scene) badge.destroy();
        },
      });
    }

    const text = this.scene.add
      .text(hit.x, baseY, label, style)
      .setOrigin(0.5, 1)
      .setDepth(10000);
    if (crit) text.setScale(1.42);
    this.scene.tweens.add({
      targets: text,
      y: text.y - (crit ? 62 : 42),
      x: text.x + drift * 12,
      scaleX: 1,
      scaleY: 1,
      alpha: 0,
      duration: crit ? 840 : 620,
      ease: 'Cubic.easeOut',
      onComplete: () => {
        if (text.scene) text.destroy();
      },
    });

    // 端游经典附加伤害小号白字（如屠戮之刃对出血目标 +30% 附加伤害）：紧跟主伤下方弹出
    if (whiteDmg > 0) {
      const wCrit = Boolean(hit.whiteCrit);
      const wText = this.scene.add
        .text(hit.x + drift * 6, baseY + 13, wCrit ? `${whiteDmg.toLocaleString('en-US')}!` : whiteDmg.toLocaleString('en-US'), {
          resolution: textResolutionFor(this.scene),
          fontFamily: '"Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
          fontSize: wCrit ? '15px' : '12px',
          fontStyle: 'bold',
          color: wCrit ? '#fff2cc' : '#f2f7ff',
          stroke: '#000000',
          strokeThickness: 3,
        })
        .setOrigin(0.5, 1)
        .setDepth(9999);
      this.scene.tweens.add({
        targets: wText,
        y: wText.y - 36,
        x: wText.x + drift * 14,
        alpha: 0,
        duration: 600,
        ease: 'Cubic.easeOut',
        onComplete: () => {
          if (wText.scene) wText.destroy();
        },
      });
    }
  }

  destroy(): void {
    for (const unsubscribe of this.unsub) unsubscribe();
    this.unsub.length = 0;
    this.lastCastState.clear();
    this.lastXuejianTick.clear();
    this.lastMoyuFinisherTick.clear();
    this.lastXuemoNukeTick.clear();
    this.lastBleedLabelAt.clear();
    this.lastCalloutAt.clear();
    for (const entry of this.activeCallouts) {
      this.scene.tweens.killTweensOf(entry.container);
      if (entry.container.scene) entry.container.destroy();
    }
    this.activeCallouts.length = 0;
    for (const obj of this.transientFx) {
      this.scene.tweens.killTweensOf(obj);
      if (obj.scene) obj.destroy();
    }
    this.transientFx.clear();
    this.swordFx.destroy();
    this.berserkerFx.destroy();
    this.asuraFx.destroy();
    this.soulBenderFx.destroy();
    this.ghostbladeFx.destroy();
    this.launcherFx.destroy();
    this.elementalistFx.destroy();
    this.dbFx.destroy();
    for (const img of this.projectiles.values()) {
      if (img.scene) img.destroy();
    }
    for (const entry of this.areas.values()) {
      if (entry.img.scene) entry.img.destroy();
    }
    for (const spear of this.spears.values()) spear.destroy();
    this.spears.clear();
    for (const shot of this.enemyShots.values()) shot.sprite.destroy();
    this.enemyShots.clear();
    for (const sprite of this.impacts) {
      this.scene.tweens.killTweensOf(sprite);
      sprite.destroy();
    }
    this.impacts.clear();
    this.projectiles.clear();
    this.areas.clear();
  }
}

export { SLOT_KEYS };
