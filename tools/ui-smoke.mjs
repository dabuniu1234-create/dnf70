#!/usr/bin/env node
/**
 * UI 全流程冒烟（真实输入）：本机 Chrome 无头 + CDP，不依赖任何 npm 包（Node ≥ 22 自带 fetch / WebSocket）。
 *
 * 走一遍：标题 → 选角（切职业 / 起名）→ 城镇（NPC 对话 / 选图 / J 武器图鉴）→ 战斗（HUD / 普攻命中 / 连击 / J 图鉴不暂停）
 *        → Esc 暂停 → 键盘设置改键 → 继续 → 结束并结算 → 回城 → 进地下城 → 回城 → 返回标题。
 * 每一步都检查 #ui-root 内没有元素超出视口（1280×720 与 iframe 900×600 各跑一遍），并存截图。
 *
 * 用法：node tools/ui-smoke.mjs [url] [截图目录]
 * 前置：pnpm build && pnpm preview（或任意静态托管 dist/ 的地址）；Chrome 路径可用 CHROME_PATH 覆盖。
 * 退出码：0 全部通过；1 有失败项。
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const TARGET_URL = process.argv[2] ?? 'http://127.0.0.1:4173/';
const OUT_DIR = process.argv[3] ?? 'out/ui-smoke';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DEBUG_PORT = 9400 + Math.floor(Math.random() * 400);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
mkdirSync(OUT_DIR, { recursive: true });

// ---------------------------------------------------------------- CDP 客户端

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 0;
    this.pending = new Map();
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id !== undefined) {
        const waiter = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (!waiter) return;
        if (message.error) waiter.reject(new Error(`${waiter.method}: ${message.error.message}`));
        else waiter.resolve(message.result);
      }
    });
  }

  send(method, params = {}, sessionId) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }
}

async function launchChrome() {
  const profile = mkdtempSync(join(tmpdir(), 'dnf-ui-smoke-'));
  const child = spawn(
    CHROME,
    [
      '--headless=new',
      `--remote-debugging-port=${DEBUG_PORT}`,
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--hide-scrollbars',
      '--mute-audio',
      '--window-size=1280,720',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  const deadline = Date.now() + 15000;
  let version = null;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`);
      if (response.ok) {
        version = await response.json();
        break;
      }
    } catch {
      // Chrome 还没起来
    }
    await sleep(100);
  }
  if (!version) {
    child.kill();
    throw new Error('Chrome 无头启动失败（15s 内没有调试端口）');
  }
  return {
    child,
    version,
    async close() {
      try {
        await Promise.race([browserCdp?.send('Browser.close'), sleep(1500)]);
      } catch {
        // 忽略：Chrome 可能已经退出
      }
      child.kill();
      await sleep(300);
      try {
        rmSync(profile, { recursive: true, force: true });
      } catch {
        // 临时目录清理失败不影响结果
      }
    },
  };
}

let browserCdp = null;
const chrome = await launchChrome();
const ws = new WebSocket(chrome.version.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true });
  ws.addEventListener('error', () => reject(new Error('CDP WebSocket 连接失败')), { once: true });
});
browserCdp = new Cdp(ws);

const { targetInfos } = await browserCdp.send('Target.getTargets');
const page = targetInfos.find((target) => target.type === 'page');
if (!page) throw new Error('找不到页面 target');
const { sessionId } = await browserCdp.send('Target.attachToTarget', { targetId: page.targetId, flatten: true });
const send = (method, params = {}) => browserCdp.send(method, params, sessionId);

await send('Page.enable');
await send('Runtime.enable');

// ---------------------------------------------------------------- 页面助手

const evaluate = async (expression) => {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) {
    throw new Error(`页面脚本异常：${result.exceptionDetails.exception?.description ?? result.exceptionDetails.text}`);
  }
  return result.result.value;
};

const waitFor = async (expression, label, timeout = 10000) => {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    last = await evaluate(expression);
    if (last) return last;
    await sleep(50);
  }
  throw new Error(`等待超时：${label}（最后值 ${JSON.stringify(last)}）`);
};

const snapshot = () => evaluate('window.__OHMYGAME_PLAYTEST__ ? window.__OHMYGAME_PLAYTEST__.snapshot() : null');

const KEYS = {
  Enter: { code: 'Enter', key: 'Enter', vk: 13, text: '\r' },
  Escape: { code: 'Escape', key: 'Escape', vk: 27 },
  ArrowLeft: { code: 'ArrowLeft', key: 'ArrowLeft', vk: 37 },
  ArrowUp: { code: 'ArrowUp', key: 'ArrowUp', vk: 38 },
  ArrowRight: { code: 'ArrowRight', key: 'ArrowRight', vk: 39 },
  ArrowDown: { code: 'ArrowDown', key: 'ArrowDown', vk: 40 },
};
const letter = (ch) => {
  const upper = ch.toUpperCase();
  return { code: `Key${upper}`, key: ch, vk: upper.charCodeAt(0), text: ch };
};

const keyDown = (def) =>
  send('Input.dispatchKeyEvent', {
    type: def.text ? 'keyDown' : 'rawKeyDown',
    code: def.code,
    key: def.key,
    text: def.text,
    unmodifiedText: def.text,
    windowsVirtualKeyCode: def.vk,
    nativeVirtualKeyCode: def.vk,
  });
const keyUp = (def) =>
  send('Input.dispatchKeyEvent', { type: 'keyUp', code: def.code, key: def.key, windowsVirtualKeyCode: def.vk, nativeVirtualKeyCode: def.vk });
const press = async (def) => {
  await keyDown(def);
  await sleep(30);
  await keyUp(def);
};

/** 按住方向键直到条件满足（移动 / 纵深对位用），超时抛错但一定松键 */
const holdUntil = async (def, expression, label, timeout = 6000) => {
  await keyDown(def);
  try {
    return await waitFor(expression, label, timeout);
  } finally {
    await keyUp(def);
  }
};

const rectOf = (selector) =>
  evaluate(`(() => {
    const node = document.querySelector(${JSON.stringify(selector)});
    if (!node) return null;
    node.scrollIntoView({ block: 'center', inline: 'center' });
    const rect = node.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, w: rect.width, h: rect.height };
  })()`);

/** 真实鼠标点击（走浏览器输入管线：被遮挡会点不到，与玩家一致） */
const click = async (selector) => {
  const rect = await rectOf(selector);
  if (!rect) throw new Error(`找不到元素 ${selector}`);
  if (rect.w === 0 || rect.h === 0) throw new Error(`元素不可见 ${selector}`);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
};

const clickAt = async (x, y) => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
};

const shot = async (name) => {
  await settle(); // 等入场动效结束
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(OUT_DIR, `${name}.png`), Buffer.from(data, 'base64'));
};

/**
 * #ui-root 里是否有元素超出视口（html/body/#ui-root 都是 overflow:hidden，所以必须量矩形）。
 * 被视口内的滚动容器（如面板内部滚动）裁掉的内容不算溢出，单独计数报告。
 */
const overflow = () =>
  evaluate(`(() => {
    const vw = window.innerWidth, vh = window.innerHeight;
    const bad = [];
    let clipped = 0;
    const clippedByScroller = (node) => {
      for (let p = node.parentElement; p && p.id !== 'ui-root'; p = p.parentElement) {
        const cs = getComputedStyle(p);
        if (/(auto|scroll|hidden)/.test(cs.overflowY + cs.overflowX)) {
          const r = p.getBoundingClientRect();
          if (r.left >= -0.5 && r.right <= vw + 0.5 && r.top >= -0.5 && r.bottom <= vh + 0.5) return true;
        }
      }
      return false;
    };
    for (const node of document.querySelectorAll('#ui-root *')) {
      const r = node.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (r.right > vw + 0.5 || r.left < -0.5 || r.bottom > vh + 0.5 || r.top < -0.5) {
        if (clippedByScroller(node)) {
          clipped += 1;
          continue;
        }
        bad.push((typeof node.className === 'string' ? node.className : node.tagName).slice(0, 48) + ' @' + Math.round(r.left) + ',' + Math.round(r.top) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
      }
    }
    return { vw, vh, badCount: bad.length, bad: bad.slice(0, 8), clipped };
  })()`);

/** 面板是否不需要内部滚动就能看全（scrollHeight ≤ clientHeight） */
const panelFits = (selector) =>
  evaluate(`(() => { const p = document.querySelector(${JSON.stringify(selector)}); return p ? { fits: p.scrollHeight <= p.clientHeight + 1, scrollHeight: p.scrollHeight, clientHeight: p.clientHeight } : null; })()`);

// ---------------------------------------------------------------- 断言

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? `  — ${detail}` : ''}`);
};
const checkNoOverflow = async (label) => {
  const o = await overflow();
  check(`${label}：无元素超出视口（${o.vw}×${o.vh}）`, o.badCount === 0, o.badCount ? o.bad.join(' | ') : o.clipped ? `（${o.clipped} 个节点在面板内部滚动区内）` : '');
};
/** 等入场动效结束再截图（否则截到半透明的错落入场） */
const settle = () => sleep(700);
const step = async (label, fn) => {
  console.log(`\n[ ${label} ]`);
  try {
    await fn();
  } catch (error) {
    check(label, false, error.message);
    try {
      await shot(`FAIL-${label.replace(/[^\w\u4e00-\u9fa5]+/g, '_')}`);
    } catch {
      // 截图失败不影响结论
    }
  }
};

const setViewport = (width, height) =>
  send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });

const openGame = async () => {
  await waitFor(`window.__OHMYGAME_PLAYTEST__?.snapshot()?.scene === 'game' && !!document.querySelector('.flow-root[data-screen="game"]')`, '战斗场景');
  await waitFor(`document.querySelectorAll('.hud .slot').length === 14`, 'HUD 技能槽');
};

/** 走到木桩旁边并对齐纵深（自适应点按，不依赖具体移速） */
const approachDummy = async () => {
  for (let i = 0; i < 30; i++) {
    const snap = await snapshot();
    const dx = 520 - snap.player.x;
    const dy = 40 - snap.player.y;
    if (Math.abs(dx) <= 56 && Math.abs(dy) <= 10) return snap;
    const horizontal = Math.abs(dx) > 50 ? (dx > 0 ? KEYS.ArrowRight : KEYS.ArrowLeft) : null;
    const vertical = Math.abs(dy) > 8 ? (dy > 0 ? KEYS.ArrowDown : KEYS.ArrowUp) : null;
    const ms = Math.min(500, Math.max(70, Math.max(Math.abs(dx) - 50, Math.abs(dy)) * 2.2));
    if (horizontal) await keyDown(horizontal);
    if (vertical) await keyDown(vertical);
    await sleep(ms);
    if (horizontal) await keyUp(horizontal);
    if (vertical) await keyUp(vertical);
    await sleep(90);
  }
  return snapshot();
};

// ================================================================ 第一遍：1280×720

await step('1280×720 · 标题', async () => {
  await setViewport(1280, 720);
  await send('Page.navigate', { url: TARGET_URL });
  await waitFor(`!!document.querySelector('[data-action="start"]')`, '标题页', 20000);
  const snap = await snapshot();
  check('标题页出现', snap?.screen === 'title', JSON.stringify(snap));
  await shot('1280-01-title');
  await checkNoOverflow('标题页');
});

await step('键盘 Enter → 选角', async () => {
  await press(KEYS.Enter);
  await waitFor(`!!document.querySelector('[data-action="confirm-character"]')`, '选角页');
  check('Enter 进入选角页', (await snapshot())?.screen === 'select');
  const cards = await evaluate(`[...document.querySelectorAll('.char-card')].map((c) => c.getAttribute('data-character'))`);
  check('三张职业卡', cards.join(',') === 'swordmaster,berserker,asura', cards.join(','));
  await shot('1280-02-select');
  await checkNoOverflow('选角页');
});

await step('选角：→ 切职业 / 起名 / 创建', async () => {
  await press(KEYS.ArrowRight);
  await waitFor(`document.querySelector('[data-character="berserker"]').getAttribute('aria-pressed') === 'true'`, '→ 选中狂战士');
  await click('[data-field="character-name"]');
  await send('Input.insertText', { text: '灰盒剑士' });
  const name = await evaluate(`document.querySelector('[data-field="character-name"]').value`);
  check('角色名输入', name === '灰盒剑士', name);
  await click('[data-action="confirm-character"]');
  await waitFor(`!!document.querySelector('[data-action="open-character"]')`, '城镇页');
  const snap = await snapshot();
  check('进入城镇（狂战士 / 灰盒剑士）', snap?.screen === 'town' && snap?.characterId === 'berserker' && snap?.characterName === '灰盒剑士', JSON.stringify(snap));
  const npcIds = snap.npcs.map(({ id }) => id);
  check('城镇 NPC：赛丽亚 / 凯丽 / 克伦特', ['selia', 'kiri', 'krent'].every((id) => npcIds.includes(id)), npcIds.join(','));
  const fatigue = await evaluate(`document.querySelector('[data-resource="stamina"]')?.getAttribute('aria-valuetext')`);
  check('城镇疲劳显示', !!fatigue, fatigue);
  await shot('1280-03-town');
  await checkNoOverflow('城镇');
});

await step('城镇：I 背包 / 装备栏（选物品 → 穿戴 → 脱下）→ K 技能窗口', async () => {
  await press(letter('i'));
  await waitFor(`!!document.querySelector('.inv-panel')`, '背包面板');
  check('I 打开背包（城镇，页面标记 data-panel=inventory）', (await snapshot())?.screen === 'town' && (await evaluate(`document.querySelector('.flow-root').dataset.panel`)) === 'inventory');
  await settle();
  const inv = await evaluate(`({
    slots: document.querySelectorAll('.inv-slot').length,
    items: document.querySelectorAll('.inv-cell:not(.is-empty)').length,
    weapon: document.querySelector('.inv-slot[data-slot="weapon"] .inv-slot-name')?.textContent,
    gold: document.querySelector('.inv-gold')?.textContent,
    totals: document.querySelectorAll('.inv-totals-list li').length,
    materials: document.querySelectorAll('.inv-cell[data-material]').length,
    shortcuts: [...document.querySelectorAll('.town-top [data-action]')].map((b) => b.getAttribute('data-action')),
  })`);
  check('背包：14 部位 + 演示物品 + 金币 + 穿戴汇总 + 材料 + 城镇入口按钮', inv.slots === 14 && inv.items >= 6 && inv.weapon === '万仞圣光剑' && !!inv.gold && inv.totals > 0 && inv.materials >= 3 && inv.shortcuts.includes('open-inventory') && inv.shortcuts.includes('open-skill-window'), JSON.stringify(inv));
  await shot('1280-03b-inventory-town');
  await checkNoOverflow('背包（城镇）');
  const tuluUid = await evaluate(`document.querySelector('.inv-cell[aria-label="屠戮之刃"]')?.dataset.uid ?? ''`);
  await click(`.inv-cell[data-uid="${tuluUid}"]`);
  await waitFor(`!!document.querySelector('[data-action="equip"]')`, '穿戴按钮');
  const detail = await evaluate(`({ name: document.querySelector('.inv-card-name')?.textContent, lines: document.querySelectorAll('.inv-card-lines li').length, rarity: document.querySelector('.inv-card-name')?.dataset.rarity })`);
  check('点击物品 → 详情卡（名称 / 品级 / 属性）', detail.name === '屠戮之刃' && detail.rarity === 'pink' && detail.lines > 0, JSON.stringify(detail));
  await click('[data-action="equip"]');
  await waitFor(`(document.querySelector('.inv-slot[data-slot="weapon"] .inv-slot-name')?.textContent ?? '').startsWith('屠戮之刃')`, '穿上屠戮之刃');
  check('穿戴 → 武器槽更新、原武器换回背包', await evaluate(`!!document.querySelector('.inv-cell[aria-label="万仞圣光剑"]')`));
  await click('.inv-equipped summary');
  await click('.inv-slot[data-slot="weapon"]');
  await waitFor(`!!document.querySelector('[data-action="unequip"]')`, '脱下按钮');
  await click('[data-action="unequip"]');
  await waitFor(`document.querySelector('.inv-slot[data-slot="weapon"] .inv-slot-name')?.textContent === '—'`, '脱下');
  check('脱下 → 武器槽空、物品回背包', await evaluate(`!!document.querySelector('.inv-cell[aria-label="屠戮之刃"]')`));
  await press(letter('i'));
  await waitFor(`!document.querySelector('.inv-panel')`, 'I 关闭背包');
  check('再按 I 关闭背包（城镇不回标题）', (await snapshot())?.screen === 'town' && (await evaluate(`document.querySelector('.flow-root').dataset.panel`)) === undefined);
  await press(letter('k'));
  await waitFor(`!!document.querySelector('.skillwin-panel')`, '技能窗口');
  const skill = await evaluate(`({
    slots: document.querySelectorAll('.skillwin-slot').length,
    rows: document.querySelectorAll('.skillwin-row').length,
    passive: document.querySelectorAll('.skillwin-passive-row').length,
    key0: document.querySelector('.skillwin-slot .skillwin-slot-key')?.textContent,
    title: document.querySelector('.gamepanel-kicker')?.textContent,
  })`);
  check('K 技能窗口（狂战士）：14 格 + 主动 + 被动 + 角色二觉名', skill.slots === 14 && skill.rows > 0 && skill.passive > 0 && skill.key0 === 'X' && skill.title.includes('帝血弑天'), JSON.stringify(skill));
  await settle();
  await shot('1280-03c-skillwin-town');
  await checkNoOverflow('技能窗口（城镇）');
  await press(KEYS.Escape);
  await waitFor(`!document.querySelector('.skillwin-panel')`, 'Esc 关闭技能窗口');
  check('Esc 关闭技能窗口（城镇不回标题）', (await snapshot())?.screen === 'town');
});

await step('城镇：点击画布里的 NPC', async () => {
  const { npcs, view, scrollX } = await snapshot();
  const clickNpc = (id) => {
    const npc = npcs.find((entry) => entry.id === id);
    return clickAt((npc.x - scrollX) * view.zoom, (view.groundY + npc.y - 52) * view.zoom);
  };
  await clickNpc('kiri');
  await waitFor(`!!document.querySelector('.dialog-panel')`, '凯丽对话');
  const text = await evaluate(`document.querySelector('.dialog-panel').textContent`);
  check('凯丽对话打开', text.includes('凯丽') && text.includes('修理装备'));
  await shot('1280-04-town-npc');
  await checkNoOverflow('NPC 对话');
  await press(KEYS.Escape);
  await waitFor(`!document.querySelector('.dialog-panel')`, 'Esc 关闭对话');
  check('Esc 关闭 NPC 对话', true);
  await clickNpc('selia');
  const opened = await waitFor(`document.querySelector('.dialog-panel')?.textContent ?? ''`, '赛丽亚对话', 3000);
  check('赛丽亚对话打开（画布方块点击）', opened.includes('赛丽亚'), opened.slice(0, 40));
  await press(KEYS.Escape);
  await waitFor(`!document.querySelector('.dialog-panel')`, 'Esc 关闭对话');
});

await step('城镇：J 武器图鉴（页签 / 键盘选择 / 详情 / 右上入口 / 关闭）', async () => {
  const shortcutActions = await evaluate(`[...document.querySelectorAll('.town-shortcut[data-action]')].map((b) => b.getAttribute('data-action'))`);
  check('右上快捷图标有「图鉴」入口（open-codex）', shortcutActions.includes('open-codex'), shortcutActions.join(','));
  await press(letter('j'));
  await waitFor(`!!document.querySelector('.codex-panel')`, '武器图鉴');
  check('J 打开武器图鉴（城镇，页面标记 data-panel=codex）', (await snapshot())?.screen === 'town' && (await evaluate(`document.querySelector('.flow-root').dataset.panel`)) === 'codex');
  const codex = await evaluate(`(() => {
    const name = document.querySelector('.codex-name');
    const item = document.querySelector('.codex-item');
    return {
      tabs: [...document.querySelectorAll('.codex-tab')].map((t) => t.getAttribute('data-type')),
      active: document.querySelector('.codex-tab.is-active')?.getAttribute('data-type'),
      items: [...document.querySelectorAll('.codex-item')].map((i) => i.dataset.codexId + ':' + i.dataset.rarity),
      icon: document.querySelector('.codex-item .codex-icon-img')?.getAttribute('src')?.slice(0, 22),
      iconSize: [document.querySelector('.codex-item .codex-icon-img')?.width, document.querySelector('.codex-item .codex-icon-img')?.height],
      borderColor: item ? getComputedStyle(item).borderColor : '',
      detailId: document.querySelector('.codex-card')?.dataset.codexDetail,
      name: name?.textContent,
      nameColor: name ? getComputedStyle(name).color : '',
      meta: document.querySelector('.codex-meta')?.textContent,
      atk: [...document.querySelectorAll('.codex-atk > div')].map((d) => d.querySelector('dt').textContent + '=' + d.querySelector('dd').textContent),
      special: document.querySelector('.codex-special-text')?.textContent,
      facts: [...document.querySelectorAll('.codex-facts > div')].map((d) => d.querySelector('dt').textContent + '=' + d.querySelector('dd').textContent),
      source: document.querySelector('.codex-source')?.textContent,
      art: document.querySelector('.codex-art-img')?.getAttribute('src')?.slice(0, 22),
      artSize: [document.querySelector('.codex-art-img')?.width, document.querySelector('.codex-art-img')?.height],
      stub: document.querySelector('.codex-stub-badge')?.textContent,
    };
  })()`);
  // 品级色：粉 #ff7fd0 / SS #ff9a2e（computed color）
  const orange = /255,\s*154,\s*46/;
  check(
    '图鉴：5 页签（默认太刀）+ 列表（64×64 图标 + 名称 + 等级 + 粉 / SS 品级色边框）',
    codex.tabs.join(',') === '太刀,光剑,巨剑,短剑,钝器' && codex.active === '太刀' && codex.items.length >= 2 && codex.items[0].startsWith('codex_tulu:ss') && codex.icon === 'data:image/png;base64,' && codex.iconSize.join('x') === '64x64' && orange.test(codex.borderColor),
    JSON.stringify(codex),
  );
  check(
    '图鉴详情：128×128 大图 / 名称（品级色）/ 等级·类型·品级 / 物攻·魔攻·属性 / 特殊属性 / 附加属性·外观 / 来源与置信度 / 占位角标',
    codex.detailId === 'codex_tulu' && codex.name === '屠戮之刃' && orange.test(codex.nameColor) && codex.meta.includes('Lv 55') && codex.meta.includes('太刀') && codex.meta.includes('史诗') && codex.atk.join(',').includes('物理攻击力=624') && codex.atk.join(',').includes('魔法攻击力=579') && codex.atk.join(',').includes('属性攻击=无') && codex.special.includes('30%') && codex.facts.length === 2 && codex.facts[0].startsWith('附加属性=') && codex.facts[1].startsWith('外观=') && codex.source.includes('来源') && codex.source.includes('置信度') && codex.art === 'data:image/png;base64,' && codex.artSize.join('x') === '128x128' && codex.stub === '占位数据',
    JSON.stringify(codex),
  );
  await settle();
  await shot('1280-03d-codex-town');
  await checkNoOverflow('武器图鉴（城镇）');
  const fits = await panelFits('.codex-panel');
  check('武器图鉴：1280×720 无需内部滚动即可看全', !!fits?.fits, JSON.stringify(fits));
  // ← → / Q E 切页签
  await press(KEYS.ArrowRight);
  await waitFor(`document.querySelector('.codex-tab.is-active')?.dataset.type === '光剑'`, '→ 切到光剑');
  check('→ 切到光剑页签（详情换成第一把）', (await evaluate(`document.querySelector('.codex-name')?.textContent`)) === '光炎剑-烈日裁决');
  await press(letter('e'));
  await waitFor(`document.querySelector('.codex-tab.is-active')?.dataset.type === '巨剑'`, 'E 切到巨剑');
  await press(letter('q'));
  await waitFor(`document.querySelector('.codex-tab.is-active')?.dataset.type === '光剑'`, 'Q 切回光剑');
  check('Q / E 切换页签', true);
  // ↑↓ 选武器
  await press(KEYS.ArrowDown);
  await waitFor(`document.querySelector('.codex-name')?.textContent === '千年之光'`, '↓ 选中千年之光');
  const down = await evaluate(`({ selected: document.querySelectorAll('.codex-item.is-selected').length, pressed: document.querySelector('.codex-item.is-selected')?.getAttribute('aria-pressed'), element: [...document.querySelectorAll('.codex-atk dd')][2]?.textContent, special: document.querySelector('.codex-special-text')?.textContent })`);
  check('↓ 选中下一把（千年之光：光属性攻击 + 光强 +20）', down.selected === 1 && down.pressed === 'true' && down.element === '光属性攻击' && down.special.includes('+20'), JSON.stringify(down));
  await settle();
  await shot('1280-03e-codex-town-lightsaber');
  await press(KEYS.ArrowUp);
  await waitFor(`document.querySelector('.codex-name')?.textContent === '光炎剑-烈日裁决'`, '↑ 选中光炎剑');
  check('↑ 回到上一把（50 级经典角标）', (await evaluate(`document.querySelectorAll('.codex-classic').length`)) === 1);
  // 鼠标：点页签 / 点条目
  await click('.codex-tab[data-type="钝器"]');
  await waitFor(`document.querySelector('.codex-tab.is-active')?.dataset.type === '钝器'`, '点击钝器页签');
  await click('.codex-tab[data-type="短剑"]');
  await waitFor(`document.querySelector('.codex-tab.is-active')?.dataset.type === '短剑'`, '点击短剑页签');
  await click('.codex-item[data-codex-id="codex_leiming"]');
  await waitFor(`document.querySelector('.codex-card')?.dataset.codexDetail === 'codex_leiming'`, '点击雷鸣剑');
  check('鼠标点页签 / 点条目切换详情', true);
  await press(KEYS.Escape);
  await waitFor(`!document.querySelector('.codex-panel')`, 'Esc 关闭图鉴');
  check('Esc 关闭图鉴（城镇不回标题）', (await snapshot())?.screen === 'town' && (await evaluate(`document.querySelector('.flow-root').dataset.panel`)) === undefined);
  // dock 按钮打开 → 再按 J 关闭
  await click('.town-shortcut[data-action="open-codex"]');
  await waitFor(`!!document.querySelector('.codex-panel')`, '右上图鉴图标');
  await press(letter('j'));
  await waitFor(`!document.querySelector('.codex-panel')`, 'J 关闭图鉴');
  check('右上「图鉴」图标打开 → 再按 J 关闭', (await snapshot())?.screen === 'town');
});

await step('城镇：M 选图 → Enter 进训练场', async () => {
  await press(letter('m'));
  await waitFor(`!!document.querySelector('.dungeon-panel')`, '地下城列表');
  const rows = await evaluate(`[...document.querySelectorAll('.dungeon-row')].map((r) => r.getAttribute('data-dungeon'))`);
  check('地下城列表（训练场 + 数据表 5 本）', rows.length === 6 && rows[0] === 'training', rows.join(','));
  await click('[data-dungeon="training"]');
  await waitFor(`document.querySelector('[data-dungeon="training"]').classList.contains('is-selected')`, '选中训练场');
  await shot('1280-05-town-dungeons');
  await checkNoOverflow('地下城列表');
  await press(KEYS.Enter);
  await openGame();
  const snap = await snapshot();
  check('进入战斗（训练场）', snap?.screen === 'game' && snap?.launch?.dungeonId === 'training', JSON.stringify(snap?.launch));
});

await step('战斗：HUD 内容', async () => {
  await sleep(500);
  const hud = await evaluate(`({
    name: document.querySelector('.hud-name')?.textContent,
    hp: document.querySelector('.hp-text')?.textContent,
    mpFill: document.querySelector('.mp-fill')?.style.width,
    slots: document.querySelectorAll('.hud .slot').length,
    keys: [...document.querySelectorAll('.hud .slot .key')].map((n) => n.textContent),
    stage: document.querySelector('.hud-stage-name')?.textContent,
    objective: document.querySelector('.hud-stage-objective')?.textContent,
    rooms: document.querySelectorAll('.hud-map .map-room').length,
    fatigue: document.querySelector('.hud .fatigue-text')?.textContent,
    bossHidden: document.querySelector('.hud-boss').classList.contains('is-hidden'),
    comboHidden: document.querySelector('.hud-combo').classList.contains('is-hidden'),
    hints: document.querySelector('.hud-hint')?.textContent,
  })`);
  check(
    'HUD：角色名 / HP / MP / 关卡与目标 / 小地图 / 疲劳',
    hud.name === '灰盒剑士' && !!hud.hp && !!hud.mpFill && hud.stage === '修炼道场' && !!hud.objective && hud.rooms === 1 && !!hud.fatigue,
    JSON.stringify(hud),
  );
  check('HUD：14 格技能槽 + 键位角标', hud.slots === 14 && hud.keys.filter(Boolean).length === 14, hud.keys.join(' '));
  check('HUD：无 Boss 时 Boss 条隐藏；无连击时连击隐藏', hud.bossHidden && hud.comboHidden === true, JSON.stringify({ bossHidden: hud.bossHidden, comboHidden: hud.comboHidden }));
  check('HUD 左下键位提示含「J 图鉴」', hud.hints.includes('J') && hud.hints.includes('图鉴'), hud.hints);
  await shot('1280-06-game');
  await checkNoOverflow('战斗 HUD');
});

await step('战斗：I / K / M 面板（不暂停、Esc 先关面板、再按一次关闭）', async () => {
  const t0 = (await snapshot()).tick;
  await press(letter('i'));
  await waitFor(`!!document.querySelector('.inv-panel')`, '战斗中背包');
  await sleep(350);
  check('战斗中开背包：规则继续推进（不暂停）', (await snapshot()).tick > t0, `tick ${t0} → ${(await snapshot()).tick}`);
  check('页面标记 data-panel=inventory', (await evaluate(`document.querySelector('.flow-root').dataset.panel`)) === 'inventory');
  await settle();
  await shot('1280-06b-inventory-game');
  await checkNoOverflow('背包（战斗中）');
  await press(KEYS.Escape);
  await waitFor(`!document.querySelector('.inv-panel')`, 'Esc 关面板');
  check('Esc 先关面板，不进暂停菜单', (await evaluate(`!document.querySelector('[data-action="resume"]')`)) && (await snapshot())?.screen === 'game');
  await press(letter('k'));
  await waitFor(`!!document.querySelector('.skillwin-panel')`, '技能窗口（战斗）');
  const skillGame = await evaluate(`({ slots: document.querySelectorAll('.skillwin-slot').length, filled: document.querySelectorAll('.skillwin-slot:not(.is-empty)').length })`);
  check('战斗中 K 技能窗口：14 格、场景技能栏有技能', skillGame.slots === 14 && skillGame.filled >= 7, JSON.stringify(skillGame));
  await settle();
  await shot('1280-06c-skillwin-game');
  await checkNoOverflow('技能窗口（战斗中）');
  await press(letter('k'));
  await waitFor(`!document.querySelector('.skillwin-panel')`, 'K 关闭');
  await press(letter('m'));
  await waitFor(`!!document.querySelector('.mapwin-panel')`, '状态窗口');
  const map = await evaluate(`({
    current: document.querySelector('.mapwin-current-name')?.textContent,
    rooms: document.querySelectorAll('.mapwin-room').length,
    rows: document.querySelectorAll('.mapwin-row').length,
    currentRow: document.querySelectorAll('.mapwin-row.is-current').length,
    town: !!document.querySelector('[data-action="map-town"]'),
  })`);
  check('M 状态窗口：当前关卡 + 房间 + 全部条目（当前高亮）+ 回城入口', map.current === '修炼道场' && map.rooms === 1 && map.rows === 6 && map.currentRow === 1 && map.town, JSON.stringify(map));
  await settle();
  await shot('1280-06d-mapwin-game');
  await checkNoOverflow('状态窗口（战斗中）');
  await press(letter('m'));
  await waitFor(`!document.querySelector('.mapwin-panel')`, 'M 关闭');
  check('再按 M 关闭状态窗口（仍在战斗）', (await snapshot())?.screen === 'game');
  // J 武器图鉴：只读，不暂停；方向键 / Q E 在战斗中也能导航（这些键没绑动作）
  const t1 = (await snapshot()).tick;
  await press(letter('j'));
  await waitFor(`!!document.querySelector('.codex-screen.is-in-game .codex-panel')`, '战斗中武器图鉴');
  await sleep(350);
  check('战斗中 J 图鉴：规则继续推进（只读，不暂停）', (await snapshot()).tick > t1, `tick ${t1} → ${(await snapshot()).tick}`);
  check('页面标记 data-panel=codex', (await evaluate(`document.querySelector('.flow-root').dataset.panel`)) === 'codex');
  await press(KEYS.ArrowRight);
  await waitFor(`document.querySelector('.codex-tab.is-active')?.dataset.type === '光剑'`, '战斗中 → 切页签');
  await press(KEYS.ArrowDown);
  await waitFor(`document.querySelector('.codex-name')?.textContent === '千年之光'`, '战斗中 ↓ 选择');
  check('战斗中 ← → / ↑ ↓ 导航可用（方向键未被键位表占用）', true);
  await settle();
  await shot('1280-06e-codex-game');
  await checkNoOverflow('武器图鉴（战斗中）');
  await press(letter('j'));
  await waitFor(`!document.querySelector('.codex-panel')`, 'J 关闭图鉴');
  check('再按 J 关闭图鉴（仍在战斗）', (await snapshot())?.screen === 'game');
  await press(letter('j'));
  await waitFor(`!!document.querySelector('.codex-panel')`, '再次打开图鉴');
  await press(KEYS.Escape);
  await waitFor(`!document.querySelector('.codex-panel')`, 'Esc 关闭图鉴');
  check('战斗中 Esc 先关图鉴，不进暂停菜单', (await evaluate(`!document.querySelector('[data-action="resume"]')`)) && (await snapshot())?.screen === 'game');
});

await step('战斗：真实按键普攻 → 命中 / 连击 / 冷却', async () => {
  await approachDummy();
  let comboSeen = 0;
  const x = letter('x');
  for (let i = 0; i < 14; i++) {
    await press(x);
    await sleep(170);
    const hud = await evaluate(`({ combo: document.querySelector('.hud-combo').classList.contains('is-hidden') ? 0 : Number(document.querySelector('.hud-combo-count').textContent) })`);
    comboSeen = Math.max(comboSeen, hud.combo);
  }
  const snap = await snapshot();
  check('普攻命中木桩（lastHit）', !!snap.combat.lastHit, JSON.stringify(snap.combat.lastHit));
  check('run-stats 记录连击（maxCombo ≥ 2）', snap.run.maxCombo >= 2, JSON.stringify(snap.run));
  check('HUD 连击数显示（≥2 才出现）', comboSeen >= 2, `comboSeen=${comboSeen}`);
  check('击倒数进入 run-stats（kills ≤ maxCombo）', snap.run.kills >= 0 && snap.run.kills <= snap.run.maxCombo, `kills=${snap.run.kills}`);

  // 技能：等普攻收招回到待机后再按（收招中、取消窗之前的按键会被丢弃是战斗核心的已知简化），
  // 从待机施放快捷栏 1（默认 A）→ HUD 对应槽出现冷却遮罩与剩余秒，其它槽不受影响
  await sleep(800);
  const castSlot = await evaluate(`[...document.querySelectorAll('.hud .slot .key')].findIndex((n) => n.textContent === 'A')`);
  check('HUD 快捷栏 1 的角标是 A', castSlot === 1, `slotIndex=${castSlot}`);
  await press(letter('a'));
  await waitFor(`document.querySelectorAll('.hud .slot.cooling').length >= 1`, '技能槽冷却遮罩', 2000);
  const cooling = await evaluate(`[...document.querySelectorAll('.hud .slot')].map((s, i) => ({ i, cooling: s.classList.contains('cooling'), cd: s.querySelector('.cd').textContent }))`);
  const slot = cooling.find((s) => s.i === castSlot);
  check('HUD 技能槽冷却遮罩出现（待机施放 A）', !!slot?.cooling && !!slot.cd && slot.cd !== '0', JSON.stringify(cooling.filter((s) => s.cooling || s.cd)));
  await shot('1280-07-game-combat');
});

await step('Esc → 暂停菜单（场景暂停）', async () => {
  await press(KEYS.Escape);
  await waitFor(`!!document.querySelector('[data-action="resume"]')`, '暂停菜单');
  check('暂停菜单出现', (await snapshot())?.screen === 'pause');
  const buttons = await evaluate(`[...document.querySelectorAll('[data-action]')].map((b) => b.getAttribute('data-action'))`);
  check('暂停菜单项：继续 / 键盘设置 / 重新开始 / 结束并结算 / 回城 / 返回标题', ['resume', 'keybinds', 'restart', 'finish', 'town', 'title'].every((a) => buttons.includes(a)), buttons.join(','));
  await sleep(150);
  const t0 = (await snapshot()).tick;
  await sleep(400);
  const t1 = (await snapshot()).tick;
  check('暂停期间规则不推进', t0 === t1, `tick ${t0} → ${t1}`);
  await shot('1280-08-pause');
  await checkNoOverflow('暂停菜单');
});

await step('键盘设置：改键 → 生效 → 恢复默认 → 返回', async () => {
  await click('[data-action="keybinds"]');
  await waitFor(`!!document.querySelector('[data-action="keybind-back"]')`, '键盘设置页');
  check('键盘设置页出现（场景保持暂停）', (await snapshot())?.screen === 'keybinds');
  await settle();
  const fits = await panelFits('.keybind-panel');
  check('键盘设置：全部动作与按钮无需内部滚动即可看全', !!fits?.fits, JSON.stringify(fits));
  await shot('1280-09-keybinds');
  await checkNoOverflow('键盘设置页');
  await click('[data-key-action="jump"]');
  await waitFor(`document.querySelector('[data-key-action="jump"]').classList.contains('is-waiting') || !!document.querySelector('.keybind-waiting')`, '等待按键');
  await press(letter('q'));
  await waitFor(`document.querySelector('[data-key-action="jump"]').getAttribute('data-key') === 'Q'`, '跳跃改绑为 Q');
  check('跳跃改绑为 Q', true);
  await click('[data-action="keybind-reset"]');
  await waitFor(`document.querySelector('[data-key-action="jump"]').getAttribute('data-key') !== 'Q'`, '恢复默认');
  check('恢复默认键位', true);
  await click('[data-action="keybind-back"]');
  await waitFor(`!!document.querySelector('[data-action="resume"]')`, '回到暂停菜单');
  check('返回暂停菜单', (await snapshot())?.screen === 'pause');
});

await step('继续 → 场景恢复推进', async () => {
  const t0 = (await snapshot()).tick;
  await click('[data-action="resume"]');
  await waitFor(`window.__OHMYGAME_PLAYTEST__.snapshot().screen === 'game' && !document.querySelector('[data-action="resume"]')`, '恢复战斗');
  await sleep(400);
  const t1 = (await snapshot()).tick;
  check('恢复后规则继续推进', t1 > t0, `tick ${t0} → ${t1}`);
});

await step('暂停 → 结束并结算 → 结算面板 → 回城', async () => {
  await press(KEYS.Escape);
  await waitFor(`!!document.querySelector('[data-action="finish"]')`, '暂停菜单');
  await click('[data-action="finish"]');
  await waitFor(`!!document.querySelector('[data-action="town"]')`, '结算面板');
  const snap = await snapshot();
  check('结算面板出现（中途退出）', snap?.screen === 'result', JSON.stringify({ screen: snap?.screen, run: snap?.run }));
  const result = await evaluate(`({
    grade: document.querySelector('.grade')?.getAttribute('data-grade'),
    stats: [...document.querySelectorAll('.stat')].map((s) => s.getAttribute('data-stat') + '=' + s.querySelector('dd')?.textContent),
    drops: document.querySelector('.drop-title')?.textContent,
    buttons: [...document.querySelectorAll('.result-panel [data-action]')].map((b) => b.getAttribute('data-action')),
  })`);
  check(
    '结算：用时 / 击倒 / 最高连击 / 命中 / 伤害 + 掉落区 + 回城 / 再来一次 / 返回标题',
    ['time', 'kills', 'maxCombo', 'hits', 'dealt', 'taken'].every((key) => result.stats.some((s) => s.startsWith(key + '='))) && !!result.drops && ['town', 'retry', 'title'].every((a) => result.buttons.includes(a)),
    JSON.stringify(result),
  );
  await shot('1280-10-result');
  await checkNoOverflow('结算面板');
  await click('[data-action="town"]');
  await waitFor(`!!document.querySelector('[data-action="open-character"]')`, '回城');
  const town = await snapshot();
  check('回城（角色与疲劳保留）', town?.screen === 'town' && town?.characterId === 'berserker' && town?.fatigue === 156, JSON.stringify(town));
});

await step('进地下城（幽灵列车）→ 疲劳扣除 → 暂停 → 回城', async () => {
  await press(letter('m'));
  await waitFor(`!!document.querySelector('.dungeon-panel')`, '地下城列表');
  const rowText = await evaluate(`document.querySelector('[data-dungeon="ghost-train"]').textContent`);
  const cost = Number(/疲劳\s*(\d+)/.exec(rowText)?.[1] ?? NaN);
  await click('[data-dungeon="ghost-train"]');
  await waitFor(`document.querySelector('[data-dungeon="ghost-train"]').classList.contains('is-selected')`, '选中幽灵列车');
  await click('[data-action="enter-dungeon"]');
  await openGame();
  await waitFor(`document.querySelector('.hud-stage-name')?.textContent === '幽灵列车'`, 'HUD 显示地下城名');
  const snap = await snapshot();
  check('进入地下城（mode=dungeon，疲劳扣除）', snap?.launch?.mode === 'dungeon' && snap?.launch?.dungeonId === 'ghost-train', JSON.stringify(snap?.launch));
  check(`疲劳 ${156} → ${156 - cost}`, Number.isFinite(cost) && cost > 0, `消耗 ${cost}`);
  await shot('1280-11-game-dungeon');
  await checkNoOverflow('地下城 HUD');
  await press(KEYS.Escape);
  await waitFor(`!!document.querySelector('[data-action="town"]') && !!document.querySelector('[data-action="resume"]')`, '暂停菜单');
  await click('[data-action="town"]');
  await waitFor(`!!document.querySelector('[data-action="open-character"]')`, '回城');
  const town = await snapshot();
  check('暂停菜单回城：疲劳已扣', town?.screen === 'town' && town?.fatigue === 156 - cost, `fatigue=${town?.fatigue}`);
  const fatigueText = await evaluate(`document.querySelector('[data-resource="stamina"]')?.getAttribute('aria-valuetext')`);
  check('城镇疲劳条同步', fatigueText?.startsWith(`${156 - cost}`), fatigueText);
});

await step('城镇 → 返回标题', async () => {
  await press(KEYS.Escape);
  await waitFor(`!!document.querySelector('[data-action="start"]')`, '标题页');
  const snap = await snapshot();
  check('Esc 返回标题', snap?.screen === 'title' && snap?.scene === 'menu', JSON.stringify(snap));
});

// ================================================================ 第二遍：iframe 900×600

await step('900×600 · 标题 → 选角 → 城镇', async () => {
  await setViewport(900, 600);
  await send('Page.navigate', { url: TARGET_URL });
  await waitFor(`!!document.querySelector('[data-action="start"]')`, '标题页', 20000);
  await checkNoOverflow('标题页');
  await click('[data-action="start"]');
  await waitFor(`!!document.querySelector('[data-action="confirm-character"]')`, '选角页');
  await shot('900-01-select');
  await checkNoOverflow('选角页');
  await click('[data-character="asura"]');
  await waitFor(`document.querySelector('[data-character="asura"]').getAttribute('aria-pressed') === 'true'`, '选中阿修罗');
  await click('[data-action="confirm-character"]');
  await waitFor(`!!document.querySelector('[data-action="open-character"]')`, '城镇页');
  check('点击开始 → 选角（阿修罗）→ 城镇', (await snapshot())?.characterId === 'asura');
  await shot('900-02-town');
  await checkNoOverflow('城镇');
});

await step('900×600 · 选图 → 战斗 HUD → 暂停 → 键盘设置', async () => {
  await press(letter('m'));
  await waitFor(`!!document.querySelector('.dungeon-panel')`, '地下城列表');
  await shot('900-03-dungeons');
  await checkNoOverflow('地下城列表');
  await click('[data-dungeon="goblin-kingdom"]');
  await waitFor(`document.querySelector('[data-dungeon="goblin-kingdom"]').classList.contains('is-selected')`, '选中哥布林王国');
  await press(KEYS.Enter);
  await openGame();
  await sleep(500);
  await shot('900-04-game');
  await checkNoOverflow('战斗 HUD');
  const slots = await evaluate(`document.querySelectorAll('.hud .slot').length`);
  check('HUD 14 格技能槽（900 宽两行）', slots === 14, String(slots));
  // 触屏：模拟手机（mobile + touch）→ pointer: coarse → 虚拟键显示，技能行 = 快捷栏 2 + 指令槽共 7 个
  await send('Emulation.setDeviceMetricsOverride', { width: 900, height: 600, deviceScaleFactor: 1, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await sleep(400);
  const touch = await evaluate(`({
    shown: getComputedStyle(document.querySelector('.touch')).display !== 'none',
    skills: document.querySelectorAll('.touch-skill').length,
    empty: document.querySelectorAll('.touch-skill.is-empty').length,
    hudEmpty: [...document.querySelectorAll('.hud .slot')].filter((s) => Number(s.dataset.slot) >= 7 && s.classList.contains('is-empty')).length,
    command: document.querySelector('.touch-skill.is-command')?.textContent,
    commandHud: document.querySelector('.hud .slot[data-slot="13"] .name')?.textContent,
    actions: [...document.querySelectorAll('.touch-skill')].map((b) => b.dataset.touchAction).join(','),
    xs: [...document.querySelectorAll('.touch-skill')].map((b) => Math.round(b.getBoundingClientRect().left)),
  })`);
  // 键面 = HUD 上行（槽 7–13）同一批技能：HUD 空槽数 = 触屏空槽数；指令键面 = HUD 指令槽技能名前 2 字（空槽则回退「指令」）
  const expectCommand = touch.commandHud && touch.commandHud !== '—' ? touch.commandHud.replace(/[\s·・,，。]/g, '').slice(0, 2) : '指令';
  check(
    '触屏虚拟键：技能行 7 键（skill7–12 + command），键面与 HUD 上行一致，空槽变淡',
    touch.shown && touch.skills === 7 && touch.actions === 'skill7,skill8,skill9,skill10,skill11,skill12,command' && touch.empty === touch.hudEmpty && touch.command === expectCommand && new Set(touch.xs).size === 7,
    JSON.stringify({ ...touch, expectCommand }),
  );
  await settle();
  await shot('900-04a-touch');
  await checkNoOverflow('触屏虚拟键（900×600 手机）');
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await send('Emulation.setDeviceMetricsOverride', { width: 900, height: 600, deviceScaleFactor: 1, mobile: false });
  await sleep(300);
  // 面板：背包 / 技能窗口 / 状态窗口 / 武器图鉴 在 900×600 都不溢出
  for (const [key, panel, shotName, label] of [
    ['i', '.inv-panel', '900-04b-inventory', '背包'],
    ['k', '.skillwin-panel', '900-04c-skillwin', '技能窗口'],
    ['m', '.mapwin-panel', '900-04d-mapwin', '状态窗口'],
    ['j', '.codex-panel', '900-04e-codex', '武器图鉴'],
  ]) {
    await press(letter(key));
    await waitFor(`!!document.querySelector('${panel}')`, `${label}（900×600）`);
    await settle();
    await shot(shotName);
    await checkNoOverflow(`${label}（900×600 战斗中）`);
    if (key === 'j') {
      const fits = await panelFits(panel);
      check('武器图鉴：900×600 面板主体无需内部滚动', !!fits?.fits, JSON.stringify(fits));
      await press(KEYS.ArrowDown);
      await waitFor(`document.querySelectorAll('.codex-item.is-selected').length === 1 && document.querySelector('.codex-item.is-selected') !== document.querySelector('.codex-item')`, '900×600 ↓ 选择');
      check('武器图鉴：900×600 键盘选择可用', true);
    }
    await press(letter(key));
    await waitFor(`!document.querySelector('${panel}')`, `${label} 关闭`);
  }
  check('900×600：I / K / M / J 四个面板开关正常', (await snapshot())?.screen === 'game');
  await press(KEYS.Escape);
  await waitFor(`!!document.querySelector('[data-action="resume"]')`, '暂停菜单');
  await checkNoOverflow('暂停菜单');
  await click('[data-action="keybinds"]');
  await waitFor(`!!document.querySelector('[data-action="keybind-back"]')`, '键盘设置页');
  await settle();
  const fits = await panelFits('.keybind-panel');
  check('键盘设置：900×600 无需内部滚动即可看全', !!fits?.fits, JSON.stringify(fits));
  await shot('900-05-keybinds');
  await checkNoOverflow('键盘设置页');
});

await step('900×600 · 结算 → 回城 → 返回标题', async () => {
  await click('[data-action="keybind-back"]');
  await waitFor(`!!document.querySelector('[data-action="finish"]')`, '暂停菜单');
  await click('[data-action="finish"]');
  await waitFor(`!!document.querySelector('[data-action="town"]')`, '结算面板');
  await shot('900-06-result');
  await checkNoOverflow('结算面板');
  await press(KEYS.Enter);
  await waitFor(`!!document.querySelector('[data-action="open-character"]')`, '回城');
  check('Enter 回城', (await snapshot())?.screen === 'town');
  await click('[data-action="back-title"]');
  await waitFor(`!!document.querySelector('[data-action="start"]')`, '标题页');
  check('返回标题', (await snapshot())?.screen === 'title');
});

// ---------------------------------------------------------------- 收尾

await chrome.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n==== 结果：${results.length - failed.length}/${results.length} 通过${failed.length ? `，失败 ${failed.length}` : ''} ====`);
for (const item of failed) console.log(`  ✗ ${item.name} — ${item.detail}`);
process.exit(failed.length ? 1 : 0);
