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
import { baseSkillId, combatFxKey, smFxKey } from '../assets';
import { SM } from '../../sim/skills/swordmaster/common';
import type { SwordmasterCombatWorld } from '../../sim/skills/swordmaster/world';
import type { BerserkerCombatWorld } from '../../sim/skills/berserker/world';
import { BZ_BUFF } from '../../data/characters/berserker';
import { BerserkerFxController, shakeTierForBerserkerSkill } from '../fx/berserker-fx';
import { DawnbreakFxController } from '../fx/dawnbreak-fx';
import { FxTextureLibrary } from '../fx/library';
import { FX_PALETTES, paletteForWeapon } from '../fx/palettes';
import { SwordmasterFxController } from '../fx/swordmaster-fx';
import { textResolutionFor } from '../pixel/stage';
import { shakeCamera } from '../screen-shake';

const FIELD_PHASE_STEPS = 8;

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
  private readonly lib: FxTextureLibrary;
  private readonly swordFx: SwordmasterFxController;
  private readonly berserkerFx: BerserkerFxController;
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
    this.dbFx = new DawnbreakFxController(scene, groundY);

    this.unsub.push(
      events.on('combat:hit', (hit) => {
        const skillId = hit.skillId ?? undefined;
        const isBz = Boolean(skillId && baseSkillId(skillId).startsWith('bz_'));
        const heavy = hit.crit || (isBz && shakeTierForBerserkerSkill(skillId) >= 3);
        hooks.onHit(hit.targetId, heavy);
        this.damageText(hit);
        const facing: 1 | -1 = hit.attackerId <= hit.targetId ? 1 : -1;
        if (isBz) {
          this.berserkerFx.playBloodHit(hit.x, hit.y, hit.z, facing, hit.crit, skillId);
          this.berserkerFx.playMoyuBloodReturn(hit.attackerId, hit.x, hit.y, hit.z);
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
    // 监听怪物逐秒出血跳动（持续 5 秒、再次被击刷新）：不弹小数字，在怪物身上播放清晰鲜红飙血与下落血滴特效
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
        const dbKey = wpnKey || (base === 'as_orb' ? combatFxKey('darkorb') : base.startsWith('as_') ? combatFxKey('wave') : '');
        const useSmWave = isBigDabadao && this.scene.textures.exists(smFxKey('jianwu_wave'));
        const key = useSmWave
          ? smFxKey('jianwu_wave')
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
          img.setScale(0.95, 0.85);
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
        // 破空拔刀斩与狂战士全技能均使用专属 GPU 预热编排，不叠加通用 CPU 法阵（杜绝首次施放卡顿）
        if (base === 'sm_dabadao' || base.startsWith('bz_')) return;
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
      case 'as_mark':
        this.playBuffCutin('asura', '波动刻印');
        break;
      case 'as_awaken':
        this.playBuffCutin('asura', '暗天波动眼');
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
        if (isBzSkill) {
          this.berserkerFx.playCastFrame(cast.skillId, f, caster.pos.x, caster.pos.y, caster.pos.z, caster.facing);
        } else {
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

    // 万剑诀二段「悬空吊起控制 → 大批量流星剑穿插狂轰 → 苍蓝满月终结大爆炸」3.3s 完整演出
    const fin = smWorld.lastWanjianFinisher;
    if (fin && fin.id !== this.lastWanjianFinisherId) {
      this.lastWanjianFinisherId = fin.id;
      this.swordFx.playWanjianFinisher(fin.x, fin.y, fin.facing);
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

  private damageText(hit: SimEvents['combat:hit']): void {
    const crit = hit.crit;
    const whiteDmg = hit.whiteDamage && hit.whiteDamage > 0 && hit.damage > hit.whiteDamage ? hit.whiteDamage : 0;
    const mainDmg = whiteDmg > 0 ? hit.damage - whiteDmg : hit.damage;
    const style: Phaser.Types.GameObjects.Text.TextStyle = {
      resolution: textResolutionFor(this.scene),
      fontFamily: '"Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
      fontSize: crit ? '24px' : '16px',
      fontStyle: crit ? 'bold' : 'normal',
      color: crit ? '#ffd27a' : '#ffffff',
      stroke: '#000000',
      strokeThickness: crit ? 4 : 3,
    };
    const label = crit ? `${mainDmg.toLocaleString('en-US')}!` : mainDmg.toLocaleString('en-US');
    const baseY = this.groundY() + hit.y - hit.z - 8;
    const text = this.scene.add
      .text(hit.x, baseY, label, style)
      .setOrigin(0.5, 1)
      .setDepth(10000);
    if (crit) text.setScale(1.32);
    const drift = hit.attackerId < hit.targetId ? 1 : -1;
    this.scene.tweens.add({
      targets: text,
      y: text.y - (crit ? 58 : 42),
      x: text.x + drift * 12,
      scaleX: 1,
      scaleY: 1,
      alpha: 0,
      duration: crit ? 820 : 620,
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
    this.swordFx.destroy();
    this.berserkerFx.destroy();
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
