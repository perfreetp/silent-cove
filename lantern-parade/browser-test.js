/* 无头 Chrome + CDP 运行时验证：渲染、让行模式、光晕随间距变化、时间轴回溯、重画路线 */
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = __dirname;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const mime = { '.html': 'text/html', '.js': 'application/javascript' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const u = req.url.split('?')[0];
      const fp = path.join(ROOT, u === '/' ? 'index.html' : u);
      fs.readFile(fp, (err, data) => {
        if (err) { res.writeHead(404); res.end('404 ' + u); return; }
        res.writeHead(200, { 'Content-Type': mime[path.extname(fp)] || 'text/plain' });
        res.end(data);
      });
    });
    server.listen(0, '127.0.0.1', () => resolve(server)); // 端口 0 = 系统分配空闲端口
  });
}

(async () => {
  const server = await startServer();
  const PORT = server.address().port;
  const URL = `http://127.0.0.1:${PORT}/index.html`;
  const DBG = 9300 + (process.pid % 400);
  const profileDir = path.join(os.tmpdir(), 'parade-cdp-' + process.pid);
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run',
    `--remote-debugging-port=${DBG}`, `--user-data-dir=${profileDir}`,
    '--window-size=1320,920', 'about:blank'
  ]);
  const errors = [];
  try {
    let target = null;
    for (let i = 0; i < 30 && !target; i++) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${DBG}/json/list`)).json();
        target = list.find((t) => t.type === 'page');
      } catch { /* 重试 */ }
      if (!target) await sleep(300);
    }
    if (!target) throw new Error('Chrome DevTools 未就绪');

    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((r, e) => { ws.onopen = r; ws.onerror = e; });
    let id = 0;
    const pending = new Map();
    const events = [];
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
      else if (msg.method) events.push(msg);
    };
    const send = (method, params = {}) => new Promise((resolve) => {
      const mid = ++id; pending.set(mid, resolve); ws.send(JSON.stringify({ id: mid, method, params }));
    });
    await send('Runtime.enable');
    await send('Page.enable');
    await send('Page.navigate', { url: URL });

    const ev = async (expr) => {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (!r || !r.result) throw new Error('CDP 无返回: ' + JSON.stringify(r).slice(0, 200));
      if (r.result.exceptionDetails) throw new Error('eval: ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text));
      return r.result.result.value;
    };

    // 等待 app 就绪，期间收集异常
    let ready = false;
    for (let i = 0; i < 40; i++) {
      for (const m of events.splice(0)) {
        if (m.method === 'Runtime.exceptionThrown')
          errors.push('EXCEPTION: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
        else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
          errors.push('CONSOLE.ERROR: ' + m.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
      }
      ready = await ev('!!(window.__parade && window.__parade.run)');
      if (ready) break;
      await sleep(250);
    }
    if (!ready) throw new Error(`初始化超时 title=${await ev('document.title')} url=${await ev('location.href')} errors=${JSON.stringify(errors)}`);

    const results = [];
    const check = (name, cond, detail) => results.push({ name, ok: !!cond, detail: detail ?? cond });

    check('PIXI 已加载', await ev('typeof PIXI==="object" || typeof PIXI==="function"'));
    check('仿真内核已加载', await ev('typeof ParadeSim!=="undefined"'));
    check('画布已挂载', await ev('document.querySelectorAll("#stage canvas").length===1'));
    check('预计算完成且帧数>1000', await ev('window.__parade.run.frames.length>1000'), await ev('window.__parade.run.frames.length'));
    check('6 盏花灯演员已创建', await ev('window.__parade.actors.length===6'), await ev('window.__parade.actors.length'));
    check('路宽剖面含贴身口宽168', await ev('window.__parade.profile.keys.some(k=>k.w===168)'));

    const duration = await ev('window.__parade.run.duration');
    const modeScan = await ev(`(function(){
      const p=window.__parade; const seen=new Set();
      for(let t=0;t<=p.run.duration;t+=0.5){ p.seek(t); p.actorStates().forEach(a=>seen.add(a.modeText)); }
      return [...seen].join(',');
    })()`);
    check('四种状态全部出现(行进/让行/靠边/掠过)', ['行进', '让行', '靠边', '掠过'].every((m) => modeScan.includes(m)), modeScan);

    const glow = await ev(`(function(){
      const p=window.__parade;
      p.seek(${duration * 0.10}); const open=p.actorStates().filter(a=>a.visible);
      p.seek(${duration * 0.46}); const tight=p.actorStates().filter(a=>a.visible);
      const avg=(arr,k)=>arr.reduce((s,a)=>s+a[k],0)/arr.length;
      return { openCrowd:+avg(open,'crowd').toFixed(3), openGlow:+avg(open,'glowAlpha').toFixed(3),
               tightCrowd:+avg(tight,'crowd').toFixed(3), tightGlow:+avg(tight,'glowAlpha').toFixed(3) };
    })()`);
    check('拥挤处光晕比疏开处暗', glow.tightCrowd > glow.openCrowd && glow.tightGlow < glow.openGlow, JSON.stringify(glow));

    const determinism = await ev(`(function(){
      const p=window.__parade; const t=${duration * 0.37};
      p.seek(t); const a=JSON.stringify(p.actorStates());
      p.seek(0); p.seek(t); const b=JSON.stringify(p.actorStates());
      return a===b;
    })()`);
    check('时间轴回溯状态精确还原', determinism);
    check('拖动时间轴后暂停播放', await ev('window.__parade.playing===false'));

    // 贴身窄口（分数区间 0.75–0.87，口宽 168）内找最并排的瞬间
    const tight = await ev(`(function(){
      const p=window.__parade; const total=p.run.path.total; let best=null;
      for(let t=${duration * 0.6};t<=${duration * 0.95};t+=0.1){
        p.seek(t); const st=p.actorStates();
        for(let i=0;i<st.length-1;i++){
          if(st[i].exited||st[i+1].exited) continue;
          const mid=(st[i].s+st[i+1].s)/2/total;
          if(mid<0.75||mid>0.87) continue;                 // 只看贴身窄口内
          const W=p.profile.widthAt((st[i].s+st[i+1].s)/2,total);
          if (Math.abs(W - 168) > 2) continue;                  // 只卡口宽≡身位和（含过渡带 1px 舍入）
          const dS=Math.abs(st[i].s-st[i+1].s);
          if(!best||dS<best.dS) best={dS:+dS.toFixed(1), dL:+Math.abs(st[i].lat-st[i+1].lat).toFixed(1),
            W:+W.toFixed(0), t:+t.toFixed(1), modes:st[i].modeText+'/'+st[i+1].modeText};
        }
      }
      return best;
    })()`);
    check('贴身窄口(口宽168)内出现贴近并排', tight && tight.dS <= 40, JSON.stringify(tight));
    check('口宽≡两灯身位和(168)且横向中心距贴边(≈84)', tight && Math.abs(tight.W - 168) < 2 && Math.abs(tight.dL - 84) < 8, JSON.stringify(tight));

    const redraw = await ev(`(function(){
      const before=window.__parade.run.frames.length;
      return new Promise((res)=>{
        document.getElementById('preset').click();
        setTimeout(()=>res({before, after:window.__parade.run.frames.length, wp:window.__parade.waypoints.length}),300);
      });
    })()`);
    check('预置路线按钮可重建仿真', redraw.after > 1000 && redraw.wp >= 10, JSON.stringify(redraw));

    ws.close();
    chrome.kill();
    server.close();

    console.log('\n========== 无头浏览器运行时验证 ==========');
    let fail = 0;
    for (const r of results) { if (!r.ok) fail++; console.log(`${r.ok ? '✓' : '✗'} ${r.name}  ${r.detail !== undefined && r.detail !== r.ok ? '→ ' + r.detail : ''}`); }
    console.log(`\n页面运行期错误: ${errors.length} 条`);
    errors.forEach((e) => console.log('  ✗ ' + e));
    const allOk = fail === 0 && errors.length === 0;
    console.log(`\n${allOk ? '全部通过 ✓' : '存在失败 ✗'} (${results.length - fail}/${results.length} 断言通过)`);
    process.exit(allOk ? 0 : 1);
  } catch (e) {
    console.log('测试异常:', e.stack || e.message);
    chrome.kill(); server.close(); process.exit(2);
  }
})();
