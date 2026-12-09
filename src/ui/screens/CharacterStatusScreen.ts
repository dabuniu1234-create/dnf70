import { getCharacter, type CharacterId } from '../../data/characters';
import { heroStatsFor } from '../../data/equipment';
import { SLOT_FAMILY, type EquipmentBag, type EquipSlot, type Rarity } from '../../sim/equipment';
import { computePanel } from '../../sim/stats/panel';
import { LEVEL_CAP, type StatPanel } from '../../sim/stats/types';
import { button, el, isEscapeKey } from '../dom';
import { buildInventoryView, ELEMENT_LABELS, formatNumber, itemViewOf, type ItemView } from '../inventory-data';
import { characterArt, panelIcon } from '../panel-art';
import { statIcon, type StatIconKind } from '../stat-icons';
import { mountScreen, type ScreenHandle, type ScreenOptions } from './screen';
import '../panels.css';

interface CharacterStatusOptions extends ScreenOptions {
  characterId: CharacterId;
  name: string;
  bag: EquipmentBag;
  fatigue: { value: number; max: number };
  onClose: () => void;
}

type PaperTab = 'character' | 'avatar' | 'pet';
type StatTab = 'basic' | 'advanced';

interface SlotDisplaySpec {
  slot: EquipSlot;
  label: string;
}

const TOP_SLOT: SlotDisplaySpec = { slot: 'shoulder', label: '头盔' };

const LEFT_SLOTS: readonly SlotDisplaySpec[] = [
  { slot: 'top', label: '上衣' },
  { slot: 'belt', label: '腰带' },
  { slot: 'bottom', label: '下装' },
  { slot: 'shoes', label: '鞋子' },
];

const RIGHT_SLOTS: readonly SlotDisplaySpec[] = [
  { slot: 'weapon', label: '武器' },
  { slot: 'necklace', label: '项链' },
  { slot: 'bracelet1', label: '手镯' },
  { slot: 'ring1', label: '戒指' },
];

const AVATAR_LEFT = ['帽子', '头部', '脸部', '胸部'] as const;
const AVATAR_RIGHT = ['上衣', '腰部', '下装', '鞋子'] as const;
const PET_GEAR_SLOTS = ['红色宠物装备', '蓝色宠物装备', '绿色宠物装备'] as const;

const RARITY_TIER_NOTE: Readonly<Record<Rarity, string>> = {
  white: '白装 · 普通',
  blue: '蓝装 · 高级',
  purple: '紫装 · 稀有',
  inherit: '紫装 · 传承',
  brave: '红装 · 远古',
  pink: '粉装 · 神器',
  ss: '黄装 · 史诗',
};

/** 基于面板属性计算确定性战斗力展示值（换装 / 增幅后自动重算） */
function computeCombatPower(stats: StatPanel): number {
  const atkPower = Math.max(stats.physicalAtk, stats.magicalAtk) * 2.2 + stats.independent * 1.9 + stats.ignoreAtk * 2.6;
  const baseStat = (stats.str + stats.int) * 2.4 + (stats.vit + stats.spr) * 0.9;
  const critFactor = 1 + Math.max(stats.pcrit, stats.mcrit) * 0.65;
  const eleMax = Math.max(stats.elStrong.fire, stats.elStrong.ice, stats.elStrong.light, stats.elStrong.dark);
  const dmgFactor = 1 + (stats.damagePct + stats.additionalPct) / 100 + eleMax / 220;
  const survival = stats.hp * 0.05 + (stats.pdef + stats.mdef) * 0.14 + stats.antiMagic * 18;
  return Math.max(100, Math.round((atkPower + baseStat) * critFactor * dmgFactor + survival));
}

export function showCharacterStatusScreen(options: CharacterStatusOptions): ScreenHandle {
  const mount = mountScreen({ parent: options.parent, className: 'is-modal gamepanel', panelClassName: 'character-status-panel' });
  const { panel } = mount;
  const { equipment } = buildInventoryView(options.bag);
  const stats = computePanel(heroStatsFor(options.characterId, options.bag.loadout).block);
  const charDef = getCharacter(options.characterId);
  const equippedTitle = options.bag.loadout.title;
  const titleText = equippedTitle ? itemViewOf(equippedTitle).name : (charDef?.title ?? '');
  const combatPower = computeCombatPower(stats);

  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', '角色面板');

  let activePaperTab: PaperTab = 'character';
  let activeStatTab: StatTab = 'basic';
  let pinnedSlot: EquipSlot | null = null;

  // —— 顶部 Tab（角色 / 装扮 / 宠物）+ 关闭 ——
  const head = el('header', 'gamepanel-head character-status-head');
  const paperTabsNav = el('nav', 'character-tabs');
  paperTabsNav.setAttribute('role', 'tablist');
  paperTabsNav.setAttribute('aria-label', '角色视图');

  const paperTabDefs: readonly { id: PaperTab; label: string }[] = [
    { id: 'character', label: '角色' },
    { id: 'avatar', label: '装扮' },
    { id: 'pet', label: '宠物' },
  ];
  const paperTabButtons = new Map<PaperTab, HTMLButtonElement>();
  for (const def of paperTabDefs) {
    const tabBtn = button(def.label, 'character-tab');
    tabBtn.type = 'button';
    tabBtn.setAttribute('role', 'tab');
    tabBtn.dataset.tab = def.id;
    tabBtn.addEventListener('click', () => {
      if (activePaperTab === def.id) return;
      activePaperTab = def.id;
      pinnedSlot = null;
      syncPaperTabs();
      renderPaper();
    });
    paperTabButtons.set(def.id, tabBtn);
    paperTabsNav.appendChild(tabBtn);
  }

  const close = button('关闭', 'btn btn-ghost btn-sm');
  close.addEventListener('click', options.onClose);
  head.append(paperTabsNav, close);

  // —— 左侧人物与装备展示区（不放名称/称号） ——
  const paper = el('section', 'character-paper');
  paper.setAttribute('aria-label', '角色穿戴与外观');

  const popover = el('div', 'character-slot-popover is-hidden');
  popover.setAttribute('role', 'status');
  popover.setAttribute('aria-live', 'polite');

  function showSlotPopover(label: string, item?: ItemView): void {
    popover.replaceChildren();
    const header = el('div', 'character-popover-head');
    const titleSpan = el('strong', item ? `inv-rarity ${item.nameClass}` : 'character-popover-empty', item ? item.name : `${label} · 未装备`);
    if (item) titleSpan.dataset.rarity = item.rarity;
    header.append(titleSpan, el('span', 'character-popover-slot', label));
    popover.appendChild(header);
    if (item) {
      const metaParts = [RARITY_TIER_NOTE[item.rarity] ?? item.rarityLabel];
      if (item.enhance > 0) metaParts.push(`强化 +${item.enhance}`);
      if (item.amplify > 0) metaParts.push(`增幅 +${item.amplify}`);
      if (item.enchantName) metaParts.push(`附魔 ${item.enchantName}`);
      const metaEl = el('div', 'character-popover-meta inv-rarity', metaParts.join(' · '));
      metaEl.dataset.rarity = item.rarity;
      popover.appendChild(metaEl);
      if (item.lines.length > 0) {
        const list = el('ul', 'character-popover-lines');
        for (const line of item.lines.slice(0, 5)) list.appendChild(el('li', '', line));
        popover.appendChild(list);
      }
    }
    popover.classList.remove('is-hidden');
  }

  function hideSlotPopover(): void {
    popover.classList.add('is-hidden');
  }

  function buildEquipSlot(spec: SlotDisplaySpec, extraClass = ''): HTMLButtonElement {
    const entry = equipment.find((candidate) => candidate.slot === spec.slot);
    const item = entry?.item ?? undefined;
    const control = button('', `character-slot${item ? ' has-item' : ''}${extraClass ? ` ${extraClass}` : ''}`);
    const aria = `${spec.label} · ${item?.name ?? '未装备'}`;
    control.title = aria;
    control.setAttribute('aria-label', aria);
    control.setAttribute('aria-pressed', String(pinnedSlot === spec.slot));
    if (item) control.dataset.rarity = item.rarity;

    const iconBox = el('span', 'character-slot-icon');
    iconBox.appendChild(panelIcon(SLOT_FAMILY[spec.slot], item ? undefined : 0x827d77));
    if (item && (item.enhance > 0 || item.amplify > 0)) {
      const plusVal = item.amplify > 0 ? `+${item.amplify}` : `+${item.enhance}`;
      const badge = el('span', `character-slot-plus${item.amplify > 0 ? ' is-amplify' : ''}`, plusVal);
      iconBox.appendChild(badge);
    }
    control.append(iconBox, el('span', 'character-slot-label', spec.label));

    control.addEventListener('mouseenter', () => {
      if (!pinnedSlot) showSlotPopover(spec.label, item);
    });
    control.addEventListener('mouseleave', () => {
      if (!pinnedSlot) hideSlotPopover();
    });
    control.addEventListener('click', () => {
      if (pinnedSlot === spec.slot) {
        pinnedSlot = null;
        control.setAttribute('aria-pressed', 'false');
        hideSlotPopover();
      } else {
        paper.querySelectorAll<HTMLButtonElement>('.character-slot[aria-pressed="true"]').forEach((node) => node.setAttribute('aria-pressed', 'false'));
        pinnedSlot = spec.slot;
        control.setAttribute('aria-pressed', 'true');
        showSlotPopover(spec.label, item);
      }
    });
    return control;
  }

  function renderPaper(): void {
    paper.replaceChildren();
    hideSlotPopover();

    if (activePaperTab === 'character') {
      const topRow = el('div', 'character-paper-top');
      topRow.appendChild(buildEquipSlot(TOP_SLOT, 'is-top-slot'));

      const middle = el('div', 'character-paper-middle');
      const leftRail = el('div', 'character-slot-rail');
      for (const spec of LEFT_SLOTS) leftRail.appendChild(buildEquipSlot(spec));

      const stage = el('div', 'character-stage');
      stage.appendChild(characterArt(options.characterId));

      const rightRail = el('div', 'character-slot-rail');
      for (const spec of RIGHT_SLOTS) rightRail.appendChild(buildEquipSlot(spec));

      middle.append(leftRail, stage, rightRail);
      paper.append(topRow, middle, popover);
      return;
    }

    if (activePaperTab === 'avatar') {
      const middle = el('div', 'character-paper-middle is-avatar-mode');
      const leftRail = el('div', 'character-slot-rail');
      for (const name of AVATAR_LEFT) {
        const slot = el('div', 'character-cosmetic-slot');
        slot.append(el('span', 'character-cosmetic-glyph', '衣'), el('span', 'character-slot-label', name));
        leftRail.appendChild(slot);
      }
      const stage = el('div', 'character-stage');
      stage.append(characterArt(options.characterId), el('span', 'character-placeholder-badge', '装扮外观系统敬请期待'));
      const rightRail = el('div', 'character-slot-rail');
      for (const name of AVATAR_RIGHT) {
        const slot = el('div', 'character-cosmetic-slot');
        slot.append(el('span', 'character-cosmetic-glyph', '饰'), el('span', 'character-slot-label', name));
        rightRail.appendChild(slot);
      }
      middle.append(leftRail, stage, rightRail);
      paper.append(middle);
      return;
    }

    // 宠物分页
    const petWrap = el('div', 'character-pet-stage');
    const altar = el('div', 'character-pet-altar');
    altar.append(el('div', 'character-pet-ring'), el('div', 'character-pet-silhouette', '宠'), el('p', 'character-pet-empty-title', '暂未携带宠物'), el('p', 'character-pet-empty-note', '宠物系统与辅助装备将在后续版本开放'));
    const gearRow = el('div', 'character-pet-gears');
    for (const gearName of PET_GEAR_SLOTS) {
      const gear = el('div', 'character-cosmetic-slot is-pet-gear');
      gear.append(el('span', 'character-cosmetic-glyph', '◇'), el('span', 'character-slot-label', gearName));
      gearRow.appendChild(gear);
    }
    petWrap.append(altar, gearRow);
    paper.append(petWrap);
  }

  function syncPaperTabs(): void {
    for (const [id, btn] of paperTabButtons) {
      const selected = id === activePaperTab;
      btn.setAttribute('aria-selected', String(selected));
      btn.classList.toggle('is-active', selected);
    }
  }

  // —— 右侧：角色信息卡（名称/称号/经验值/战斗力） + 满宽属性 Tab + 属性列表 ——
  const summary = el('section', 'character-stats');

  const overview = el('div', 'character-overview');
  const overviewTop = el('div', 'character-overview-top');
  const nameGroup = el('div', 'character-overview-namegroup');
  nameGroup.append(
    el('span', 'character-overview-name', options.name),
    el('span', 'character-overview-level', `Lv.${stats.level}`),
  );
  if (titleText) nameGroup.appendChild(el('span', 'character-overview-title', titleText));

  const powerBox = el('div', 'character-overview-power');
  powerBox.append(
    el('span', 'character-overview-power-label', '战斗力'),
    el('strong', 'character-overview-power-value', formatNumber(combatPower)),
  );
  overviewTop.append(nameGroup, powerBox);

  const capped = stats.level >= LEVEL_CAP;
  const expPct = capped ? 100 : Math.max(0, Math.min(100, Math.round((stats.level / LEVEL_CAP) * 100)));
  const expText = capped ? 'MAX (100%)' : `${expPct}%`;
  const overviewExp = el('div', 'character-overview-exp');
  const expMeta = el('div', 'character-overview-exp-meta');
  expMeta.append(el('span', '', '经验值'), el('span', 'character-overview-exp-val', expText));
  const expBar = el('div', 'character-overview-exp-bar');
  expBar.setAttribute('role', 'progressbar');
  expBar.setAttribute('aria-valuemin', '0');
  expBar.setAttribute('aria-valuemax', '100');
  expBar.setAttribute('aria-valuenow', String(expPct));
  const expFill = el('span', 'character-overview-exp-fill');
  expFill.style.width = `${expPct}%`;
  expBar.appendChild(expFill);
  overviewExp.append(expMeta, expBar);

  overview.append(overviewTop, overviewExp);

  const statHeader = el('div', 'character-stats-head');
  const statTabsNav = el('nav', 'character-stat-tabs');
  statTabsNav.setAttribute('role', 'tablist');
  statTabsNav.setAttribute('aria-label', '属性分类');

  const statTabButtons = new Map<StatTab, HTMLButtonElement>();
  const statTabDefs: readonly { id: StatTab; label: string }[] = [
    { id: 'basic', label: '基础属性' },
    { id: 'advanced', label: '高级属性' },
  ];
  for (const def of statTabDefs) {
    const tabBtn = button(def.label, 'character-stat-tab');
    tabBtn.type = 'button';
    tabBtn.setAttribute('role', 'tab');
    tabBtn.dataset.tab = def.id;
    tabBtn.addEventListener('click', () => {
      if (activeStatTab === def.id) return;
      activeStatTab = def.id;
      syncStatTabs();
      renderStats();
    });
    statTabButtons.set(def.id, tabBtn);
    statTabsNav.appendChild(tabBtn);
  }
  statHeader.appendChild(statTabsNav);

  const values = el('dl', 'character-stat-grid');
  const number = formatNumber;
  const percentage = (value: number): string => `${Number(value.toFixed(1))}%`;

  const basicRows: readonly [StatIconKind, string, string][] = [
    ['hp', '生命上限', number(stats.hp)],
    ['mp', '魔力上限', number(stats.mp)],
    ['str', '力量', number(stats.str)],
    ['int', '智力', number(stats.int)],
    ['vit', '体力', number(stats.vit)],
    ['spr', '精神', number(stats.spr)],
    ['physicalAtk', '物理攻击', number(stats.physicalAtk)],
    ['magicalAtk', '魔法攻击', number(stats.magicalAtk)],
    ['independent', '独立攻击', number(stats.independent)],
    ['pdef', '物理防御', number(stats.pdef)],
    ['mdef', '魔法防御', number(stats.mdef)],
    ['fatigue', '疲劳值', `${options.fatigue.value} / ${options.fatigue.max}`],
  ];

  const advancedRows: readonly [StatIconKind, string, string][] = [
    ['pcrit', '物理暴击', percentage(stats.pcrit * 100)],
    ['mcrit', '魔法暴击', percentage(stats.mcrit * 100)],
    ['aspd', '攻击速度', percentage(stats.aspd)],
    ['cast', '施放速度', percentage(stats.cast)],
    ['mspd', '移动速度', percentage(stats.mspd)],
    ['hit', '命中率加成', percentage(stats.hitPct)],
    ['evade', '回避率', percentage(stats.evadePct)],
    ['antiMagic', '抗魔值', number(stats.antiMagic)],
    ['weaponElement', '武器属性', stats.weaponElement ? ELEMENT_LABELS[stats.weaponElement] : '无'],
    ['ignoreAtk', '无视攻击', number(stats.ignoreAtk)],
    ['damagePct', '黄字增伤', percentage(stats.damagePct)],
    ['additionalPct', '白字附加', percentage(stats.additionalPct)],
    ['fire', '火强 / 火抗', `${number(stats.elStrong.fire)} / ${number(stats.elResist.fire)}`],
    ['ice', '冰强 / 冰抗', `${number(stats.elStrong.ice)} / ${number(stats.elResist.ice)}`],
    ['light', '光强 / 光抗', `${number(stats.elStrong.light)} / ${number(stats.elResist.light)}`],
    ['dark', '暗强 / 暗抗', `${number(stats.elStrong.dark)} / ${number(stats.elResist.dark)}`],
  ];

  function renderStats(): void {
    values.replaceChildren();
    const list = activeStatTab === 'basic' ? basicRows : advancedRows;
    for (const [iconKind, label, value] of list) {
      const row = el('div', 'character-stat-row');
      const dt = el('dt', 'character-stat-dt');
      dt.append(statIcon(iconKind), el('span', 'character-stat-name', label));
      row.append(dt, el('dd', 'character-stat-dd', value));
      values.appendChild(row);
    }
  }

  function syncStatTabs(): void {
    for (const [id, btn] of statTabButtons) {
      const selected = id === activeStatTab;
      btn.setAttribute('aria-selected', String(selected));
      btn.classList.toggle('is-active', selected);
    }
  }

  summary.append(overview, statHeader, values);

  syncPaperTabs();
  syncStatTabs();
  renderPaper();
  renderStats();

  const body = el('div', 'character-status-body');
  body.append(paper, summary);
  panel.append(head, body);
  mount.stagger();
  mount.addKeyHandler((event) => {
    if (!isEscapeKey(event)) return;
    event.preventDefault();
    if (pinnedSlot) {
      pinnedSlot = null;
      paper.querySelectorAll<HTMLButtonElement>('.character-slot[aria-pressed="true"]').forEach((node) => node.setAttribute('aria-pressed', 'false'));
      hideSlotPopover();
      return;
    }
    options.onClose();
  });
  close.focus({ preventScroll: true });
  return mount;
}
