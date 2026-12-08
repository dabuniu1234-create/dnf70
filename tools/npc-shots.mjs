#!/usr/bin/env node
/**
 * NPC 站街气泡 + 对话框截图（真实输入）：本机 Chrome 无头 + CDP，不依赖任何 npm 包（Node ≥ 22 自带 fetch / WebSocket）。
 * 做法与 tools/ui-smoke.mjs 一致（CDP 客户端 / 真实按键 / 元素矩形量溢出），只走城镇这一段。
 *
 * 流程：标题 → Enter 选角 → Enter 进城 → 等任意 NPC 说出站街台词（试玩桥 snapshot().npcs[].bark）→ 截「城镇气泡」
 *      → dock 点凯丽 → 截「凯丽对话框」→ 按 1 进强化面板 → 截「强化面板」→ Enter 强化一次（飘字 + 金币变化）
 *      → Esc 退回选项 → Esc 关闭 → dock 点克伦特 → 2 赋予红字（费用 200,000 金币 · ×2 矛盾）→ 截「赋予红字」→ Enter 赋予（飘字 + 扣费）
 *      → 走到赛丽亚旁按 Space 开对话 → 再按 Space 不重复打开 → 3 进出售面板 → Enter 出售（飘字 +N 金币）
 *      → Esc 关闭。每一步检查 #ui-root 内没有元素超出视口。
 *
 * 用法：node tools/npc-shots.mjs [url] [截图目录]
 * 前置：pnpm build && pnpm exec vite preview --port 4173 --strictPort --host 127.0.0.1（测完关掉服务）；Chrome 路径可用 CHROME_PATH 覆盖。
 * 退出码：0 全部通过；1 有失败项。
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const TARGET_URL = process.argv[2] ?? 'http://127.0.0.1:4173/';
const OUT_DIR = process.argv[3] ?? 'out/npc';
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DEBUG_PORT = 9400 + Math.floor(Math.random() * 400);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
mkdirSync(OUT_DIR, { recursive: true });

// ---------------------------------------------------------------- CDP 客户端（与 ui-smoke.mjs 相同）

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 0;
    this.pending = new Map();
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id === undefined) return;
      const waiter = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (!waiter) return;
      if (message.error) waiter.reject(new Error(`${waiter.method}: ${message.error.message}`));
      else waiter.resolve(message.result);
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
  const profile = mkdtempSync(join(tmpdir(), 'dnf-npc-shots-'));
  const child = spawn(
    CHROME,
    ['--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--mute-audio', '--window-size=1280,720', 'about:blank'],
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
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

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
  Space: { code: 'Space', key: ' ', vk: 32, text: ' ' },
  ArrowRight: { code: 'ArrowRight', key: 'ArrowRight', vk: 39 },
  ArrowDown: { code: 'ArrowDown', key: 'ArrowDown', vk: 40 },
};
const digit = (n) => ({ code: `Digit${n}`, key: String(n), vk: 48 + n, text: String(n) });
/** 字母键（城镇默认键位是 WASD 移动，方向键未绑定） */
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
const keyUp = (def) => send('Input.dispatchKeyEvent', { type: 'keyUp', code: def.code, key: def.key, windowsVirtualKeyCode: def.vk, nativeVirtualKeyCode: def.vk });
const press = async (def) => {
  await keyDown(def);
  await sleep(30);
  await keyUp(def);
};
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

const click = async (selector) => {
  const rect = await rectOf(selector);
  if (!rect) throw new Error(`找不到元素 ${selector}`);
  if (rect.w === 0 || rect.h === 0) throw new Error(`元素不可见 ${selector}`);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
};

const settle = () => sleep(700);
const shot = async (name) => {
  await settle();
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(OUT_DIR, `${name}.png`), Buffer.from(data, 'base64'));
  console.log(`  📷 ${join(OUT_DIR, `${name}.png`)}`);
};

const overflow = () =>
  evaluate(`(() => {
    const vw = window.innerWidth, vh = window.innerHeight;
    const bad = [];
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
        if (clippedByScroller(node)) continue;
        bad.push((typeof node.className === 'string' ? node.className : node.tagName).slice(0, 48) + ' @' + Math.round(r.left) + ',' + Math.round(r.top) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
      }
    }
    return { vw, vh, badCount: bad.length, bad: bad.slice(0, 8) };
  })()`);

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? `  — ${detail}` : ''}`);
};
const checkNoOverflow = async (label) => {
  const o = await overflow();
  check(`${label}：无元素超出视口（${o.vw}×${o.vh}）`, o.badCount === 0, o.badCount ? o.bad.join(' | ') : '');
};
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
const dialogState = () =>
  evaluate(`(() => {
    const panel = document.querySelector('.npcdlg-panel');
    return {
      open: !!panel,
      npc: panel?.dataset.npc ?? '',
      view: panel?.dataset.view ?? '',
      panel: panel?.dataset.panel ?? '',
      options: [...document.querySelectorAll('.npcdlg-option .npcdlg-label')].map((n) => n.textContent),
      rows: document.querySelectorAll('.npcdlg-row').length,
      groups: [...document.querySelectorAll('.npcdlg-group-title')].map((n) => n.textContent),
      detail: document.querySelector('.npcdlg-detail')?.textContent ?? '',
      floats: [...document.querySelectorAll('.npcdlg-float')].map((n) => n.textContent),
      gold: document.querySelector('.npcdlg-head .npcdlg-gold')?.textContent ?? '',
      name: document.querySelector('.npcdlg-name')?.textContent ?? '',
      role: document.querySelector('.npcdlg-role')?.textContent ?? '',
      opening: document.querySelector('.npcdlg-opening')?.textContent ?? '',
    };
  })()`);

// ================================================================ 流程

await step('标题 → Enter 选角 → Enter 进城', async () => {
  await send('Page.navigate', { url: TARGET_URL });
  await waitFor(`!!document.querySelector('[data-action="start"]')`, '标题页', 20000);
  await press(KEYS.Enter);
  await waitFor(`!!document.querySelector('[data-action="confirm-character"]')`, '选角页');
  await press(KEYS.Enter);
  await waitFor(`!!document.querySelector('[data-action="open-dungeon-list"]')`, '城镇页');
  const snap = await snapshot();
  check('进入城镇（默认剑魂）', snap?.screen === 'town' && snap?.npcs?.length === 8, JSON.stringify({ screen: snap?.screen, npcs: snap?.npcs?.length }));
  check('试玩桥快照带每位 NPC 的 bark 字段', snap?.npcs?.every((n) => 'bark' in n), JSON.stringify(snap?.npcs?.[0]));
});

await step('城镇：等 NPC 说出站街台词 → 截图', async () => {
  const barks = await waitFor(
    `(() => { const s = window.__OHMYGAME_PLAYTEST__.snapshot(); const on = s.npcs.filter((n) => n.bark); return on.length ? on.map((n) => n.id + ':' + n.bark) : null; })()`,
    '任意 NPC 气泡出现',
    13000,
  );
  check('站街气泡出现（6–10 秒内，视口内 NPC）', barks.length >= 1, barks.join(' | '));
  await sleep(250);
  await shot('01-town-barks');
  await checkNoOverflow('城镇气泡');
});

await step('凯丽：dock 打开对话 → 截图', async () => {
  await click('[data-npc="kiri"]');
  await waitFor(`document.querySelector('.npcdlg-panel')?.dataset.npc === 'kiri'`, '凯丽对话框');
  await settle();
  const d = await dialogState();
  check('对话框：凯丽 · 强化商人 + 随机开场白', d.name === '凯丽' && d.role === '强化商人' && d.opening.length > 4, JSON.stringify({ name: d.name, role: d.role, opening: d.opening }));
  check('选项顺序 = 装备强化 / 出售装备 / 购买装备 / 离开', d.options.join(',') === '装备强化,出售装备,购买装备,离开', d.options.join(','));
  check('头部显示金币 / 炉岩碳 / 矛盾 / 无色', await evaluate(`document.querySelectorAll('.npcdlg-head .npcdlg-chip').length`), '');
  await shot('02-kiri-dialog');
  await checkNoOverflow('凯丽对话框');
  // 再按 Space 不重复打开（仍是同一个面板）
  await press(KEYS.Space);
  await sleep(150);
  check('对话开着再按 Space：仍只有一个对话框', (await evaluate(`document.querySelectorAll('.npcdlg-panel').length`)) === 1);
});

await step('凯丽：按 1 进强化面板 → 截图', async () => {
  await press(digit(1));
  await waitFor(`document.querySelector('.npcdlg-panel')?.dataset.panel === 'enhance'`, '强化面板');
  await settle();
  const d = await dialogState();
  check('强化面板：武器 + 防具可强化列表（含身上穿着的）', d.rows >= 6 && d.view === 'list', `rows=${d.rows}`);
  check('详情卡：目标 / 成功率 / 失败规则 / 费用 / 无视预览', /目标 \+\d/.test(d.detail) && /成功率/.test(d.detail) && /失败：/.test(d.detail) && /炉岩碳/.test(d.detail) && /无视防御攻击力/.test(d.detail), d.detail.slice(0, 80));
  await shot('03-enhance-panel');
  await checkNoOverflow('强化面板');
  // ↓ 换一件 → Enter 强化一次：飘字 + 金币 / 炉岩碳变化
  const before = await dialogState();
  await press(KEYS.ArrowDown);
  await sleep(120);
  const moved = await dialogState();
  check('↓ 切换选中行（详情跟着换）', moved.detail !== before.detail, `${before.detail.slice(0, 24)}… → ${moved.detail.slice(0, 24)}…`);
  const goldBefore = Number((before.gold ?? '0').replace(/[^\d]/g, ''));
  await press(KEYS.Enter);
  await waitFor(`document.querySelectorAll('.npcdlg-float').length >= 1`, '强化结果飘字', 3000);
  const after = await dialogState();
  const goldAfter = Number((after.gold ?? '0').replace(/[^\d]/g, ''));
  check('Enter 强化 → 飘字「强化成功 +N / 强化失败 …」', /强化成功 \+\d|强化失败|装备破碎/.test(after.floats.join(' ')), after.floats.join(' | '));
  check('强化后金币已扣（wallet 写回）', goldAfter < goldBefore, `${goldBefore} → ${goldAfter}`);
  await press(KEYS.Escape);
  await waitFor(`document.querySelector('.npcdlg-panel')?.dataset.view === 'options'`, 'Esc 退回选项');
  check('面板里 Esc = 先退回选项列表（对话不关）', (await dialogState()).open);
  await press(KEYS.Escape);
  await waitFor(`!document.querySelector('.npcdlg-panel')`, 'Esc 关闭对话');
  check('选项页 Esc = 关闭对话（仍在城镇，不回标题）', (await snapshot())?.screen === 'town');
});

await step('克伦特：赋予红字（扣 20 万金币 + 2 矛盾）→ 截图', async () => {
  await click('[data-npc="krent"]');
  await waitFor(`document.querySelector('.npcdlg-panel')?.dataset.npc === 'krent'`, '克伦特对话框');
  await settle();
  const d = await dialogState();
  check('克伦特选项：装备增幅 / 赋予红字 / 出售 / 购买 / 离开（无扭曲红字）', d.options.join(',') === '装备增幅,赋予红字,出售装备,购买装备,离开', d.options.join(','));
  await press(digit(2));
  await waitFor(`document.querySelector('.npcdlg-panel')?.dataset.panel === 'assignRed'`, '赋予红字面板');
  await settle();
  const list = await dialogState();
  // 演示配装里可赋予的有 4 件实例：屠戮之刃（粉 55）、万仞圣光剑（紫 55，身上）、65 紫魔法石 ×2（背包 + 身上各一件）
  check('赋予红字面板：55 级以上紫 / 粉（未强化、无红字）可赋予，详情显示费用 200,000 金币 · ×2 矛盾', list.rows === 4 && /费用：金币 200,000 · 矛盾的结晶体 ×2/.test(list.detail), `rows=${list.rows} ${list.detail.slice(0, 60)}`);
  const goldBefore = Number((list.gold ?? '0').replace(/[^\d]/g, ''));
  const maodunBefore = Number((await evaluate(`document.querySelector('.npcdlg-chip[data-material="mat_maodun"] .npcdlg-gold')?.textContent ?? ''`)).replace(/[^\d]/g, ''));
  await press(KEYS.Enter);
  await waitFor(`document.querySelector('.npcdlg-panel')?.dataset.view === 'stat'`, '属性四选一');
  await settle();
  await shot('05-krent-assign-red');
  await checkNoOverflow('赋予红字（属性四选一）');
  await press(KEYS.ArrowDown);
  await sleep(120);
  await press(KEYS.Enter);
  await waitFor(`document.querySelectorAll('.npcdlg-float').length >= 1`, '赋予红字飘字', 3000);
  const after = await dialogState();
  const goldAfter = Number((after.gold ?? '0').replace(/[^\d]/g, ''));
  const maodunAfter = Number((await evaluate(`document.querySelector('.npcdlg-chip[data-material="mat_maodun"] .npcdlg-gold')?.textContent ?? ''`)).replace(/[^\d]/g, ''));
  check('Enter 赋予 → 飘字「已赋予 异次元智力」', after.floats.includes('已赋予 异次元智力'), after.floats.join(' | '));
  check('扣费：金币 -200,000、矛盾 -2；列表少一件（已赋予的不再列）', goldAfter === goldBefore - 200_000 && maodunAfter === maodunBefore - 2 && after.rows === list.rows - 1 && after.panel === 'assignRed', `金币 ${goldBefore}→${goldAfter} 矛盾 ${maodunBefore}→${maodunAfter} rows ${list.rows}→${after.rows}`);
  await press(KEYS.Escape);
  await waitFor(`document.querySelector('.npcdlg-panel')?.dataset.view === 'options'`, '退回选项');
  await press(KEYS.Escape);
  await waitFor(`!document.querySelector('.npcdlg-panel')`, '关闭对话');
});

await step('赛丽亚：走到身边按 Space → 对话 → 3 出售 → Enter 出售', async () => {
  await holdUntil(letter('d'), `window.__OHMYGAME_PLAYTEST__.snapshot().nearbyTarget?.id === 'selia'`, '走近赛丽亚（D 右移）', 4000);
  const snap = await snapshot();
  check('走近赛丽亚（nearbyTarget = selia，气泡让位给 [Space] 提示）', snap?.nearbyTarget?.id === 'selia' && snap.npcs.find((n) => n.id === 'selia')?.bark === null, JSON.stringify(snap?.nearbyTarget));
  await press(KEYS.Space);
  await waitFor(`document.querySelector('.npcdlg-panel')?.dataset.npc === 'selia'`, '赛丽亚对话框');
  const d = await dialogState();
  check('Space 打开赛丽亚对话（选项：修理装备 / 购买消耗品 / 出售 / 购买 / 离开）', d.options.join(',') === '修理装备,购买消耗品,出售装备,购买装备,离开', d.options.join(','));
  await press(KEYS.Space);
  await sleep(150);
  check('再按 Space 不重复打开', (await evaluate(`document.querySelectorAll('.npcdlg-panel').length`)) === 1);
  await press(digit(3));
  await waitFor(`document.querySelector('.npcdlg-panel')?.dataset.panel === 'sell'`, '出售面板');
  await settle();
  const sell = await dialogState();
  check('出售面板：背包装备按品级色列出，详情显示售价', sell.rows === 6 && /售价 [\d,]+ 金币/.test(sell.detail), `rows=${sell.rows} ${sell.detail.slice(0, 30)}`);
  const goldBefore = Number((sell.gold ?? '0').replace(/[^\d]/g, ''));
  await shot('04-selia-sell-panel');
  await checkNoOverflow('出售面板');
  await press(KEYS.Enter);
  await waitFor(`document.querySelectorAll('.npcdlg-float').length >= 1`, '出售飘字', 3000);
  const after = await dialogState();
  const goldAfter = Number((after.gold ?? '0').replace(/[^\d]/g, ''));
  check('Enter 出售 → 飘字「+N 金币」、列表少一件、金币增加', /\+[\d,]+ 金币/.test(after.floats.join(' ')) && after.rows === sell.rows - 1 && goldAfter > goldBefore, `${after.floats.join(' | ')} rows ${sell.rows}→${after.rows} 金币 ${goldBefore}→${goldAfter}`);
  await press(KEYS.Escape);
  await waitFor(`document.querySelector('.npcdlg-panel')?.dataset.view === 'options'`, '退回选项');
  await press(KEYS.Escape);
  await waitFor(`!document.querySelector('.npcdlg-panel')`, '关闭对话');
  check('Esc 关闭对话', (await snapshot())?.screen === 'town');
});

// ---------------------------------------------------------------- 收尾

await chrome.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n==== 结果：${results.length - failed.length}/${results.length} 通过${failed.length ? `，失败 ${failed.length}` : ''} ====`);
for (const item of failed) console.log(`  ✗ ${item.name} — ${item.detail}`);
process.exit(failed.length ? 1 : 0);
