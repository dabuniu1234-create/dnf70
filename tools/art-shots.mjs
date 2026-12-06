#!/usr/bin/env node
/**
 * 美术截图（Chrome 无头 + CDP，不依赖 npm 包；Node ≥ 22 自带 fetch / WebSocket）。
 *
 * 自带一个只托管 dist/ 的零依赖静态服务器（截图结束即关闭，不留后台进程），
 * 走一遍：标题 → 选角 → 城镇 → 训练场（走到木桩前普攻 / 放技能）→ 幽灵列车（施放技能），
 * 每一步截一张图到输出目录，供 docs/reports/art-upgrade.md 做新旧对比。
 *
 * 用法：node tools/art-shots.mjs [输出目录] [宽度] [高度] [dist 目录]
 *   例：node tools/art-shots.mjs out/art/before 1280 720
 * Chrome 路径可用 CHROME_PATH 覆盖。退出码：0 成功；1 失败。
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';

const OUT_DIR = process.argv[2] ?? 'out/art/after';
const VIEW_W = Number(process.argv[3]) || 1280;
const VIEW_H = Number(process.argv[4]) || 720;
const DIST_DIR = normalize(process.argv[5] ?? 'dist');
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DEBUG_PORT = 9800 + Math.floor(Math.random() * 150);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
mkdirSync(OUT_DIR, { recursive: true });

// ---------------------------------------------------------------- 静态服务器（只托管 dist/）

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff' };
const server = createServer((req, res) => {
  let path = decodeURIComponent((req.url ?? '/').split('?')[0]);
  if (path === '/') path = '/index.html';
  const file = join(DIST_DIR, normalize(path).replace(/^([/\\])+/, ''));
  try {
    if (!file.startsWith(DIST_DIR) || !statSync(file).isFile()) throw new Error('bad path');
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  } catch {
    res.writeHead(404);
    res.end('not found');
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const TARGET_URL = `http://127.0.0.1:${server.address().port}/`;

// ---------------------------------------------------------------- CDP 客户端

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

let chromeProcess = null;
let browserCdp = null;
let profile = null;

const launchChrome = async () => {
  profile = mkdtempSync(join(tmpdir(), 'dnf-art-shots-'));
  chromeProcess = spawn(
    CHROME,
    ['--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', `--window-size=${VIEW_W},${VIEW_H}`, '--use-gl=swiftshader', '--enable-unsafe-swiftshader', 'about:blank'],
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
  if (!version) throw new Error('Chrome 无头启动失败（15s 内没有调试端口）');
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('CDP WebSocket 连接失败')), { once: true });
  });
  browserCdp = new Cdp(ws);
  browserCdp.ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') {
      const detail = message.params.exceptionDetails;
      console.log(`  ⚠ 页面异常：${detail.exception?.description ?? detail.text}`);
    } else if (message.method === 'Runtime.consoleAPICalled' && (message.params.type === 'error' || message.params.type === 'warning')) {
      const text = message.params.args.map((arg) => arg.value ?? arg.description ?? '').join(' ');
      console.log(`  ⚠ console.${message.params.type}：${text.slice(0, 400)}`);
    }
  });
  const { targetInfos } = await browserCdp.send('Target.getTargets');
  const page = targetInfos.find((target) => target.type === 'page');
  if (!page) throw new Error('找不到页面 target');
  const { sessionId } = await browserCdp.send('Target.attachToTarget', { targetId: page.targetId, flatten: true });
  const send = (method, params = {}) => browserCdp.send(method, params, sessionId);
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: VIEW_W, height: VIEW_H, deviceScaleFactor: 1, mobile: false });
  return send;
};

const shutdown = async () => {
  try {
    await Promise.race([browserCdp?.send('Browser.close'), sleep(1500)]);
  } catch {
    // Chrome 可能已经退出
  }
  chromeProcess?.kill();
  await sleep(200);
  server.close();
  if (profile) {
    try {
      rmSync(profile, { recursive: true, force: true });
    } catch {
      // 临时目录清理失败不影响结果
    }
  }
};

// ---------------------------------------------------------------- 页面助手

let send = null;
const evaluate = async (expression) => {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(`页面脚本异常：${result.exceptionDetails.exception?.description ?? result.exceptionDetails.text}`);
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
  send('Input.dispatchKeyEvent', { type: def.text ? 'keyDown' : 'rawKeyDown', code: def.code, key: def.key, text: def.text, unmodifiedText: def.text, windowsVirtualKeyCode: def.vk, nativeVirtualKeyCode: def.vk });
const keyUp = (def) => send('Input.dispatchKeyEvent', { type: 'keyUp', code: def.code, key: def.key, windowsVirtualKeyCode: def.vk, nativeVirtualKeyCode: def.vk });
const press = async (def) => {
  await keyDown(def);
  await sleep(30);
  await keyUp(def);
};
const clickAt = async (x, y) => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
};
const click = async (selector) => {
  const rect = await evaluate(`(() => { const n = document.querySelector(${JSON.stringify(selector)}); if (!n) return null; n.scrollIntoView({ block: 'center' }); const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; })()`);
  if (!rect || rect.w === 0 || rect.h === 0) throw new Error(`找不到可点击元素 ${selector}`);
  await clickAt(rect.x, rect.y);
};
const shot = async (name) => {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  const file = join(OUT_DIR, `${name}.png`);
  writeFileSync(file, Buffer.from(data, 'base64'));
  console.log(`  📷 ${file}`);
};
/** 走到目标点旁并对齐纵深（自适应点按，不依赖具体移速） */
const approach = async (tx, ty, nearX = 56, nearY = 10) => {
  for (let i = 0; i < 40; i++) {
    const snap = await snapshot();
    const dx = tx - snap.player.x;
    const dy = ty - snap.player.y;
    if (Math.abs(dx) <= nearX && Math.abs(dy) <= nearY) return snap;
    const horizontal = Math.abs(dx) > nearX - 6 ? (dx > 0 ? KEYS.ArrowRight : KEYS.ArrowLeft) : null;
    const vertical = Math.abs(dy) > nearY - 2 ? (dy > 0 ? KEYS.ArrowDown : KEYS.ArrowUp) : null;
    const ms = Math.min(400, Math.max(60, Math.max(Math.abs(dx) - nearX + 6, Math.abs(dy) - nearY + 2) * 2));
    if (horizontal) await keyDown(horizontal);
    if (vertical) await keyDown(vertical);
    await sleep(ms);
    if (horizontal) await keyUp(horizontal);
    if (vertical) await keyUp(vertical);
    await sleep(80);
  }
  return snapshot();
};
const openGame = () => waitFor(`window.__OHMYGAME_PLAYTEST__?.snapshot()?.scene === 'game' && !!document.querySelector('.flow-root[data-screen="game"]')`, '战斗场景', 20000);
const enterDungeonFromTown = async (id) => {
  await press(letter('m'));
  await waitFor(`!!document.querySelector('.dungeon-panel')`, '地下城列表');
  await click(`[data-dungeon="${id}"]`);
  await waitFor(`document.querySelector('[data-dungeon="${id}"]').classList.contains('is-selected')`, `选中 ${id}`);
  await click('[data-action="enter-dungeon"]');
  await openGame();
};
const backToTown = async () => {
  await press(KEYS.Escape);
  await waitFor(`!!document.querySelector('[data-action="town"]') && !!document.querySelector('[data-action="resume"]')`, '暂停菜单');
  await click('[data-action="town"]');
  await waitFor(`!!document.querySelector('[data-action="open-dungeon-list"]')`, '回城');
};

const results = [];
const step = async (label, fn) => {
  console.log(`\n[ ${label} ]`);
  try {
    await fn();
  } catch (error) {
    results.push({ label, error: error.message });
    console.log(`  ✗ ${error.message}`);
    try {
      await shot(`FAIL-${label.replace(/[^\w\u4e00-\u9fa5]+/g, '_')}`);
    } catch {
      // 截图失败不影响结论
    }
  }
};

try {
  send = await launchChrome();
  const character = process.env.ART_CHARACTER ?? 'swordmaster';
  const skillKey = letter(process.env.ART_SKILL_KEY ?? 'a');

  await step(`${VIEW_W}×${VIEW_H} · 标题`, async () => {
    await send('Page.navigate', { url: TARGET_URL });
    await waitFor(`!!document.querySelector('[data-action="start"]')`, '标题页', 20000);
    await sleep(900);
    await shot(`${VIEW_W}-01-title`);
  });

  await step('选角 → 城镇', async () => {
    await press(KEYS.Enter);
    await waitFor(`!!document.querySelector('[data-action="confirm-character"]')`, '选角页');
    await sleep(900);
    await shot(`${VIEW_W}-02-select`);
    await click(`[data-character="${character}"]`);
    await waitFor(`document.querySelector('[data-character="${character}"]').getAttribute('aria-pressed') === 'true'`, `选中 ${character}`);
    await click('[data-action="confirm-character"]');
    await waitFor(`!!document.querySelector('[data-action="open-dungeon-list"]')`, '城镇页');
    await sleep(900);
    await shot(`${VIEW_W}-03-town`);
  });

  await step('训练场：站立 / 走动 / 普攻 / 技能', async () => {
    await enterDungeonFromTown('training');
    await sleep(600);
    await shot(`${VIEW_W}-04-training-idle`);
    // 向右走一段（截到移动帧与视差）
    await keyDown(KEYS.ArrowRight);
    await sleep(260);
    await shot(`${VIEW_W}-05-training-move`);
    await keyUp(KEYS.ArrowRight);
    await approach(520, 40);
    await sleep(120);
    await shot(`${VIEW_W}-06-training-near-dummy`);
    await press(letter('x'));
    await sleep(70);
    await shot(`${VIEW_W}-07-training-attack`);
    await sleep(500);
    await press(skillKey);
    await sleep(Number(process.env.ART_SKILL_DELAY ?? 160));
    await shot(`${VIEW_W}-08-training-skill`);
    await sleep(700);
    await press(KEYS.ArrowUp);
    await sleep(40);
    await press(letter('c'));
    await sleep(220);
    await shot(`${VIEW_W}-09-training-jump`);
    await sleep(600);
  });

  await step('幽灵列车：进场 / 施放技能', async () => {
    await backToTown();
    await enterDungeonFromTown('ghost-train');
    await sleep(600);
    await shot(`${VIEW_W}-10-ghost-train`);
    await keyDown(KEYS.ArrowRight);
    await sleep(300);
    await keyUp(KEYS.ArrowRight);
    await press(skillKey);
    await sleep(Number(process.env.ART_SKILL_DELAY ?? 160));
    await shot(`${VIEW_W}-11-ghost-train-skill`);
    await sleep(800);
    await backToTown();
  });
} finally {
  await shutdown();
}

const failed = results.filter((r) => r.error);
console.log(`\n==== 截图完成：输出 ${OUT_DIR}${failed.length ? `，失败 ${failed.length} 步` : ''} ====`);
for (const item of failed) console.log(`  ✗ ${item.label} — ${item.error}`);
process.exit(failed.length ? 1 : 0);
