/* 校核页面内联排队模型：从 src/page.html 抽取模型段落在 Node 中运行，
   打印各路渗透率下的排队峰值，用于核对"临界点"结论。
   用法： node tools/verify-model.cjs [peak]                                    */
const fs = require('fs');
const path = require('path');
const Module = require('module');

const pagePath = path.join(__dirname, '..', 'src', 'page.html');
const page = fs.readFileSync(pagePath, 'utf8');

const a = page.indexOf('   1. 排队模型');
const b = page.indexOf('   2. 场景几何');
if (a < 0 || b < 0) { console.error('未找到模型段'); process.exit(1); }

let code = page.slice(page.lastIndexOf('/*', a), page.lastIndexOf('/*', b));
code += `
module.exports = { simulate, LANES, MU, MU_E, MU_M, MU_ALL, PAIRS, T0, T1, DT,
                   NSTEP, STRIDE, ISLAND_CAP, waitMin, demandAt };
`;
const mod = new Module('pageModel');
mod._compile(code, 'pageModel.js');
const M = mod.exports;

const peak = Number(process.argv[2] || 4400);
const STRIDE = M.STRIDE;
const NSTEP = M.NSTEP;

const peaks = (buf) => {
  const mx = new Array(6).fill(0);
  for (let k = 0; k <= NSTEP; k++) {
    const o = k * STRIDE;
    for (let l = 0; l < 6; l++) if (buf[o + 1 + l] > mx[l]) mx[l] = buf[o + 1 + l];
  }
  return mx;
};

console.log(`ETC 能力 ${M.MU_E} 辆/h · MTC 能力 ${M.MU_M} 辆/h · 合计 ${M.MU_ALL}`);
console.log(`高峰流量 ${peak} · 理论临界 p* = MU_E/peak = ${(M.MU_E / peak * 100).toFixed(2)}%`);
console.log(`岛前蓄车容量 ${M.ISLAND_CAP} 辆/车道\n`);
console.log('渗透率   ETC峰值  MTC峰值   ETC起排  MTC排满   判定');
for (const p of [0.20, 0.35, 0.50, 0.58, 0.62, 0.632, 0.6360, 0.6364, 0.638, 0.645, 0.70, 0.85]) {
  const mx = peaks(M.simulate(peak, p));
  const etc = Math.max(mx[0], mx[1]);
  const mtc = Math.max(mx[2], mx[3], mx[4], mx[5]);
  const idle = etc < 0.6;
  const full = mtc >= M.ISLAND_CAP - 0.6;
  // 判定要同时看"ETC 是否仍空"和"MTC 是否仍满"，
  // 真正的临界点出现在两者恰好互换的那一档。
  let verdict;
  if (!idle) verdict = full ? 'ETC 已起排 · MTC 仍满（临界附近）' : '越过临界：ETC 排长队';
  else if (full) verdict = '临界区内：ETC 空闲 + MTC 排满';
  else verdict = 'MTC 尚未排满';
  console.log(
    `${(p * 100).toFixed(2).padStart(6)}%  ${etc.toFixed(1).padStart(7)}  ${mtc.toFixed(1).padStart(7)}` +
    `   ${(idle ? '否' : '是').padStart(4)}   ${(full ? '是' : '否').padStart(4)}   ${verdict}`
  );
}
