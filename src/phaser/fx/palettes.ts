/**
 * 像素技能特效色板：按 docs/design/70/fx/swordmaster.md §3.1 职业与技能视觉语言配置。
 * 每个色板包含核心纯白/高光、主色、外层半透明辅色与光晕色（0xRRGGBB）。
 */

import type { FxColors } from './painters';

export const FX_PALETTES = {
  /** 剑魂通用刀光：白主色 + 淡蓝辅色 + 冰青发光 */
  swordmaster: {
    core: 0xffffff,
    main: 0xf4f7fa,
    outer: 0x8fc8ff,
    glow: 0xbfe4ff,
  },
  /** 光剑专属电光：极亮白芯 + 电光青蓝 + 深青外缘 */
  lightsabre: {
    core: 0xffffff,
    main: 0x5ce1ff,
    outer: 0x1e7cc8,
    glow: 0x9fe8ff,
  },
  /** 鬼斩：暗紫近黑 + 血红一线 */
  ghost: {
    core: 0xe63946,
    main: 0x4a1970,
    outer: 0x1a0826,
    glow: 0xb5179e,
  },
  /** 刀魂之卡赞（红阵）：暗红底 + 金黄符文 */
  kazan: {
    core: 0xffd166,
    main: 0xc1121f,
    outer: 0x6a040f,
    glow: 0xff6b35,
  },
  /** 爆炸球（二觉破空斩 / 爆点）：白心 + 亮橙外焰 */
  explosion: {
    core: 0xffffff,
    main: 0xff9f1c,
    outer: 0xd9480f,
    glow: 0xffd166,
  },
  /** 霸体 / 破招警示：暖橙 + 亮金 */
  superArmor: {
    core: 0xffe066,
    main: 0xff7a2f,
    outer: 0xb83b0a,
    glow: 0xffb703,
  },
  /** 冲刺 / 落地尘土 */
  dust: {
    core: 0xe2e8f0,
    main: 0xcbd4e1,
    outer: 0x94a3b8,
    glow: 0xf1f5f9,
  },
  /** 暴击 / 斩铁式火花 */
  crit: {
    core: 0xffffff,
    main: 0xffd27a,
    outer: 0xff9f1c,
    glow: 0xfff3b0,
  },
  /** 狂战士纯血红色系（berserker-rebalance-spec §4：全技能统一血红，不含白光/橙黄杂色） */
  berserker: {
    core: 0xff4d5a,
    main: 0xd8202a,
    outer: 0x8a0e16,
    glow: 0xff2a38,
  },
} as const satisfies Record<string, FxColors>;

export type FxPaletteName = keyof typeof FX_PALETTES;

/** 按武器类型选择剑魂主色板：光剑走电青光剑色板，其余武器走经典白蓝剑魂色板 */
export function paletteForWeapon(weapon?: string): FxColors {
  return weapon === 'light' || weapon === undefined ? FX_PALETTES.lightsabre : FX_PALETTES.swordmaster;
}
