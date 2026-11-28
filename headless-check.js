// 无头运行盐灶页面：桩掉 fabric 与 DOM，验证完整运行时逻辑
const fs = require('fs');
const path = require('path');

/* ---------- DOM 桩 ---------- */
const els = {};
function makeEl(id){
  return els[id] || (els[id] = {
    id, value: id==='speed'?'60×':'0', textContent:'', innerHTML:'', style:{},
    disabled:false, max:0, oninput:null, onchange:null, onclick:null,
  });
}
const ALL_IDS = ['cT','cX','cS','cH','cE','cV','ctrlT','ctrlX','ctrlH','fire','valve','speed',
  'fireVal','valveVal','btnPause','btnReset','tl','tlTime','modeBadge','btnLive','probe',
  'probeTitle','probeH','probeX','probeT','canvasBox','c'];
ALL_IDS.forEach(makeEl);
global.document = {
  getElementById: makeEl,
  addEventListener(){},
};
let rafCb = null;
global.requestAnimationFrame = cb => { rafCb = cb; return 1; };
global.performance = { now: () => tNow };
let tNow = 0;
const pointers = [];
global.fabric = makeFabric();

function makeFabric(){
  function Base(o){ if(o) Object.assign(this,o); this.visible=true; this.dirty=false; }
  Base.prototype.set = function(k,v){ if(typeof k==='object') Object.assign(this,k); else this[k]=v; return this; };
  Base.prototype.on = function(ev,cb){ (this._h=this._h||{})[ev]=cb; };
  Base.prototype.requestRenderAll = function(){};
  const mk = () => {
    const C = function(o){ Base.call(this,o);
      if (o && o.points) this.points = o.points.map(p => ({...p})); };
    C.prototype = Object.create(Base.prototype);
    C.prototype.constructor = C;
    return C;
  };
  const Rect=mk(), Line=mk(), Polygon=mk(), Circle=mk(), Path=mk(), Text=mk(), Group=mk();
  function Object2(o){ Base.call(this,o); }
  Object2.prototype = Object.create(Base.prototype);
  Object2.prototype.constructor = Object2;
  Object2.prototype.callSuper = function(){};
  Object2.prototype._render = function(){};
  Object2.createClass = (parentOrDef, maybeDef) => {
    const def = maybeDef || parentOrDef;
    const C = function(o){ if(def.initialize) def.initialize.call(this,o); else Object2.call(this,o); };
    C.prototype = Object.create(Object2.prototype);
    C.prototype.constructor = C;
    Object.assign(C.prototype, def);
    return C;
  };
  const Canvas = function(id){
    global.__canvas = this;
    this.selection=true;
    this.add = o => { return o; };
    this.requestRenderAll = () => {};
    this.getPointer = () => pointers.length ? pointers.pop() : {x:0,y:0};
    this.on = (ev,cb) => { if(ev==='mouse:down') this._click = cb; };
  };
  return { Canvas, Rect, Line, Polygon, Circle, Path, Text, Group, Object:Object2, util:{createClass:Object2.createClass} };
}

/* ---------- 加载页面脚本 ---------- */
const html = fs.readFileSync(path.join(__dirname,'salt-pan.html'),'utf8');
const code = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const errors = [];
try { eval(code); global.__canvas.capture && global.__canvas.capture(); } catch(e){ errors.push('LOAD ERROR: '+e.stack); }

/* ---------- 驱动帧 ---------- */
function frames(n, realDt=0.05){
  for (let i=0;i<n;i++){
    tNow += realDt*1000;
    const cb = rafCb; rafCb=null;
    cb(tNow);
  }
}
function read(id){ return els[id].innerHTML || els[id].textContent; }

/* 1) 空转 1s 实时时间（60x → 60 仿真秒） */
frames(20, 0.05);
console.log('[初始] 温度=',read('cT'),' 浓度=',read('cX'),' 饱和度=',read('cS'),' 晶层=',read('cH'));
console.log('       存量=',read('cV').replace(/<[^>]+>/g,' '));

/* 2) 火门开 1 格，跑 30 分钟仿真（实时 30s @60x → 600 帧） */
els.fire.value = 1; els.fire.oninput();
frames(600);
console.log('[1格火30分] 温度=',read('cT'),' 浓度=',read('cX'),' 饱和度=',read('cS'),' 晶层=',read('cH'),' 蒸发=',read('cE'));

/* 2.5) 测点拾取：液位 9.5L 时左壁湿润，左壁采样点 (150,123) */
pointers.push({x:150, y:123});
global.__canvas._click({e:{}});
frames(1);
console.log('[选中锅壁] 显示=',els.probe.style.display,'（应 block） 标题=',els.probeTitle.textContent,
  ' 厚度=',els.probeH.textContent,' 浓度=',els.probeX.textContent,' 温度=',els.probeT.textContent);
/* 点击远离锅壁的空白处 → 关闭面板 */
pointers.push({x:400, y:400});
global.__canvas._click({e:{}});
console.log('[点空白处] 显示=',els.probe.style.display,'（应 none，关闭面板）');
/* 重新选中，再点同一测点 → 切换关闭 */
pointers.push({x:150, y:123}); global.__canvas._click({e:{}});
pointers.push({x:150, y:123}); global.__canvas._click({e:{}});
console.log('[同点再点] 显示=',els.probe.style.display,'（应 none，切换关闭）');

/* 3) 再跑 30 分钟，验证卡住（浓度/饱和度几乎不动） */
const s30 = read('cS');
frames(600);
console.log('[1格火60分] 饱和度=',read('cS'),'(30分时='+s30+') 晶层=',read('cH'));

/* 4) 开大到 6 格 20 分钟 */
els.fire.value = 6; els.fire.oninput();
frames(400);
console.log('[6格火20分] 温度=',read('cT'),' 浓度=',read('cX'),' 饱和度=',read('cS'),' 晶层=',read('cH'),' 存量=',read('cV').replace(/<[^>]+>/g,' '));

/* 5) 低液位时点锅底（BL≈(162,176)） */
pointers.push({x:150, y:176});
global.__canvas._click({e:{}});
frames(1);
console.log('[测点锅底] 显示=',els.probe.style.display,' 标题=',els.probeTitle.textContent,' 厚度=',els.probeH.textContent);
pointers.push({x:150, y:176});
global.__canvas._click({e:{}});

/* 6) 时间轴回拖 */
const tl = els.tl;
if (!tl.disabled){
  tl.value = Math.floor(tl.max*0.25); tl.oninput();
  frames(2);
  console.log('[回放25%] 模式=',els.modeBadge.textContent,' 时刻=',els.tlTime.textContent,' 温度=',read('cT'),' 火门显示=',els.fireVal.textContent);
  els.btnLive.onclick(); frames(1);
  console.log('[回实时] 模式=',els.modeBadge.textContent);
} else console.log('[时间轴] 仍禁用（异常）');

/* 7) 阀门补卤 10 分钟 */
els.fire.value=0; els.fire.oninput();
els.valve.value=6; els.valve.oninput();
frames(200);
console.log('[补卤10分] 温度=',read('cT'),' 浓度=',read('cX'),' 晶层=',read('cH'),' 存量=',read('cV').replace(/<[^>]+>/g,' '));

/* 8) 重置 */
els.btnReset.onclick(); frames(2);
console.log('[重置后] 温度=',read('cT'),' 浓度=',read('cX'),' 晶层=',read('cH'));

/* 9) 对照锅读数 */
console.log('[对照锅] 温度=',els.ctrlT.innerHTML,' 浓度=',els.ctrlX.innerHTML,' 晶层=',els.ctrlH.innerHTML);

console.log(errors.length ? '\n!!! '+errors.join('\n') : '\n运行时无异常');
