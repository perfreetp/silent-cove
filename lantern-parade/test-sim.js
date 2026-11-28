/* Node 验证台：OBB 不重叠 / 让行 / 窄口贴身（口宽≡身位和）/ 回旋 / 光晕 / 确定性 */
const S = require('./sim.js');

// 回旋双臂拉开（上下臂 y 差约 250px，大于任何两灯横向跨度）
const waypoints = [
  { x: 70, y: 330 }, { x: 260, y: 290 }, { x: 470, y: 250 },
  { x: 740, y: 200 }, { x: 940, y: 190 },
  { x: 1060, y: 210 }, { x: 1130, y: 280 }, { x: 1140, y: 360 },
  { x: 1090, y: 425 }, { x: 980, y: 450 }, { x: 800, y: 445 },
  { x: 560, y: 425 }, { x: 340, y: 455 }, { x: 150, y: 505 }, { x: 80, y: 520 }
];
const path = S.buildPath(waypoints);
const profile = S.buildWidthProfile(S.defaultWidthKeys(), S.EXACT_WIDTH);
const run = S.precompute(path, profile);
const n = run.n, defs = run.defs;
console.log(`路径长 ${path.total.toFixed(0)}px  时长 ${run.duration.toFixed(1)}s  帧数 ${run.frames.length}  口宽=${S.EXACT_WIDTH} 身位=${S.LANTERN_W}`);

function pose(fr, i) {
  const smp = path.sample(fr.s[i]);
  return {
    cx: smp.x + smp.nx * fr.lat[i],
    cy: smp.y + smp.ny * fr.lat[i],
    tx: Math.cos(smp.angle), ty: Math.sin(smp.angle),
    nx: smp.nx, ny: smp.ny,
    hS: S.DEPTH / 2, hW: defs[i].w / 2
  };
}
// OBB-OBB SAT 重叠检测（返回穿透深度，>0 即重叠）
function penetration(A, B) {
  let minOverlap = Infinity;
  for (const [ax, ay] of [[A.tx, A.ty], [A.nx, A.ny], [B.tx, B.ty], [B.nx, B.ny]]) {
    const rA = A.hS * Math.abs(A.tx * ax + A.ty * ay) + A.hW * Math.abs(A.nx * ax + A.ny * ay);
    const rB = B.hS * Math.abs(B.tx * ax + B.ty * ay) + B.hW * Math.abs(B.nx * ax + B.ny * ay);
    const d = Math.abs((B.cx - A.cx) * ax + (B.cy - A.cy) * ay);
    const overlap = rA + rB - d;
    if (overlap < 0) return -1;
    minOverlap = Math.min(minOverlap, overlap);
  }
  return minOverlap;
}

// 1) 全帧 OBB 检测（覆盖回旋处不同路径段之间的跨臂碰撞）
let overlaps = 0, worstPen = 0, worstInfo = '';
const modeSeen = new Set();
let maxCrowd = 0, crowdHiFrames = 0;
for (const fr of run.frames) {
  for (let i = 0; i < n; i++) {
    if (fr.exited[i]) continue;
    modeSeen.add(fr.mode[i]);
    maxCrowd = Math.max(maxCrowd, fr.crowd[i]);
    if (fr.crowd[i] > 0.7) crowdHiFrames++;
    for (let j = i + 1; j < n; j++) {
      if (fr.exited[j]) continue;
      const pen = penetration(pose(fr, i), pose(fr, j));
      if (pen > 0.5) {
        overlaps++;
        if (pen > worstPen) { worstPen = pen; worstInfo = `t=${fr.t.toFixed(2)} ${defs[i].name}/${defs[j].name} 穿透=${pen.toFixed(1)}px`; }
      }
    }
  }
}

// 2) 窄口一：让行帧数；窄口二：任意一对贴身错身事件
let yieldN1 = 0;
const f1 = [0.20, 0.34], f2 = [0.75, 0.87];
let tightEvents = [];
for (const fr of run.frames) {
  for (let i = 0; i < n; i++) {
    const fi = fr.s[i] / path.total;
    if (fi > f1[0] && fi < f1[1] && fr.mode[i] === S.MODE_YIELD) yieldN1++;
  }
  for (let i = 0; i < n - 1; i++) {
    const dS = fr.s[i] - fr.s[i + 1];
    const mid = (fr.s[i] + fr.s[i + 1]) / 2 / path.total;
    if (dS < defs[i].w + defs[i + 1].w && mid > f2[0] && mid < f2[1]) {
      const W = profile.widthAt((fr.s[i] + fr.s[i + 1]) / 2, path.total);
      tightEvents.push({
        t: fr.t, pair: `${defs[i].name}/${defs[i + 1].name}`,
        W, dL: Math.abs(fr.lat[i] - fr.lat[i + 1]),
        wsum: defs[i].w + defs[i + 1].w, dS,
        mi: fr.mode[i], mo: fr.mode[i + 1],
        crowd: (fr.crowd[i] + fr.crowd[i + 1]) / 2
      });
    }
  }
}

// 3) 回旋曲率
const kappaMax = Math.max(...path.nodes.filter(nd => nd.s > 0.45 * path.total && nd.s < 0.62 * path.total).map(nd => Math.abs(nd.kappa)));

// 4) 确定性 & 顺序
const run2 = S.precompute(S.buildPath(waypoints.map(p => ({ ...p }))), S.buildWidthProfile(S.defaultWidthKeys(), S.EXACT_WIDTH));
const deterministic = run2.frames.length === run.frames.length &&
  run2.frames.every((fr, k) => fr.s.every((v, i) => Math.abs(v - run.frames[k].s[i]) < 1e-9));
let orderOk = true;
for (const fr of run.frames) for (let i = 0; i < n - 1; i++) if (fr.s[i] < fr.s[i + 1] - S.DEPTH * 0.9 - 0.01) orderOk = false;

// 5) 光晕复原：窄口期间 vs 末段
const late = run.frames[Math.floor(run.frames.length * 0.97)];

console.log('\n=== 验证结果 ===');
console.log('OBB 重叠次数:', overlaps, overlaps === 0 ? '✓' : '✗  ' + worstInfo);
console.log('出现模式:', [...modeSeen].sort().join(','), '(0行进 1让行 2靠边 3掠过)');
console.log('窄口一让行帧数:', yieldN1, yieldN1 > 5 ? '✓' : '✗');
console.log('回旋曲率峰值:', kappaMax.toFixed(4), 'rad/px', kappaMax > 0.004 ? '✓' : '✗');
if (tightEvents.length) {
  // 纵向最贴近的瞬间 = 两灯真正并排、最“卡”的那一刻
  const e = tightEvents.reduce((a, b) => b.dS < a.dS ? b : a);
  const touchL = e.wsum / 2; // 中心横向贴边距离（口宽=身位和时，两灯外缘恰好填满路面）
  const axialOk = e.dS >= S.DEPTH - 0.5 || e.dL >= touchL - 2; // 任一轴分离即不重叠
  const hugsEdge = Math.abs(e.dL - touchL) < 5; // 横向是否拉到贴边极限
  console.log(`窄口二贴身: ${e.pair} 口宽=${e.W.toFixed(1)} 身位和=${e.wsum} 横向中心距=${e.dL.toFixed(1)}(贴边=${touchL}) 纵向差=${e.dS.toFixed(1)}(厚度${S.DEPTH}) 模式=${e.mi}/${e.mo} 拥挤=${e.crowd.toFixed(2)} (共${tightEvents.length}帧)`);
  console.log('  口宽≡两灯身位和:', Math.abs(e.W - e.wsum) < 0.5 ? '✓' : '✗', ' 并排不重叠:', axialOk ? '✓' : '✗', ' 贴边卡住:', hugsEdge ? '✓' : '✗');
} else console.log('窄口二贴身事件: 未发生 ✗');
console.log('最大拥挤度:', maxCrowd.toFixed(2), ' 高拥挤帧数:', crowdHiFrames);
console.log('末段拥挤度(应复原≈0):', late.crowd.map(v => v.toFixed(2)).join(','));
console.log('行头顺序不越位:', orderOk ? '✓' : '✗');
console.log('确定性重跑一致:', deterministic ? '✓' : '✗');

console.log('\n=== 窄口一让行时序样例 ===');
let shown = 0, lastT = -1;
for (const fr of run.frames) {
  if (shown >= 6) break;
  for (let i = 0; i < n; i++) {
    const fi = fr.s[i] / path.total;
    if (fi > f1[0] && fi < f1[1] && fr.mode[i] === S.MODE_YIELD && Math.abs(fr.t - lastT) > 1.5) {
      console.log(`t=${fr.t.toFixed(1)}s ${defs[i].name} 让行 s=${fr.s[i].toFixed(0)} v=${fr.v[i].toFixed(1)} 前灯s=${fr.s[i - 1].toFixed(0)}`);
      lastT = fr.t; shown++; break;
    }
  }
}
