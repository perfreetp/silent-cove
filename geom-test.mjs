// 几何验证:V折截面 + 拉条 + 临界角(与页面内嵌代码同一套)
const D2R = Math.PI / 180;

function pose(L, theta) {
  const g = (180 - theta) / 2 * D2R;
  const cg = Math.cos(g), sg = Math.sin(g);
  const A = { x: -L.a * cg, z: L.a * sg };
  const B = { x:  L.b * cg, z: L.b * sg };
  const dx = B.x - A.x, dz = B.z - A.z;
  const dAB = Math.hypot(dx, dz);
  const d1 = (L.La * L.La - L.Lb * L.Lb + dAB * dAB) / (2 * dAB);
  const h = Math.sqrt(Math.max(0, L.La * L.La - d1 * d1));
  const ux = dx / dAB, uz = dz / dAB;
  let nx = -uz, nz = ux;
  if (nz < 0) { nx = -nx; nz = -nz; }
  const P = { x: A.x + d1 * ux + h * nx, z: A.z + d1 * uz + h * nz };
  let cx = P.x - B.x, cz = P.z - B.z;
  const cl = Math.hypot(cx, cz); cx /= cl; cz /= cl;
  const Q = { x: P.x + L.H * cx, z: P.z + L.H * cz };
  const vAx = A.x - P.x, vAz = A.z - P.z, vBx = B.x - P.x, vBz = B.z - P.z;
  const cosk = Math.min(1, Math.max(-1, (vAx * vBx + vAz * vBz) / (L.La * L.Lb)));
  const kappa = Math.acos(cosk) / D2R;
  const T = { x: -L.t * cg, z: L.t * sg };
  const d = Math.hypot(Q.x - T.x, Q.z - T.z);
  const psi = Math.atan2(Math.abs(cx), Math.abs(cz)) / D2R;
  const S = { A, B, P, Q, T, cx, cz, dAB, d, kappa, delta: 180 - kappa, psi, gamma: g / D2R };
  if (L.flip) {
    for (const k of ['A', 'B', 'P', 'Q', 'T']) S[k].x = -S[k].x;
    S.cx = -S.cx;
  }
  return S;
}

function thetaCrit(L) {
  const s = L.La + L.Lb, ap = L.a + L.b, am = Math.abs(L.a - L.b);
  if (s >= ap) return Infinity;
  if (s <= am) return -Infinity;
  const cos2 = (s * s - am * am) / (ap * ap - am * am);
  return 180 - 2 * Math.acos(Math.sqrt(cos2)) / D2R;
}

function stripD(L, theta) { return pose(L, theta).d; }

function setStrip(L) {
  if (L.lockTheta) { L.Ls = stripD(L, L.lockTheta); }
  else {
    let m = 0;
    for (let t = 40; t <= 180.001; t += 0.5) m = Math.max(m, stripD(L, t));
    L.Ls = m + 12;
  }
}

function thetaLock(L) {
  if (L.Ls - stripD(L, 40) < 0) return 40;
  for (let t = 40.5; t <= 180.001; t += 0.5) {
    if (L.Ls - stripD(L, t) < 0) {
      let lo = t - 0.5, hi = t;
      for (let i = 0; i < 40; i++) {
        const m = (lo + hi) / 2;
        if (L.Ls - stripD(L, m) < 0) hi = m; else lo = m;
      }
      return (lo + hi) / 2;
    }
  }
  return Infinity;
}

const pages = [
  { name: '山谷', layers: [
    { name: '远山', a:55,b:55,La:63,Lb:63,H:26,t:30 },
    { name: '松林', a:48,b:52,La:56,Lb:60,H:34,t:26,lockTheta:105,flip:true },
    { name: '小屋', a:42,b:46,La:50,Lb:54,H:30,t:24 },
  ]},
  { name: '城堡', layers: [
    { name: '塔楼', a:58,b:58,La:66,Lb:66,H:44,t:32,lockTheta:120 },
    { name: '城墙', a:50,b:54,La:58,Lb:62,H:24,t:28,flip:true },
    { name: '拱门', a:44,b:44,La:52,Lb:52,H:30,t:24 },
  ]},
  { name: '临界之门', layers: [
    { name: '背景山', a:52,b:56,La:60,Lb:64,H:24,t:28 },
    { name: '临界之门', a:50,b:50,La:48.5,Lb:48.5,H:34,t:26 },
    { name: '前景松', a:40,b:44,La:48,Lb:52,H:26,t:22,flip:true },
  ]},
];

const fmt = (x, n=2) => Number.isFinite(x) ? x.toFixed(n) : '  ∞ ';
for (const pg of pages) {
  console.log('=== 页:', pg.name);
  for (const L of pg.layers) {
    setStrip(L);
    L.thetaCrit = thetaCrit(L);
    L.thetaLock = thetaLock(L);
    console.log(` [${L.name}] Ls=${L.Ls.toFixed(1)} θcrit=${fmt(L.thetaCrit)} θlock=${fmt(L.thetaLock)}`);
    // 单调性检查:d 随 theta 减小而增大?
    let mono = true, prev = -1;
    for (let t = 180; t >= 40; t -= 2) {
      const d = stripD(L, t);
      if (d < prev - 1e-9) mono = false;
      prev = d;
    }
    console.log(`   d 随合拢单调增: ${mono}`);
    const row = [];
    for (const th of [180, 150, 120, 105, 90, 60, 40]) {
      const te = Math.min(th, L.thetaCrit, L.thetaLock);
      const S = pose(L, te);
      const e = Math.max(0, L.Ls - S.d);
      row.push(`θ=${th}: zP=${S.P.z.toFixed(1)} κ=${S.kappa.toFixed(1)} δ=${S.delta.toFixed(1)} ψ=${S.psi.toFixed(1)} e=${e.toFixed(1)}`);
    }
    console.log('   ' + row.join('\n   '));
  }
}
// 临界之门边界细查
const gate = pages[2].layers[1];
console.log('\n=== 临界之门边界: θcrit=' + gate.thetaCrit.toFixed(3));
for (const dth of [-1, -0.1, 0, 0.1, 1]) {
  const th = gate.thetaCrit + dth;
  const te = Math.min(th, gate.thetaCrit);
  const S = pose(gate, te);
  console.log(` θ=${th.toFixed(2)} (${dth>=0?'+':''}${dth}°): zP=${S.P.z.toFixed(2)} ψ=${S.psi.toFixed(2)} punched=${th > gate.thetaCrit}`);
}
