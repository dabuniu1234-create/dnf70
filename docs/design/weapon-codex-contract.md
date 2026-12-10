# 武器图鉴（Codex）接口契约 · 2026-12-10

> 三条线并行开发的共同依据：数据（研究员）/ 像素图标（绘制）/ 图鉴面板（UI）按此契约各自开发，最后由 lead 接线。
> 数据来源：`docs/design/70/weapons-55-70.md`（研究员产出，55–70 级粉 / SS，5 类）。

## 1. 武器类型与页签

```ts
export type WeaponCodexType = '太刀' | '光剑' | '巨剑' | '短剑' | '钝器';
export const WEAPON_CODEX_TABS: readonly WeaponCodexType[] = ['太刀', '光剑', '巨剑', '短剑', '钝器'];
```

## 2. 单条武器数据（`src/data/equipment/codex.ts`，纯数据）

```ts
export type WeaponRarity = 'pink' | 'ss';
export type WeaponElement = '光' | '暗' | '火' | '冰' | '无';

export interface WeaponCodexEntry {
  readonly id: string;                 // 稳定 id，如 'codex_tulu'、'codex_wuying'
  readonly name: string;               // 国服官方译名
  readonly type: WeaponCodexType;
  readonly rarity: WeaponRarity;       // pink = 粉（神器），ss = 史诗
  readonly level: number;              // 55–70；50 级经典 SS 标 50 并 classic: true
  readonly classic?: boolean;          // 50 级经典（70 版本仍常用）
  readonly physicalAtk: number;        // 基础物理攻击力
  readonly magicalAtk: number;         // 基础魔法攻击力
  readonly element: WeaponElement;     // 自身属性攻击；不带 = '无'
  readonly special: string;            // 特殊属性转述（如「攻击时附加 30% 伤害」）
  readonly extraStats?: string;        // 四维 / 速度 / 暴击等附加属性（可空）
  readonly appearance: string;         // 外观描述（一句话，供图标与图鉴展示）
  readonly source: string;             // 来源编号 S90+
  readonly confidence: '高' | '中' | '低' | '待确认';
  /** 像素图标参数（绘制线用） */
  readonly icon: WeaponIconSpec;
}

export interface WeaponIconSpec {
  readonly shape: 'katana' | 'lightsaber' | 'greatsword' | 'shortsword' | 'blunt';  // 与 type 对应
  readonly bladeColor: number;         // 主色 0xRRGGBB
  readonly bladeColor2?: number;       // 副色 / 渐变
  readonly glowColor?: number;         // 发光色（光剑 / 有属性攻击的）
  readonly hiltColor: number;          // 柄色
  readonly accent?: 'flame' | 'lightning' | 'moon' | 'blood' | 'shadow' | 'none';  // 标志性元素
  readonly size?: 'normal' | 'large';  // 巨剑默认 large
}

export const WEAPON_CODEX: readonly WeaponCodexEntry[] = [...];
export function codexByType(type: WeaponCodexType): readonly WeaponCodexEntry[];
```

## 3. 像素图标（`src/phaser/pixel/weapon-icon.ts`，纯绘制）

- 输入 `WeaponIconSpec`，输出 **canvas / dataURL**（PNG），固定尺寸 **64×64**（图鉴列表）与 **128×128**（详情大图）两档
- 按形状画剑身 / 护手 / 柄，按颜色填色，按 accent 加标志性元素：
  - `flame` 炎纹、`lightning` 雷电折线、`moon` 月牙光晕、`blood` 血色滴落、`shadow` 暗影雾气
- 光剑（lightsaber）画发光剑身（glowColor 外发光），钝器画锤 / 棍头
- 像素风：硬边、有限色阶（每把 ≤ 8 色）、2px 描边
- **不引入任何图片文件**，全部代码绘制（Canvas 2D 或 Phaser Graphics → generateTexture）
- 导出：`renderWeaponIcon(spec, size): HTMLCanvasElement` 与 `weaponIconDataURL(spec, size): string`

## 4. 图鉴面板（`src/ui/screens/WeaponCodexScreen.ts`，DOM）

- 入口：城镇 dock「图鉴」按钮 + 按键 `J`（进 keybinds，默认 `KeyJ`，可改键）
- 布局（深色玻璃拟态 + 香槟金 #d8bf8c，前缀 `.codex-`）：
  - 顶部：标题「武器图鉴 · 55–70 级」+ 5 个页签（太刀 / 光剑 / 巨剑 / 短剑 / 钝器，可点击，← → 或 Q/E 切换）
  - 左侧：该类型武器列表（图标 64×64 + 名称 + 等级 + 品级色边框：粉 #ff7fd0 / SS #ff9a2e），↑↓ 选
  - 右侧：详情卡——图标 128×128、名称（品级色）、等级 / 类型 / 品级、**基础攻击力**（物 / 魔）、**属性攻击**（无则「无」）、**特殊属性**（高亮框）、附加属性、**外观**（文字）、来源与置信度（小字）
- 键盘：← → 切页签，↑↓ 选武器，Esc 关闭；再按 J 关闭
- 面板走 `flow.openPanel('codex')`，与背包同机制（`PanelKind` 加 `'codex'`）
- 空态：某类型无数据时显示「暂无收录」

## 5. 接线（lead）

- `src/ui/flow.ts`：`PanelKind` 加 `'codex'`；`openPanel` 分支；城镇 dock 按钮
- `src/sim/input.ts` / `keybinds.ts`：加动作 `codex`（默认 `KeyJ`），`ACTION_LABELS` 加「武器图鉴」
- `src/ui/screens/TownScreen.ts`：dock 加「图鉴」；J 键转发
- `src/phaser/scenes/GameScene.ts`：战斗中 J → `requestPanel('codex')`（只读查看，不暂停）

## 6. 质量

- 图标：每把武器的图标要「一眼认得出是哪把」（颜色 / 形状 / 标志元素对应外观描述）；全部 5 类至少各 3 把有图
- 面板：1280×720 与 900×600 无溢出；键盘与鼠标都能操作
- 测试：`codex.test.ts`（数据完整：每条必有 name/level/atk/special/icon；5 类非空）；`weapon-icon.test.ts`（渲染不抛错、尺寸正确）；UI 冒烟截图
