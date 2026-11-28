// minimal CDP harness: node cdp.mjs <url> <out.png> [waitMs] [evalFile]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const url = process.argv[2];
const out = process.argv[3];
const wait = Number(process.argv[4] || 3000);
const vw = Number(process.env.VW || 1440), vh = Number(process.env.VH || 900);
const evalFile = process.argv[5];
const port = 9333 + Math.floor(Date.now() % 200);
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const udd = path.join(os.tmpdir(), 'cdp-prof-' + port);
const proc = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=' + port, '--user-data-dir=' + udd,
  '--window-size=' + vw + ',' + vh, '--hide-scrollbars', 'about:blank'
], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function json(pathname) {
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}${pathname}`); return await r.json(); }
    catch (e) { await sleep(100); }
  }
  throw new Error('devtools not up');
}
const targets = await json('/json/list');
const page = targets.find(t => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0; const pending = new Map(); const logs = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  else if (m.method === 'Runtime.consoleAPICalled') {
    logs.push(m.params.type + ': ' + m.params.args.map(a => a.value ?? a.description ?? JSON.stringify(a.preview?.properties)).join(' '));
  } else if (m.method === 'Runtime.exceptionThrown') {
    logs.push('EXCEPTION: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
  } else if (m.method === 'Log.entryAdded') {
    logs.push('LOG[' + m.params.entry.level + ']: ' + m.params.entry.text);
  }
};
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
await new Promise(r => ws.onopen = r);
await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: vw, height: vh, deviceScaleFactor: 1, mobile: !!(process.env.MOBILE) });
await send('Page.navigate', { url });
await sleep(wait);
if (evalFile) {
  const expr = fs.readFileSync(evalFile, 'utf8');
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
  console.log('EVAL RESULT:', JSON.stringify(r.result?.result?.value ?? r.result, null, 1).slice(0, 4000));
  await sleep(600);
}
const shot = await send('Page.captureScreenshot', { format: 'png' });
if (out && shot.result?.data) { fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64')); console.log('shot ->', out); }
console.log('--- console ---');
for (const l of logs) console.log(l);
ws.close(); proc.kill();
