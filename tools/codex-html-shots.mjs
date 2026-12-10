#!/usr/bin/env node
/**
 * 武器图鉴 HTML 截图（Chrome 无头 + CDP，零依赖；做法同 tools/art-shots.mjs）。
 *
 * 直接打开 out/codex/weapons-55-70.html（file://，不需要起服务器），用真实按键 1–5 切页签，
 * 每个页签截一张；再点开第一张外观图截灯箱；最后切到手机视口截一张单列布局。
 * 输出到 out/codex/html-shots/，供 lead / 用户看效果。
 *
 * 用法：node tools/codex-html-shots.mjs [HTML 文件] [输出目录] [宽度] [高度]
 * Chrome 路径可用 CHROME_PATH 覆盖。退出码：0 成功；1 有步骤失败 / 页面报错。
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const HTML_FILE = process.argv[2] ?? 'out/codex/weapons-55-70.html';
const OUT_DIR = process.argv[3] ?? 'out/codex/html-shots';
const VIEW_W = Number(process.argv[4]) || 1440;
const VIEW_H = Number(process.argv[5]) || 900;
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const DEBUG_PORT = 9800 + Math.floor(Math.random() * 150);
const TABS = ['太刀', '光剑', '巨剑', '短剑', '钝器'];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

if (!existsSync(HTML_FILE)) {
  console.error(`找不到 ${HTML_FILE}，先跑 node tools/build-weapon-codex-html.js`);
  process.exit(1);
}
if (!existsSync(CHROME)) {
  console.error(`找不到 Chrome：${CHROME}（可用 CHROME_PATH 指定）`);
  process.exit(1);
}
mkdirSync(OUT_DIR, { recursive: true });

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
let browser = null;
let profile = null;
const pageErrors = [];

const launch = async () => {
  profile = mkdtempSync(join(tmpdir(), 'dnf-codex-shots-'));
  chromeProcess = spawn(
    CHROME,
    ['--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', `--window-size=${VIEW_W},${VIEW_H}`, '--allow-file-access-from-files', 'about:blank'],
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
  browser = new Cdp(ws);
  browser.ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') pageErrors.push(`页面异常：${message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text}`);
    else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') pageErrors.push(`console.error：${message.params.args.map((arg) => arg.value ?? arg.description ?? '').join(' ').slice(0, 300)}`);
  });
  const { targetInfos } = await browser.send('Target.getTargets');
  const page = targetInfos.find((target) => target.type === 'page');
  if (!page) throw new Error('找不到页面 target');
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId: page.targetId, flatten: true });
  const send = (method, params = {}) => browser.send(method, params, sessionId);
  await send('Page.enable');
  await send('Runtime.enable');
  return send;
};

const shutdown = async () => {
  try {
    await Promise.race([browser?.send('Browser.close'), sleep(1500)]);
  } catch {
    // Chrome 可能已经退出
  }
  chromeProcess?.kill();
  await sleep(200);
  if (profile) rmSync(profile, { recursive: true, force: true });
};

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
    await sleep(60);
  }
  throw new Error(`等待超时：${label}（最后值 ${JSON.stringify(last)}）`);
};
const press = async ({ code, key, vk, text }) => {
  await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', code, key, text, unmodifiedText: text, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await sleep(40);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
};
const digit = (n) => ({ code: `Digit${n}`, key: String(n), vk: 48 + n, text: String(n) });
const ESCAPE = { code: 'Escape', key: 'Escape', vk: 27 };
const clickSelector = async (selector) => {
  const rect = await evaluate(`(() => { const n = document.querySelector(${JSON.stringify(selector)}); if (!n) return null; n.scrollIntoView({ block: 'center' }); const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; })()`);
  if (!rect || rect.w === 0 || rect.h === 0) throw new Error(`找不到可点击元素 ${selector}`);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
};
const shot = async (name, fullPage = false) => {
  const params = { format: 'png' };
  if (fullPage) {
    const metrics = await send('Page.getLayoutMetrics');
    const size = metrics.cssContentSize ?? metrics.contentSize;
    params.captureBeyondViewport = true;
    params.clip = { x: 0, y: 0, width: Math.ceil(size.width), height: Math.ceil(size.height), scale: 1 };
  }
  const { data } = await send('Page.captureScreenshot', params);
  const file = join(OUT_DIR, `${name}.png`);
  writeFileSync(file, Buffer.from(data, 'base64'));
  console.log(`  📷 ${file}`);
};
/** 当前页签可见的卡片数（其它页签 hidden） */
const visibleCards = '[...document.querySelectorAll(".panel")].filter((p) => !p.hidden).map((p) => p.querySelectorAll(".card").length)[0]';
const currentTab = 'document.querySelector(".nav__item.is-on .label")?.textContent';

const results = [];
const step = async (label, fn) => {
  console.log(`\n[ ${label} ]`);
  try {
    await fn();
  } catch (error) {
    results.push({ label, error: error.message });
    console.log(`  ✗ ${error.message}`);
  }
};

try {
  send = await launch();
  await send('Emulation.setDeviceMetricsOverride', { width: VIEW_W, height: VIEW_H, deviceScaleFactor: 1, mobile: false });
  const url = pathToFileURL(HTML_FILE).href;

  await step('打开图鉴', async () => {
    await send('Page.navigate', { url });
    await waitFor(`document.readyState === 'complete' && ${visibleCards} === 17`, '首屏渲染');
    await sleep(1800);
    console.log(`  页签：${await evaluate(currentTab)} · 可见卡片 ${await evaluate(visibleCards)} · 图片 ${await evaluate('[...document.images].filter((img) => img.complete && img.naturalWidth > 0).length')} 张已解码`);
    await shot('01-taidao');
    await shot('01b-taidao-full', true);
  });

  for (const [index] of TABS.slice(1).entries()) {
    await step(`数字键 ${index + 2} → ${TABS[index + 1]}`, async () => {
      await press(digit(index + 2));
      await waitFor(`${currentTab} === ${JSON.stringify(TABS[index + 1])}`, `切到 ${TABS[index + 1]}`);
      await sleep(1500);
      console.log(`  页签：${await evaluate(currentTab)} · 可见卡片 ${await evaluate(visibleCards)}`);
      await shot(`0${index + 2}-${['guangjian', 'jujian', 'duanjian', 'dunqi'][index]}`);
    });
  }

  await step('外观大图（灯箱）', async () => {
    await press(digit(1));
    await waitFor(`${currentTab} === '太刀'`, '切回太刀');
    await sleep(1200);
    await clickSelector('.panel:not([hidden]) .art:nth-of-type(1)');
    await waitFor(`!document.getElementById('lb').hidden`, '灯箱打开');
    await sleep(900);
    console.log(`  灯箱：${await evaluate('document.getElementById("lbName").textContent')} · ${await evaluate('document.getElementById("lbCount").textContent')}`);
    await shot('06-lightbox');
    await press({ code: 'ArrowRight', key: 'ArrowRight', vk: 39 });
    await sleep(500);
    console.log(`  → 下一把：${await evaluate('document.getElementById("lbName").textContent')}`);
    await press(ESCAPE);
    await waitFor(`document.getElementById('lb').hidden`, 'Esc 关闭灯箱');
    console.log('  Esc 已关闭灯箱');
  });

  await step('手机视口 390×844（单列）', async () => {
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await send('Page.reload');
    await waitFor(`document.readyState === 'complete' && ${visibleCards} === 17`, '手机首屏');
    await sleep(1800);
    const overflow = await evaluate('document.documentElement.scrollWidth - window.innerWidth');
    console.log(`  横向溢出：${overflow}px`);
    if (overflow > 1) throw new Error(`手机视口横向溢出 ${overflow}px`);
    await shot('07-mobile');
  });
} finally {
  await shutdown();
}

console.log(`\n==== 截图完成：${readdirSync(OUT_DIR).length} 个文件在 ${OUT_DIR}${results.length ? `，失败 ${results.length} 步` : ''}${pageErrors.length ? `，页面报错 ${pageErrors.length} 条` : ''} ====`);
for (const item of results) console.log(`  ✗ ${item.label} — ${item.error}`);
for (const message of pageErrors) console.log(`  ⚠ ${message}`);
process.exit(results.length || pageErrors.length ? 1 : 0);
