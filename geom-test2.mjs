const D2R = Math.PI / 180;
const ATT = 0.6; // 拉条在卡片上的附着高度比例

function pose(L, theta) {
  const g = (180 - theta) / 2 * D2R;
  const cg = Math.cos(g), sg = Math.sin(g);
  const A = { x: -L.a * cg, z: L.a * sg };
  const B = { x:  L.b * cg, z: L.b * sg };
  const dx = B.x - A.x, dz = B.z - A.z;
  const dAB = Math.hypot(dx, dz);
  const d1 = (L.La*L.La - L.Lb*L.Lb + dAB*dAB) / (2*dAB);
  const h = Math.sqrt(Math.max(0, L.La*L.La - d1*d1));
  const ux = dx/dAB, uz = dz/dAB;
  let nx = -uz, nz = ux;
  if (nz < 0) { nx = -nx; nz = -nz; }
  const P = { x: A.x + d1*ux + h*nx, z: A.z + d1*uz + h*nz };
  let cx = P.x - B.x, cz = P.z - B.z;
  const cl = Math.hypot(cx, cz); cx /= cl; cz /= cl;
  const Q = { x: P.x + L.H*ATT*cx, z: P.z + L.H*ATT*cz };
  const T = { x: -L.t*cg, z: L.t*sg };
  const d = Math.hypot(Q.x-T.x, Q.z-T.z);
  const S = { A,B,P,Q,T,cx,cz,d };
  if (L.flip) { for (const k of ['A','B','P','Q','T']) S[k].x = -S[k].x; S.cx = -S.cx; }
  return S;
}
const stripD = (L,t) => pose(L,t).d;
function setStrip(L){
  if (L.lockTheta) L.Ls = stripD(L, L.lockTheta);
  else { let m=0; for(let t=40;t<=180.001;t+=0.5) m=Math.max(m,stripD(L,t)); L.Ls = m+8; }
}
const layers = [
  { name:'远山', a:55,b:55,La:63,Lb:63,H:26,t:30 },
  { name:'松林', a:48,b:52,La:56,Lb:60,H:34,t:26,lockTheta:105,flip:true },
  { name:'小屋', a:42,b:46,La:50,Lb:54,H:30,t:24 },
  { name:'塔楼', a:58,b:58,La:66,Lb:66,H:44,t:32,lockTheta:120 },
  { name:'城墙', a:50,b:54,La:58,Lb:62,H:24,t:28,flip:true },
  { name:'拱门', a:44,b:44,La:52,Lb:52,H:30,t:24 },
  { name:'背景山', a:52,b:56,La:60,Lb:64,H:24,t:28 },
  { name:'临界之门', a:50,b:50,La:48.5,Lb:48.5,H:34,t:26 },
  { name:'前景松', a:40,b:44,La:48,Lb:52,H:26,t:22,flip:true },
];
for (const L of layers) {
  setStrip(L);
  let emin=1e9, emax=-1e9;
  for (let t=40;t<=180.001;t+=0.5){ const e=L.Ls-stripD(L,t); if(t>=(L.lockTheta||0)){emin=Math.min(emin,e);emax=Math.max(emax,e);} }
  console.log(`${L.name}: Ls=${L.Ls.toFixed(1)} lock=${L.lockTheta||'-'} e范围(自由区)=[${emin.toFixed(1)}, ${emax.toFixed(1)}]`);
}
