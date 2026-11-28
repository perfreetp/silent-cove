/*
 * 元宵花灯巡游 —— 纯逻辑仿真内核（无渲染依赖，可在 Node 中直接 require 验证）
 * 固定步长推进 + 全量快照：时间轴往回拖时，位置/让行状态/光晕全部按帧精确还原。
 */
(function (global) {
  'use strict';

  var TAU = Math.PI * 2;

  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function smoothstep(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  /* ---------------- 路径：Catmull-Rom 平滑 + 弧长等距重采样 ---------------- */

  function catmull(p0, p1, p2, p3, t) {
    var t2 = t * t, t3 = t2 * t;
    return {
      x: 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
      y: 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3)
    };
  }

  function buildPath(waypoints) {
    var pts = waypoints.map(function (p) { return { x: p.x, y: p.y }; });
    if (pts.length < 2) throw new Error('路径至少需要 2 个点');
    var dense = [];
    for (var i = 0; i < pts.length - 1; i++) {
      var p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
      var steps = 26;
      for (var k = 0; k < steps; k++) dense.push(catmull(p0, p1, p2, p3, k / steps));
    }
    dense.push(pts[pts.length - 1]);

    var cum = [0];
    for (var d = 1; d < dense.length; d++) {
      var dx = dense[d].x - dense[d - 1].x, dy = dense[d].y - dense[d - 1].y;
      cum.push(cum[d - 1] + Math.hypot(dx, dy));
    }
    var total = cum[cum.length - 1];

    var nodes = [];
    var next = 0;
    for (var s = 0; s <= total; s += 3) {
      while (next < cum.length - 1 && cum[next + 1] < s) next++;
      var segLen = cum[next + 1] - cum[next] || 1;
      var tt = (s - cum[next]) / segLen;
      var a = dense[next], b = dense[next + 1] || dense[next];
      nodes.push({ x: lerp(a.x, b.x, tt), y: lerp(a.y, b.y, tt), s: s });
    }
    for (var n = 0; n < nodes.length; n++) {
      var pv = nodes[Math.max(0, n - 1)], nx = nodes[Math.min(nodes.length - 1, n + 1)];
      var tx = nx.x - pv.x, ty = nx.y - pv.y;
      var tl = Math.hypot(tx, ty) || 1;
      nodes[n].tx = tx / tl; nodes[n].ty = ty / tl;
      nodes[n].nx = -ty / tl; nodes[n].ny = tx / tl; // 左法向
    }
    for (var m = 1; m < nodes.length - 1; m++) {
      var a0 = Math.atan2(nodes[m - 1].ty, nodes[m - 1].tx);
      var a1 = Math.atan2(nodes[m + 1].ty, nodes[m + 1].tx);
      var da = a1 - a0;
      while (da > Math.PI) da -= TAU;
      while (da < -Math.PI) da += TAU;
      nodes[m].kappa = da / (nodes[m + 1].s - nodes[m - 1].s);
    }
    nodes[0].kappa = nodes[1].kappa;
    nodes[nodes.length - 1].kappa = nodes[nodes.length - 2].kappa;

    function nodeAt(s) {
      var idx = Math.round(s / 3);
      if (!(idx >= 0)) idx = 0;
      if (idx > nodes.length - 1) idx = nodes.length - 1;
      return nodes[idx];
    }

    return {
      total: total,
      nodes: nodes,
      sample: function (s) {
        var nd = nodeAt(s);
        return { x: nd.x, y: nd.y, angle: Math.atan2(nd.ty, nd.tx), nx: nd.nx, ny: nd.ny, kappa: nd.kappa };
      },
      kappaAt: function (s) { return nodeAt(s).kappa; }
    };
  }

  /* ---------------- 路宽剖面：宽街 / 单灯窄口 / 回旋广场 / 贴身窄口 ---------------- */

  function buildWidthProfile(keys, exactWidth) {
    var sorted = keys.map(function (k) {
      return { f: k.f, w: k.w === 'EXACT' ? exactWidth : k.w };
    }).sort(function (a, b) { return a.f - b.f; });
    return {
      keys: sorted,
      widthAt: function (s, total) {
        var f = clamp(s / total, 0, 1);
        if (f <= sorted[0].f) return sorted[0].w;
        for (var i = 0; i < sorted.length - 1; i++) {
          var k0 = sorted[i], k1 = sorted[i + 1];
          if (f <= k1.f) {
            if (k0.w === k1.w) return k0.w;
            return lerp(k0.w, k1.w, smoothstep((f - k0.f) / (k1.f - k0.f)));
          }
        }
        return sorted[sorted.length - 1].w;
      }
    };
  }

  // 所有灯身位统一为 LANTERN_W：窄口二宽度 = 2×身位，任意两灯在其中都是“正好卡住”
  var LANTERN_W = 84;
  var EXACT_WIDTH = LANTERN_W * 2; // 168，正好等于两盏灯身位之和

  function defaultWidthKeys() {
    return [
      { f: 0.00, w: 260 }, { f: 0.20, w: 260 },
      { f: 0.24, w: 260 }, { f: 0.27, w: 92 }, { f: 0.33, w: 92 }, { f: 0.37, w: 260 }, // 窄口一：单灯道，必须让行
      { f: 0.43, w: 260 }, { f: 0.46, w: 310 }, { f: 0.59, w: 310 }, { f: 0.63, w: 260 }, // 回旋广场
      { f: 0.70, w: 260 },
      { f: 0.72, w: 260 }, { f: 0.735, w: 132 }, { f: 0.748, w: 132 }, // 窄口二前的缓冲窄道：收窄排队，后灯追上
      { f: 0.75, w: 'EXACT' }, { f: 0.86, w: 'EXACT' }, { f: 0.88, w: 260 }, // 窄口二：贴身通过
      { f: 1.00, w: 260 }
    ];
  }

  /* ---------------- 花灯定义（身位统一，形制/色彩区分） ---------------- */

  var LANTERN_DEFS = [
    { name: '瑞兽灯', color: 0xe8453c, shape: 'beast',  w: LANTERN_W, phase: 0.0 },
    { name: '莲花灯', color: 0xf5b942, shape: 'lotus',  w: LANTERN_W, phase: 1.7 },
    { name: '走马灯', color: 0x4db27a, shape: 'drum',   w: LANTERN_W, phase: 3.1 },
    { name: '玉兔灯', color: 0x7fb4f0, shape: 'rabbit', w: LANTERN_W, phase: 4.4 },
    { name: '锦鲤灯', color: 0xf0883e, shape: 'fish',   w: LANTERN_W, phase: 5.6 },
    { name: '绣球灯', color: 0xb87ee0, shape: 'ball',   w: LANTERN_W, phase: 2.4 }
  ];
  var DEPTH = 34;            // 沿行进方向的身位厚度
  var NOMINAL_GAP = 196;     // 标称行进距离差
  var BASE_SPEED = 62;       // px/s
  var DT = 1 / 60;

  // 模式：0 行进  1 让行（单灯道刹停靠边）  2 靠边（内侧减速贴边）  3 掠过（外侧超车）
  var MODE_CRUISE = 0, MODE_YIELD = 1, MODE_EDGE = 2, MODE_PASS = 3;

  function createSimulation(path, profile, defs) {
    defs = defs || LANTERN_DEFS;
    var n = defs.length;
    var st = {
      path: path, profile: profile, defs: defs, n: n, t: 0,
      s: new Array(n), v: new Array(n), lat: new Array(n), prefLat: new Array(n),
      mode: new Array(n), crowd: new Array(n),
      engaged: new Array(n - 1).fill(false),
      exited: new Array(n).fill(false),
      finished: false
    };
    for (var i = 0; i < n; i++) {
      st.s[i] = 160 + (n - 1 - i) * NOMINAL_GAP; // 全部排在路径内，等距成行（s<0 的灯由渲染层隐藏）
      st.v[i] = 0;
      st.prefLat[i] = (i % 2 === 0 ? 1 : -1) * 46; // 队列左右交错的偏好横向位
      st.lat[i] = st.prefLat[i];
      st.mode[i] = MODE_CRUISE;
      st.crowd[i] = 0;
    }
    return st;
  }

  function stepSimulation(st) {
    var n = st.n, path = st.path, profile = st.profile, defs = st.defs;
    st.t += DT;
    var total = path.total;

    var cap = new Array(n).fill(Infinity);
    var latTarget = st.prefLat.slice();   // 默认回归偏好队形
    var override = new Array(n).fill(false);
    for (var i = 0; i < n; i++) st.mode[i] = MODE_CRUISE;

    for (var k = 0; k < n - 1; k++) {
      var ai = k, bi = k + 1;              // a 在前，b 在后（行头顺序不可越位）
      if (st.exited[ai] || st.exited[bi]) { st.engaged[k] = false; continue; }
      var sa = st.s[ai], sb = st.s[bi];
      var gap = sa - sb;
      var wsum = defs[ai].w + defs[bi].w;
      var latSeparated = Math.abs(st.lat[ai] - st.lat[bi]) >= wsum - 2; // 横向已完全错开
      var release = wsum * 1.05;

      if (!st.engaged[k] && gap >= wsum && !latSeparated) continue;
      if (st.engaged[k] && (gap > release || latSeparated)) { st.engaged[k] = false; continue; }
      if (!st.engaged[k] && gap >= wsum && latSeparated) continue;
      st.engaged[k] = true;

      var mid = clamp((sa + sb) * 0.5, 0, total);
      var W = profile.widthAt(mid, total);
      var kappa = path.kappaAt(mid);
      var innerSide = Math.abs(kappa) < 1.2e-4 ? 1 : (kappa > 0 ? 1 : -1);

      var scoreA = st.lat[ai] * innerSide, scoreB = st.lat[bi] * innerSide;
      var inner = scoreA >= scoreB ? ai : bi;   // 谁让谁：当时更靠内弯的一盏靠边
      var outer = inner === ai ? bi : ai;
      var wIn = defs[inner].w, wOut = defs[outer].w;

      if (W >= wsum - 1) {
        // 路面容得下两灯：内侧减速靠边，外侧掠过（W≈wsum 时即“正好卡住、贴身通过”）
        var tight = W < wsum + 14;
        var edge = tight ? 0 : 10;   // 贴身窄口贴边到极限：横向跨度恰为身位和，无余量
        var latIn = innerSide * (W / 2 - wIn / 2 - edge);
        var latOut = -innerSide * (W / 2 - wOut / 2 - edge);
        if (!override[inner]) { latTarget[inner] = latIn; override[inner] = true; }
        if (!override[outer]) { latTarget[outer] = latOut; override[outer] = true; }
        // 贴身窄口内：内侧几乎停下让外侧掠过，制造纵向并排、横向刚好拉满的“卡住”瞬间
        cap[inner] = Math.min(cap[inner], BASE_SPEED * (tight ? 0.28 : 0.72));
        st.mode[inner] = Math.max(st.mode[inner], MODE_EDGE);
        st.mode[outer] = Math.max(st.mode[outer], MODE_PASS);
      } else {
        // 单灯窄道：后灯让行，贴内侧减速，前灯占线通过
        if (!override[bi]) { latTarget[bi] = innerSide * (W / 2 - defs[bi].w / 2 - 4); override[bi] = true; }
        cap[bi] = Math.min(cap[bi], BASE_SPEED * 0.16);
        st.mode[bi] = MODE_YIELD;
        st.mode[ai] = Math.max(st.mode[ai], MODE_PASS);
      }
    }

    // 运动学：期望速度（路宽折减 + 确定性节奏波 + 窄口二前的缓行带制造贴身排队）→ 让行上限 → 加速度限制
    for (var j = 0; j < n; j++) {
      var Wj = profile.widthAt(clamp(st.s[j], 0, total), total);
      var roadFactor = clamp(0.55 + 0.45 * Wj / 260, 0.55, 1);
      var wave = 1 + 0.105 * Math.sin(0.21 * st.t + defs[j].phase);
      // 缓行带：贴身窄口前收束间距，让后灯带着较小间距进入口内，口内由让行规则完成并排
      var slowFrac = st.s[j] / total;
      var slowFactor = 1;
      if (slowFrac >= 0.71 && slowFrac < 0.75) slowFactor = 0.55;
      var desired = Math.min(BASE_SPEED * roadFactor * wave * slowFactor, cap[j]);
      var dv = clamp(desired - st.v[j], -64 * DT, 64 * DT);
      st.v[j] = Math.max(0, st.v[j] + dv);
      st.s[j] += st.v[j] * DT;
      if (st.s[j] >= total) { st.s[j] = total + 1; st.v[j] = BASE_SPEED; st.exited[j] = true; } // 离场，不再参与约束
      if (st.s[j] < 0) st.s[j] = 0;

      // 横向归位/靠边（指数趋近，转弯时队形沿法向排开、自然弯曲）
      st.lat[j] += (latTarget[j] - st.lat[j]) * Math.min(1, 3.2 * DT);
      var lim = Wj / 2 - defs[j].w / 2;  // 允许贴到路沿：贴身窄口内横向跨度恰为身位和
      st.lat[j] = clamp(st.lat[j], -lim, lim);
    }

    // 硬约束一：行头顺序不可越位，纵向保持最小身位（离场灯不参与）
    for (var q = 0; q < n - 1; q++) {
      if (st.exited[q] || st.exited[q + 1]) continue;
      var minGap = DEPTH * 0.9;
      if (st.s[q + 1] > st.s[q] - minGap) {
        st.s[q + 1] = st.s[q] - minGap;
        if (st.v[q + 1] > st.v[q]) st.v[q + 1] = st.v[q];
      }
    }

    // 硬约束二：世界坐标 OBB 分离（覆盖回旋处不同路径段之间的跨臂贴近）
    function worldPose(idx) {
      var smp = path.sample(st.s[idx]);
      return {
        i: idx,
        cx: smp.x + smp.nx * st.lat[idx], cy: smp.y + smp.ny * st.lat[idx],
        tx: Math.cos(smp.angle), ty: Math.sin(smp.angle),
        nx: smp.nx, ny: smp.ny,
        hS: DEPTH / 2, hW: defs[idx].w / 2,
        angle: smp.angle
      };
    }
    for (var it = 0; it < 4; it++) {
      var poses = [];
      for (var z = 0; z < n; z++) poses.push(worldPose(z));
      var push = [];
      for (var z2 = 0; z2 < n; z2++) push.push({ x: 0, y: 0 });
      for (var pa = 0; pa < n; pa++) {
        if (st.exited[pa]) continue;
        for (var pb = pa + 1; pb < n; pb++) {
          if (st.exited[pb]) continue;
          var A = poses[pa], B = poses[pb];
          var dx = B.cx - A.cx, dy = B.cy - A.cy;
          var minOv = Infinity, bx = 0, by = 0;
          var axes = [[A.tx, A.ty], [A.nx, A.ny], [B.tx, B.ty], [B.nx, B.ny]];
          var separated = false;
          for (var axI = 0; axI < 4; axI++) {
            var ax = axes[axI][0], ay = axes[axI][1];
            var rA2 = A.hS * Math.abs(A.tx * ax + A.ty * ay) + A.hW * Math.abs(A.nx * ax + A.ny * ay);
            var rB2 = B.hS * Math.abs(B.tx * ax + B.ty * ay) + B.hW * Math.abs(B.nx * ax + B.ny * ay);
            var dist = Math.abs(dx * ax + dy * ay);
            var ov = rA2 + rB2 - dist;
            if (ov <= 0) { separated = true; break; }
            if (ov < minOv) { minOv = ov; bx = ax; by = ay; }
          }
          if (separated) continue;
          var sign = (dx * bx + dy * by) >= 0 ? 1 : -1;
          push[pa].x -= sign * bx * minOv / 2; push[pa].y -= sign * by * minOv / 2;
          push[pb].x += sign * bx * minOv / 2; push[pb].y += sign * by * minOv / 2;
        }
      }
      for (var z3 = 0; z3 < n; z3++) {
        if (push[z3].x === 0 && push[z3].y === 0) continue;
        var smp3 = path.sample(st.s[z3]);
        var pushS = push[z3].x * smp3.tx + push[z3].y * smp3.ty;
        var pushL = push[z3].x * smp3.nx + push[z3].y * smp3.ny;
        if (!(pushS >= -40 && pushS <= 40)) pushS = clamp(pushS, -40, 40); // 限制单步推力，防止数值爆炸
        if (!(pushL >= -40 && pushL <= 40)) pushL = clamp(pushL, -40, 40);
        if (isFinite(pushS)) st.s[z3] += pushS;
        if (isFinite(pushL)) st.lat[z3] += pushL;
        if (st.s[z3] < 0) st.s[z3] = 0;
        if (st.s[z3] > total) { st.s[z3] = total + 1; st.exited[z3] = true; }
        var Wl = profile.widthAt(clamp(st.s[z3], 0, total), total);
        var lim3 = Wl / 2 - defs[z3].w / 2;
        st.lat[z3] = clamp(st.lat[z3], -lim3, lim3);
        if (!isFinite(st.s[z3]) || !isFinite(st.lat[z3])) { st.s[z3] = 0; st.lat[z3] = 0; }
      }
      // 分离后再次保证行头顺序（离场灯不参与）
      for (var q2 = 0; q2 < n - 1; q2++) {
        if (st.exited[q2] || st.exited[q2 + 1]) continue;
        if (st.s[q2 + 1] > st.s[q2] - DEPTH * 0.9) st.s[q2 + 1] = st.s[q2] - DEPTH * 0.9;
      }
    }

    // 拥挤度：最近邻净距 → 光晕收窄/变亮（离场灯不参与，拥挤度归零）
    for (var c = 0; c < n; c++) {
      if (st.exited[c]) { st.crowd[c] = 0; continue; }
      var worst = 0;
      for (var e = 0; e < n; e++) {
        if (e === c || st.exited[e]) continue;
        var dds = st.s[e] - st.s[c], ddl = st.lat[e] - st.lat[c];
        var dist = Math.hypot(dds, ddl);
        var touch = (defs[c].w + defs[e].w) * 0.5;
        var cVal = clamp(1 - (dist - touch) / 130, 0, 1);
        if (cVal > worst) worst = cVal;
      }
      st.crowd[c] = worst;
    }

    st.finished = st.exited[n - 1];
    return st;
  }

  /* ---------------- 全量预计算：播放/回拖都按帧取快照 ---------------- */

  function precompute(path, profile, defs, maxTime) {
    var sim = createSimulation(path, profile, defs);
    var frames = [];
    function snapshot() {
      return {
        t: sim.t,
        s: sim.s.slice(), lat: sim.lat.slice(), v: sim.v.slice(),
        mode: sim.mode.slice(), crowd: sim.crowd.slice(),
        exited: sim.exited.slice()
      };
    }
    frames.push(snapshot());
    var guard = 0;
    while (!sim.finished && sim.t < (maxTime || 160)) {
      stepSimulation(sim);
      frames.push(snapshot());
      if (++guard > 24000) break;
    }
    return { frames: frames, dt: DT, n: sim.n, defs: sim.defs, duration: sim.t, path: path, profile: profile };
  }

  function sampleRun(run, t) {
    var fi = clamp(t / run.dt, 0, run.frames.length - 1);
    var i0 = Math.floor(fi), i1 = Math.min(run.frames.length - 1, i0 + 1);
    var a = run.frames[i0], b = run.frames[i1], alpha = fi - i0;
    var n = run.n;
    var out = { t: t, s: [], lat: [], v: [], mode: [], crowd: [], exited: [] };
    for (var i = 0; i < n; i++) {
      out.s[i] = lerp(a.s[i], b.s[i], alpha);
      out.lat[i] = lerp(a.lat[i], b.lat[i], alpha);
      out.v[i] = lerp(a.v[i], b.v[i], alpha);
      out.crowd[i] = lerp(a.crowd[i], b.crowd[i], alpha);
      out.mode[i] = alpha < 0.5 ? a.mode[i] : b.mode[i];
      out.exited[i] = a.exited[i];
    }
    return out;
  }

  var API = {
    buildPath: buildPath,
    buildWidthProfile: buildWidthProfile,
    defaultWidthKeys: defaultWidthKeys,
    createSimulation: createSimulation,
    stepSimulation: stepSimulation,
    precompute: precompute,
    sampleRun: sampleRun,
    LANTERN_DEFS: LANTERN_DEFS,
    LANTERN_W: LANTERN_W, EXACT_WIDTH: EXACT_WIDTH,
    DEPTH: DEPTH, NOMINAL_GAP: NOMINAL_GAP, BASE_SPEED: BASE_SPEED, DT: DT,
    MODE_CRUISE: MODE_CRUISE, MODE_YIELD: MODE_YIELD, MODE_EDGE: MODE_EDGE, MODE_PASS: MODE_PASS
  };
  global.ParadeSim = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
