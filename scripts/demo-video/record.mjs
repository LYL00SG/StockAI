// Records the StockAI sales-pitch demo video by driving a headless Chrome over the DevTools protocol.
//   node scripts/demo-video/record.mjs <frames-dir> <output.mp4>
//
// Needs: the app running on http://127.0.0.1:3000 against the DEMO database (see scripts/seed-demo.ts),
// Google Chrome, and ffmpeg on PATH. Chrome runs with a throwaway profile, so nothing from your own browser is used.
// Captions, title cards, the cursor and highlights are an overlay injected into the page, so they are recorded with it.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const APP = 'http://127.0.0.1:3000';
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9333;
const [framesArg, outArg] = process.argv.slice(2);
if (!framesArg || !outArg) {
  console.error('usage: node scripts/demo-video/record.mjs <frames-dir> <output.mp4>');
  process.exit(1);
}
const FRAMES = resolve(framesArg);
const OUT = resolve(outArg);
const W = 1440;
const H = 810;
const DSF = 1920 / W; // frames come out at 1920x1080

// ---------------------------------------------------------------------------------------------
// Overlay injected into every document: captions, title/problem/outro cards, cursor, ripple, highlight, badge.
// ---------------------------------------------------------------------------------------------
const OVERLAY = String.raw`(() => {
  if (window.__demo) return;
  const FONT = 'Geist, "Segoe UI", system-ui, sans-serif';
  const css = ''
  + '.__cap{position:fixed;left:50%;bottom:46px;transform:translate(-50%,18px);max-width:1120px;padding:16px 32px;border-radius:16px;background:rgba(10,10,10,.92);color:#fff;font:600 30px/1.3 ' + FONT + ';letter-spacing:-.01em;text-align:center;opacity:0;transition:opacity .45s ease,transform .45s ease;z-index:2147483600;pointer-events:none;box-shadow:0 14px 44px rgba(0,0,0,.35)}'
  + '.__cap.on{opacity:1;transform:translate(-50%,0)}'
  + '.__cap.top{bottom:auto;top:40px;transform:translate(-50%,-18px)}'
  + '.__cap.top.on{transform:translate(-50%,0)}'
  + '.__badge{position:fixed;right:18px;bottom:14px;padding:6px 12px;border-radius:999px;background:rgba(10,10,10,.72);color:#e4e4e7;font:500 14px/1 ' + FONT + ';z-index:2147483601;pointer-events:none;opacity:0;transition:opacity .4s}'
  + '.__badge.on{opacity:1}'
  + '.__card{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;opacity:0;transition:opacity .7s ease;z-index:2147483500;pointer-events:none;text-align:center;font-family:' + FONT + '}'
  + '.__card.on{opacity:1}'
  + '.__card h1{margin:0;font-weight:650;letter-spacing:-.03em;font-size:64px;line-height:1.1}'
  + '.__card p{margin:0}'
  + '.__line{opacity:0;transform:translateY(14px);transition:opacity .6s ease,transform .6s ease}'
  + '.__line.on{opacity:1;transform:none}'
  + '.__cur{position:fixed;left:0;top:0;width:28px;height:28px;z-index:2147483647;pointer-events:none;opacity:0;transition:opacity .3s;filter:drop-shadow(0 2px 3px rgba(0,0,0,.4))}'
  + '.__cur.on{opacity:1}'
  + '.__rip{position:fixed;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;border:3px solid #2563eb;z-index:2147483646;pointer-events:none;animation:__rip .6s ease-out forwards}'
  + '@keyframes __rip{from{transform:scale(.4);opacity:.9}to{transform:scale(3.2);opacity:0}}'
  + '.__hl{outline:4px solid #2563eb !important;outline-offset:6px !important;border-radius:14px !important;transition:outline-color .3s}';
  const mount = () => {
    const root = document.documentElement;
    const st = document.createElement('style'); st.textContent = css; root.appendChild(st);
    const mk = (cls, html) => { const d = document.createElement('div'); d.className = cls; if (html) d.innerHTML = html; root.appendChild(d); return d; };
    const cap = mk('__cap');
    const badge = mk('__badge'); badge.textContent = 'Demo data \u00b7 trades are simulated';
    const cur = mk('__cur', '<svg viewBox="0 0 28 28" width="28" height="28"><path d="M5 3 L5 21 L10 16.5 L13.5 24 L16.5 22.6 L13.2 15.3 L20 15 Z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>');
    const cards = {
      title: mk('__card', '<img src="/logo/stockai-logo-light.svg" style="height:76px;transform:translateX(51px)" alt=""><h1 class="__line">A calm short list for casual traders</h1><p class="__line" style="font-size:30px;color:#52525b">One label. One plain reason. Every stock.</p>'),
      problem: mk('__card', '<h1 class="__line" style="font-size:72px">Too many stocks.</h1><h1 class="__line" style="font-size:72px">Too many numbers.</h1><h1 class="__line" style="font-size:72px;color:#fca5a5">Still no decision.</h1>'),
      outro: mk('__card', '<img src="/logo/stockai-logo-light.svg" style="height:84px;transform:translateX(56px)" alt=""><h1 class="__line">Decide with a calm short list.</h1><p class="__line" style="font-size:28px;color:#52525b">StockAI. One label and one plain reason for every stock.</p><p class="__line" style="font-size:19px;color:#71717a;margin-top:26px">Educational tool, not financial advice. Demo data and trades are simulated.</p>'),
    };
    cards.title.style.cssText += ';background:#fafafa;color:#0a0a0a';
    cards.problem.style.cssText += ';background:#0a0a0a;color:#fafafa';
    cards.outro.style.cssText += ';background:#fafafa;color:#0a0a0a';
    let hlEl = null;
    window.__demo = {
      caption(t, pos) { if (!t) { cap.classList.remove('on'); return; } cap.classList.remove('on'); void cap.offsetWidth; cap.textContent = t; cap.classList.toggle('top', pos === 'top'); cap.classList.add('on'); },
      badge(on) { badge.classList.toggle('on', !!on); },
      card(name, on) {
        const c = cards[name]; if (!c) return;
        c.classList.toggle('on', !!on);
        const lines = [...c.querySelectorAll('.__line')];
        if (on) lines.forEach((l, i) => setTimeout(() => l.classList.add('on'), 250 + i * 900));
        else setTimeout(() => lines.forEach((l) => l.classList.remove('on')), 800);
      },
      cursor(x, y, show) { cur.style.left = x - 5 + 'px'; cur.style.top = y - 3 + 'px'; if (show !== undefined) cur.classList.toggle('on', !!show); },
      ripple(x, y) { const r = document.createElement('div'); r.className = '__rip'; r.style.left = x + 'px'; r.style.top = y + 'px'; root.appendChild(r); setTimeout(() => r.remove(), 700); },
      hl(el) { if (hlEl) hlEl.classList.remove('__hl'); hlEl = el || null; if (hlEl) hlEl.classList.add('__hl'); },
    };
    // The title card is up from the very first frame, so nothing flashes before it.
    cards.title.classList.add('on');
    setTimeout(() => [...cards.title.querySelectorAll('.__line')].forEach((l, i) => setTimeout(() => l.classList.add('on'), i * 800)), 300);
  };
  if (document.documentElement) mount(); else document.addEventListener('DOMContentLoaded', mount);
})();`;

// ---------------------------------------------------------------------------------------------
// Minimal DevTools-protocol client (Node 22+ has a global WebSocket).
// ---------------------------------------------------------------------------------------------
async function connect() {
  let list = null;
  for (let i = 0; i < 60; i++) {
    try {
      list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      if (list.some((t) => t.type === 'page')) break;
    } catch {
      /* Chrome is still starting */
    }
    await sleep(250);
  }
  const page = list?.find((t) => t.type === 'page');
  if (!page) throw new Error('Chrome did not start');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  let id = 0;
  const pending = new Map();
  const handlers = new Map();
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? rej(new Error(`${msg.error.message}`)) : res(msg.result);
    } else if (msg.method) handlers.get(msg.method)?.(msg.params);
  };
  return {
    send: (method, params = {}) =>
      new Promise((res, rej) => {
        const i = ++id;
        pending.set(i, { res, rej });
        ws.send(JSON.stringify({ id: i, method, params }));
      }),
    on: (method, fn) => handlers.set(method, fn),
    close: () => ws.close(),
  };
}

const t0 = Date.now();
// When each caption/card appeared (epoch seconds). Written to cues.json so a voiceover can be timed to them.
const cues = [];
const mark = (name) => cues.push({ name, epoch: Date.now() / 1000 });
const log = (m) => console.error(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s] ${m}`);

async function main() {
  if (existsSync(FRAMES)) rmSync(FRAMES, { recursive: true, force: true });
  mkdirSync(FRAMES, { recursive: true });
  // A fresh profile every run: a theme choice saved by a previous take must not leak into this one.
  const profile = resolve(FRAMES, '..', 'profile');
  if (existsSync(profile)) rmSync(profile, { recursive: true, force: true });
  mkdirSync(profile, { recursive: true });

  const chrome = spawn(
    CHROME,
    ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', '--disable-extensions', `--window-size=${W},${H + 100}`, 'about:blank'],
    { stdio: 'ignore' },
  );
  const killChrome = () => spawnSync('taskkill', ['/F', '/T', '/PID', String(chrome.pid)], { stdio: 'ignore' });

  try {
    const cdp = await connect();
    const { send } = cdp;
    const ev = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(`eval failed: ${r.exceptionDetails.text} ${r.exceptionDetails.exception?.description ?? ''}\n${expression.slice(0, 200)}`);
      return r.result.value;
    };
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DSF, mobile: false });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    await send('Page.addScriptToEvaluateOnNewDocument', { source: OVERLAY });

    // Screencast frames arrive only when the picture changes; keep their timestamps to rebuild real timing.
    const frames = [];
    cdp.on('Page.screencastFrame', async (p) => {
      const name = `f${String(frames.length + 1).padStart(6, '0')}.jpg`;
      writeFileSync(join(FRAMES, name), Buffer.from(p.data, 'base64'));
      frames.push({ name, ts: p.metadata.timestamp });
      send('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => {});
    });

    // ---- helpers
    const waitFor = async (expr, label, ms = 20000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        if (await ev(`!!(${expr})`)) return;
        await sleep(150);
      }
      throw new Error(`timed out waiting for ${label}`);
    };
    const rectOf = (expr) => ev(`(() => { const e = ${expr}; if (!e) return null; e.scrollIntoView({block:'nearest'}); const r = e.getBoundingClientRect(); return {x:r.x+r.width/2, y:r.y+r.height/2, w:r.width, h:r.height}; })()`);
    let cx = W / 2;
    let cy = H - 140;
    const moveTo = async (x, y, ms = 750) => {
      const steps = Math.max(8, Math.round(ms / 24));
      const sx = cx;
      const sy = cy;
      for (let i = 1; i <= steps; i++) {
        const k = 1 - Math.pow(1 - i / steps, 3); // ease-out
        const nx = sx + (x - sx) * k;
        const ny = sy + (y - sy) * k;
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: nx, y: ny });
        await ev(`window.__demo.cursor(${nx}, ${ny}, true)`);
        await sleep(ms / steps);
      }
      cx = x;
      cy = y;
    };
    const click = async () => {
      await ev(`window.__demo.ripple(${cx}, ${cy})`);
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cx, y: cy, button: 'left', clickCount: 1 });
      await sleep(70);
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cx, y: cy, button: 'left', clickCount: 1 });
    };
    const clickOn = async (expr, label, ms = 800) => {
      await waitFor(expr, label);
      const r = await rectOf(expr);
      await moveTo(r.x, r.y, ms);
      await sleep(180);
      await click();
    };
    const caption = (t, pos) => {
      if (t) mark(t);
      return ev(`window.__demo.caption(${JSON.stringify(t)}, ${JSON.stringify(pos ?? null)})`);
    };
    const highlight = (expr) => ev(`window.__demo.hl(${expr ?? 'null'})`);
    const smallestWith = (...res) => `(() => { const m = [...document.querySelectorAll('div,section,article')].filter(e => ${res.map((r) => `${r}.test(e.innerText)`).join(' && ')}); return m.sort((a,b) => a.innerText.length - b.innerText.length)[0]; })()`;
    const scrollTo = (expr, block = 'center') => ev(`(${expr}).scrollIntoView({behavior:'smooth', block:'${block}'})`);
    const typeText = async (text) => {
      for (const ch of text) {
        await send('Input.insertText', { text: ch });
        await sleep(190);
      }
    };
    const navLink = (label) => `[...document.querySelectorAll('nav a')].find(a => a.textContent.trim() === ${JSON.stringify(label)})`;

    // ---- go: the dashboard loads underneath the title card, so its banner is ready when the card fades
    await send('Page.navigate', { url: `${APP}/` });
    await waitFor(`document.querySelector('table') && /Since your last visit/.test(document.body.innerText)`, 'dashboard + banner');
    await send('Page.startScreencast', { format: 'jpeg', quality: 88, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
    log('recording');
    mark('card:title');

    // 1. Title card (the page loaded under it already)
    await sleep(5400);
    await ev(`window.__demo.card('title', false)`);
    await sleep(900);

    // 2. The problem
    mark('card:problem');
    await ev(`window.__demo.card('problem', true)`);
    await sleep(6200);
    await ev(`window.__demo.card('problem', false)`);
    await sleep(900);

    // 3. Dashboard: banner, then holdings
    await ev(`window.__demo.badge(true)`);
    await sleep(500);
    await caption('Open StockAI. See what changed since your last visit.');
    await highlight(smallestWith('/Since your last visit/', '/Buy/')); // the whole banner box, not just its title line
    await sleep(4600);
    await caption('Your holdings, next to the market.');
    await highlight(smallestWith('/Holdings value/', '/Your return/'));
    await sleep(3600);
    await highlight(null);

    // 4. The short list
    await caption('Every stock gets one label and one plain reason.');
    await scrollTo(`document.querySelector('h2')`, 'start');
    await sleep(1400);
    await highlight(`document.querySelector('tbody tr:nth-of-type(2)')`);
    await sleep(3200);
    await highlight(null);
    await caption('Tap a stock to see its price history.');
    await clickOn(`document.querySelector('button[aria-label^="Apple"]')`, 'Apple row', 900);
    await waitFor(`document.querySelector('[role=dialog] canvas')`, 'chart');
    await sleep(1700);
    await clickOn(`[...document.querySelectorAll('[role=dialog] [role=tab]')].find(b => b.textContent.trim() === '1Y')`, '1Y tab', 700);
    await sleep(2400);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await sleep(700);

    // 5. Budget suggestion
    await caption('Set a budget and a risk level.');
    await clickOn(navLink('Suggest'), 'Suggest link', 900);
    await waitFor(`location.pathname === '/suggest' && document.querySelector('input[type=number]')`, 'suggest page');
    await sleep(700);
    await clickOn(`document.querySelector('input[type=number]')`, 'budget input', 800);
    await typeText('5000');
    await sleep(900);
    await clickOn(`[...document.querySelectorAll('button')].find(b => /Suggest a portfolio/.test(b.textContent))`, 'submit', 800);
    await waitFor(`/Total \\(never more than your budget\\)/.test(document.body.innerText)`, 'suggestion result');
    await sleep(900);
    await caption('Get a portfolio that never goes over your budget.', 'top');
    await scrollTo(`[...document.querySelectorAll('tr')].find(r => /Total \\(never more than your budget\\)/.test(r.innerText))`, 'center');
    await sleep(1300);
    await highlight(`[...document.querySelectorAll('tr')].find(r => /Total \\(never more than your budget\\)/.test(r.innerText))`);
    await sleep(3500);
    await highlight(null);

    // 6. Journal
    await caption('Record what you did. See whether following the advice paid off.');
    await clickOn(navLink('Journal'), 'Journal link', 900);
    await waitFor(`location.pathname === '/journal' && /Follow-through/.test(document.body.innerText)`, 'journal page');
    await sleep(900);
    await highlight(smallestWith('/Follow-through/', '/Beating the market/'));
    await sleep(3800);
    await highlight(null);
    await caption('See what each choice would have returned.');
    const missedRow = `[...document.querySelectorAll('tbody tr')].find(r => /Ignored/.test(r.innerText) && /If followed: [+]/.test(r.innerText))`;
    await waitFor(missedRow, 'an ignored row with a gain');
    await scrollTo(missedRow, 'center');
    await sleep(1300);
    await highlight(missedRow);
    await sleep(3600);
    await highlight(null);

    // 7. Dark mode
    await caption(null);
    await clickOn(navLink('Dashboard'), 'Dashboard link', 800);
    await waitFor(`location.pathname === '/' && document.querySelector('table')`, 'dashboard again');
    await ev(`window.scrollTo({top: 0, behavior: 'smooth'})`);
    await sleep(900);
    await caption('Easy on the eyes, day or night.');
    await highlight(`document.querySelector('[role=group][aria-label="Theme"]')`);
    await sleep(1600);
    await highlight(null);
    await clickOn(`document.querySelector('button[aria-label="Dark"]')`, 'dark toggle', 900);
    await sleep(3800);

    // 8. Outro
    await caption(null);
    await ev(`window.__demo.badge(false); window.__demo.cursor(${cx}, ${cy}, false)`);
    await sleep(500);
    mark('card:outro');
    await ev(`window.__demo.card('outro', true)`);
    await sleep(8600);
    log('stopping');
    // Frames only arrive when the picture changes, so a still end card has no later frame to end it:
    // the last frame must last until recording actually stopped, or the final hold is cut short.
    const stopEpoch = Date.now() / 1000;
    await send('Page.stopScreencast');
    await sleep(500);

    // ---- encode: rebuild real timing from the frame timestamps
    const list = [];
    for (let i = 0; i < frames.length; i++) {
      const next = frames[i + 1]?.ts ?? Math.max(frames[i].ts + 0.5, stopEpoch);
      list.push(`file '${frames[i].name}'`, `duration ${Math.max(0.001, next - frames[i].ts).toFixed(4)}`);
    }
    list.push(`file '${frames[frames.length - 1].name}'`);
    writeFileSync(join(FRAMES, 'list.txt'), list.join('\n'));
    const total = Math.max(frames[frames.length - 1].ts + 0.5, stopEpoch) - frames[0].ts;
    writeFileSync(join(FRAMES, 'cues.json'), JSON.stringify(cues.map((c) => ({ name: c.name, t: Math.max(0, +(c.epoch - frames[0].ts).toFixed(2)) })), null, 1));
    log(`captured ${frames.length} frames, ${total.toFixed(1)}s`);

    mkdirSync(resolve(OUT, '..'), { recursive: true });
    const ff = spawnSync(
      'ffmpeg',
      ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', 'list.txt', '-t', (total + 1).toFixed(3), '-vf', 'fps=30,tpad=stop_mode=clone:stop_duration=1,scale=1920:1080:flags=lanczos:in_range=full:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', OUT],
      { cwd: FRAMES, stdio: 'inherit' },
    );
    if (ff.status !== 0) throw new Error('ffmpeg failed');
    log(`wrote ${OUT}`);
    cdp.close();
  } finally {
    killChrome();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
