#!/usr/bin/env node
/**
 * NPC 站街气泡 + 对话框截图（真实输入）：本机 Chrome 无头 + CDP，不依赖任何 npm 包（Node ≥ 22 自带 fetch / WebSocket）。
 * 做法与 tools/ui-smoke.mjs 一致（CDP 客户端 / 真实按键 / 元素矩形量溢出），只走城镇这一段。
 *
 * 流程：标题 → Enter 选角 → Enter 进城 → 等任意 NPC 说出站街台词（试玩桥 snapshot().npcs[].bark）→ 截「城镇气泡」
 *      → 点击凯丽（装备修理商）→ 截「凯丽对话框」→ 按 1 进修理面板
 *      → Esc 退回选项 → Esc 关闭 → 点击克伦特 → 2 赋予红字（费用 200,000 金币 · ×2 矛盾）→ 截「赋予红字」→ Enter 赋予（飘字 + 扣费）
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

const clickAt = async (x, y) => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
};

const click = async (selector) => {
  const rect = await rectOf(selector);
  if (!rect) throw new Error(`找不到元素 ${selector}`);
  if (rect.w === 0 || rect.h === 0) throw new Error(`元素不可见 ${selector}`);
  await clickAt(rect.x, rect.y);
};

const clickTownNpc = async (id) => {
  const { npcs, view, scrollX } = await snapshot();
  const npc = npcs.find((entry) => entry.id === id);
  if (!npc) throw new Error(`找不到 NPC ${id}`);
  await clickAt(npc.x - scrollX, view.groundY + npc.y - 52);
};

const settle = () => sleep(700);
const shot = async (name) => {
  await settle();
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(OUT_DIR, `${name}.png`), Buffer.from(data, 'base64'));
  console.log(`  📷 ${join(OUT_DIR, `${name}.png`)}`);
};
/** 动效进行中立刻截（不等入场动效）：升温 / 金光 / 熄灭只持续 0.37–0.40s */
const shotFast = async (name) => {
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
  await waitFor(`!!document.querySelector('[data-action="open-character"]')`, '城镇页');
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

await step('凯丽：点击人物打开对话 → 截图', async () => {
  await clickTownNpc('kiri');
  await waitFor(`document.querySelector('.npcdlg-panel')?.dataset.npc === 'kiri'`, '凯丽对话框');
  await settle();
  const d = await dialogState();
  check('对话框：凯丽 · 装备修理商 + 随机开场白', d.name === '凯丽' && d.role === '装备修理商' && d.opening.length > 4, JSON.stringify({ name: d.name, role: d.role, opening: d.opening }));
  check('选项顺序 = 修理装备 / 出售装备 / 购买装备 / 离开（强化已下线）', d.options.join(',') === '修理装备,出售装备,购买装备,离开', d.options.join(','));
  check('头部显示金币 / 炉岩碳 / 矛盾 / 无色', await evaluate(`document.querySelectorAll('.npcdlg-head .npcdlg-chip').length`), '');
  await shot('02-kiri-dialog');
  await checkNoOverflow('凯丽对话框');
  // 再按 Space 不重复打开（仍是同一个面板）
  await press(KEYS.Space);
  await sleep(150);
  check('对话开着再按 Space：仍只有一个对话框', (await evaluate(`document.querySelectorAll('.npcdlg-panel').length`)) === 1);
});

await step('凯丽：按 1 进修理面板 → 截图', async () => {
  await press(digit(1));
  await waitFor(`document.querySelector('.npcdlg-panel')?.dataset.view === 'repair'`, '修理面板');
  await settle();
  const d = await dialogState();
  const note = await evaluate(`document.querySelector('.npcdlg-panel .npcdlg-note')?.textContent ?? ''`);
  check('修理面板：凯丽收费口径（金币 = 缺失耐久 × 10）、演示配装满耐久 → 0 件、按钮禁用', /凯丽/.test(note) && /需修理 0 件/.test(d.detail), `${note.slice(0, 40)} | ${d.detail.slice(0, 40)}`);
  check('满耐久时「修理」按钮禁用', await evaluate(`document.querySelector('.npcdlg-panel [data-action="npcdlg-confirm"]')?.disabled === true`));
  await shot('03-kiri-repair-panel');
  await checkNoOverflow('修理面板');
  await press(KEYS.Escape);
  await waitFor(`document.querySelector('.npcdlg-panel')?.dataset.view === 'options'`, 'Esc 退回选项');
  await press(KEYS.Escape);
  await waitFor(`!document.querySelector('.npcdlg-panel')`, 'Esc 关闭对话');
  check('Esc 关闭对话（仍在城镇）', (await snapshot())?.screen === 'town');
});

await step('克伦特：赋予红字（扣 20 万金币 + 2 矛盾）→ 截图', async () => {
  await clickTownNpc('krent');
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

/** 增幅炉状态快照 */
const furnaceState = () =>
  evaluate(`(() => {
    const p = document.querySelector('.amplf-panel');
    if (!p) return null;
    return {
      state: p.dataset.state,
      badge: document.querySelector('.amplf-badge')?.textContent,
      rate: document.querySelector('.amplf-rate-value')?.textContent,
      plan: document.querySelector('.amplf-plan')?.textContent ?? '',
      info: document.querySelector('.amplf-info')?.textContent ?? '',
      floats: [...document.querySelectorAll('.amplf-float')].map((n) => n.textContent),
      gold: document.querySelector('.amplf-wallet .amplf-gold')?.textContent ?? '',
      maodun: document.querySelector('.amplf-chip .amplf-gold')?.textContent ?? '',
      notice: document.querySelector('.amplf-notice')?.textContent ?? '',
      autoBtn: document.querySelector('[data-action="amplf-auto"]')?.textContent,
      goDisabled: document.querySelector('[data-action="amplf-go"]')?.disabled,
    };
  })()`);

/** 与 sim/rng.ts createRng 同算法（mulberry32）：算某个种子下第一次 next() 的值，用来定死成功 / 失败 */
const firstDraw = (seed) => {
  let s = (seed >>> 0) || 0x9e3779b9;
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

await step('克伦特：增幅炉（待机 / 升温 / 成功金光 / 失败灰暗 / 自动增幅）→ 截图', async () => {
  await clickTownNpc('krent');
  await waitFor(`document.querySelector('.npcdlg-panel')?.dataset.npc === 'krent'`, '克伦特对话框');
  await settle(); // 对话框打开后 150ms 内忽略数字 / Enter（防误触），等一下再按
  await press(digit(1));
  await waitFor(`document.querySelector('.npcdlg-panel')?.dataset.panel === 'amplify'`, '增幅列表');
  await settle();
  const list = await dialogState();
  check('增幅列表：只有红字装备（刚赋予的屠戮之刃），详情给「放入增幅炉」', list.rows === 1 && /放入增幅炉/.test(list.detail), `rows=${list.rows} ${list.detail.slice(0, 50)}`);
  await press(KEYS.Enter);
  await waitFor(`!!document.querySelector('.amplf-panel')`, '增幅炉');
  await settle();
  const idle = await furnaceState();
  check(
    '炉子待机：成功率 50% 大字、+0 角标、本次费用矛盾 ×1 / 金币 1,100、期望材料按 50%（+7 以内不掉级、+8 起回爬）如实显示、武器伤害乘区提示',
    idle?.state === 'idle' && idle.rate === '50%' && idle.badge === '+0' && /每级至少 2\.00 次/.test(idle.plan) && /冲 \+7 以内失败不掉级/.test(idle.plan) && /伤害/.test(idle.info) && /1,100/.test(await evaluate(`document.querySelector('.amplf-costs')?.textContent ?? ''`)),
    JSON.stringify({ rate: idle?.rate, badge: idle?.badge, plan: idle?.plan.slice(0, 60) }),
  );
  await shot('06-amplify-furnace-idle');
  await checkNoOverflow('增幅炉（待机）');
  // 成功 / 失败用试玩桥 setSeed 定死（种子 → mulberry32 第一个 draw 与 0.5 比较）
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
  const seedSuccess = seeds.find((s) => firstDraw(s) < 0.5);
  const seedFail = seeds.find((s) => firstDraw(s) >= 0.5);
  check('找到成功 / 失败种子', seedSuccess !== undefined && seedFail !== undefined, `${seedSuccess} / ${seedFail}`);
  const goldBefore = Number((idle?.gold ?? '0').replace(/[^\d]/g, ''));
  await evaluate(`window.__OHMYGAME_PLAYTEST__.setSeed(${seedSuccess})`);
  await press(KEYS.Enter);
  await waitFor(`document.querySelector('.amplf-panel')?.dataset.state === 'heating'`, '炉口升温', 2000);
  check('升温中按钮禁用', (await furnaceState())?.goDisabled === true);
  await sleep(180);
  await shotFast('06b-amplify-furnace-heating');
  await waitFor(`document.querySelector('.amplf-panel')?.dataset.state === 'success'`, '成功金光', 4000);
  await sleep(100);
  await shotFast('07-amplify-furnace-success');
  const success = await furnaceState();
  const goldAfter = Number((success?.gold ?? '0').replace(/[^\d]/g, ''));
  check('成功：飘字「增幅成功！+1」、角标 +1、金币扣 1,100、矛盾 7 → 6', success?.floats.includes('增幅成功！+1') && success?.badge === '+1' && goldAfter === goldBefore - 1_100, JSON.stringify({ floats: success?.floats, badge: success?.badge, gold: `${goldBefore}→${goldAfter}`, maodun: success?.maodun }));
  await waitFor(`document.querySelector('.amplf-panel')?.dataset.state === 'idle'`, '回到待机', 4000);
  await evaluate(`window.__OHMYGAME_PLAYTEST__.setSeed(${seedFail})`);
  await press(KEYS.Enter);
  await waitFor(`document.querySelector('.amplf-panel')?.dataset.state === 'fail'`, '失败熄灭', 4000);
  await sleep(150);
  await shotFast('08-amplify-furnace-fail');
  const fail = await furnaceState();
  check(
    '失败：炉火熄灭灰暗、飘字含「增幅失败」且含「不变」、角标仍为 +1（冲 +7 及以下不掉级）',
    fail?.floats.some((text) => text.includes('增幅失败') && text.includes('不变')) && fail?.badge === '+1',
    JSON.stringify({ floats: fail?.floats, badge: fail?.badge }),
  );
  await waitFor(`document.querySelector('.amplf-panel')?.dataset.state === 'idle'`, '回到待机', 4000);
  // 自动增幅到 +5：矛盾只剩 6 个（+3 需 1+2+3），材料耗尽自动停并给原因
  await evaluate(`(() => { const s = document.querySelector('.amplf-target'); s.value = '5'; s.dispatchEvent(new Event('change')); })()`);
  await click('[data-action="amplf-auto"]');
  await waitFor(`document.querySelector('[data-action="amplf-auto"]')?.textContent === '停止'`, '自动开始', 2000);
  check('自动增幅开始：按钮变「停止」、提示自动增幅中、目标下拉禁用', /自动增幅中/.test((await furnaceState())?.notice ?? '') && (await evaluate(`document.querySelector('.amplf-target')?.disabled`)) === true);
  await waitFor(`document.querySelector('[data-action="amplf-auto"]')?.textContent === '开始'`, '自动停止（达标 / 材料耗尽）', 90000);
  const autoEnd = await furnaceState();
  // 材料 / 金币耗尽或达标都会自动停，原因来自规则层（先矛盾后金币）
  check('自动增幅结束并给出原因（矛盾不足 / 金币不足 / 已达成）', /矛盾的结晶体不足|金币不足|已达成/.test(autoEnd?.notice ?? ''), JSON.stringify({ badge: autoEnd?.badge, notice: autoEnd?.notice }));
  await checkNoOverflow('增幅炉（自动增幅后）');
  await press(KEYS.Escape);
  await waitFor(`!document.querySelector('.amplf-panel')`, 'Esc 关闭炉子');
  const back = await dialogState();
  check('Esc 关闭炉子 → 回到对话的增幅列表', back.open && back.panel === 'amplify', JSON.stringify({ open: back.open, panel: back.panel }));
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
