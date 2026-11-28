/* 元宵花灯巡游 —— PixiJS 渲染与交互层 */
(function () {
  'use strict';
  const S = window.ParadeSim;
  const W = 1280, H = 640;

  // 与仿真测试一致的预置路线（含宽街、窄口一、回旋广场、贴身窄口二）
  const PRESET_WP = [
    { x: 70, y: 330 }, { x: 260, y: 290 }, { x: 470, y: 250 },
    { x: 740, y: 200 }, { x: 940, y: 190 }, { x: 1060, y: 210 },
    { x: 1130, y: 280 }, { x: 1140, y: 360 }, { x: 1090, y: 425 },
    { x: 980, y: 450 }, { x: 800, y: 445 }, { x: 560, y: 425 },
    { x: 340, y: 455 }, { x: 150, y: 505 }, { x: 80, y: 520 }
  ];

  const MODE_INFO = {
    0: { text: '行进', color: 0xcfe6ff },
    1: { text: '让行', color: 0xff5a5a },
    2: { text: '靠边', color: 0xffc24d },
    3: { text: '掠过', color: 0x7affc6 }
  };
  const MODE_RING = { 0: 0x6f86b8, 1: 0xff5a5a, 2: 0xffc24d, 3: 0x7affc6 };

  let app, layers = {};
  let run = null, profile = null, waypoints = [];
  let actors = [];
  let playing = true, playTime = 0, lastTs = 0;
  let drawing = false, draftPts = [], draftGfx = null;
  let glowTexture = null;

  const $ = (id) => document.getElementById(id);

  // ---------- 初始化 ----------
  async function init() {
    app = new PIXI.Application();
    await app.init({ width: W, height: H, antialias: true, background: '#10131f', resolution: window.devicePixelRatio || 1, autoDensity: true });
    $('stage').appendChild(app.canvas);

    ['bg', 'city', 'road', 'route', 'actors', 'fx'].forEach((name) => {
      layers[name] = new PIXI.Container();
      app.stage.addChild(layers[name]);
    });

    glowTexture = makeGlowTexture();
    buildBackground();
    buildCity();
    setupDrawInteraction();
    buildUI();

    loadRoute(PRESET_WP, true);
    app.ticker.add((ticker) => loop(ticker));
  }

  // ---------- 纹理：径向暖光晕 ----------
  function makeGlowTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,244,214,0.95)');
    grad.addColorStop(0.25, 'rgba(255,214,150,0.55)');
    grad.addColorStop(0.6, 'rgba(255,170,90,0.18)');
    grad.addColorStop(1, 'rgba(255,150,70,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    return PIXI.Texture.from(c);
  }

  // ---------- 背景：夜空、月、星 ----------
  function buildBackground() {
    const g = new PIXI.Graphics();
    const sky = g.context || g;
    const grad = ['#10131f', '#161a2e', '#1d2138'];
    g.rect(0, 0, W, H).fill(grad[0]);
    // 分层夜色
    for (let i = 0; i < 3; i++) {
      g.rect(0, i * H / 3, W, H / 3 + 2).fill({ color: parseInt(grad[i].slice(1), 16), alpha: 0.35 });
    }
    // 月亮
    g.circle(1080, 96, 42).fill({ color: 0xfdf3d0, alpha: 0.92 });
    g.circle(1080, 96, 58).fill({ color: 0xfdf3d0, alpha: 0.12 });
    g.circle(1066, 84, 9).fill({ color: 0xead9a8, alpha: 0.5 });
    g.circle(1094, 106, 6).fill({ color: 0xead9a8, alpha: 0.4 });
    // 星
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 90; i++) {
      const x = rnd() * W, y = rnd() * H * 0.62, r = rnd() * 1.4 + 0.3;
      g.circle(x, y, r).fill({ color: 0xdfe8ff, alpha: 0.25 + rnd() * 0.5 });
    }
    layers.bg.addChild(g);
  }

  // ---------- 街巷两侧建筑 ----------
  function buildCity() {
    const g = new PIXI.Graphics();
    let seed = 123;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const palette = [0x232842, 0x2a2f4d, 0x20243c, 0x302f4a];
    // 上排
    let x = -20;
    while (x < W + 40) {
      const bw = 70 + rnd() * 90, bh = 60 + rnd() * 70;
      const col = palette[Math.floor(rnd() * palette.length)];
      g.rect(x, 0, bw, bh).fill(col);
      g.moveTo(x - 6, bh).lineTo(x + bw / 2, bh - 16).lineTo(x + bw + 6, bh).fill({ color: col, alpha: 1 });
      // 飞檐
      g.moveTo(x - 10, bh).lineTo(x + bw + 10, bh).stroke({ width: 3, color: 0x4a3b52, alpha: 0.8 });
      // 窗灯
      const cols = Math.max(1, Math.floor(bw / 26));
      for (let c = 0; c < cols; c++) {
        if (rnd() > 0.35) {
          const wx = x + 10 + c * 26, wy = 16 + rnd() * (bh - 34);
          g.rect(wx, wy, 9, 12).fill({ color: 0xffcf7a, alpha: 0.55 + rnd() * 0.35 });
        }
      }
      x += bw - 4;
    }
    // 下排
    x = -20; seed = 777;
    while (x < W + 40) {
      const bw = 70 + rnd() * 90, bh = 56 + rnd() * 64;
      const col = palette[Math.floor(rnd() * palette.length)];
      g.rect(x, H - bh, bw, bh).fill(col);
      g.moveTo(x - 6, H - bh).lineTo(x + bw / 2, H - bh + 16).lineTo(x + bw + 6, H - bh).fill(col);
      g.moveTo(x - 10, H - bh).lineTo(x + bw + 10, H - bh).stroke({ width: 3, color: 0x4a3b52, alpha: 0.8 });
      const cols = Math.max(1, Math.floor(bw / 26));
      for (let c = 0; c < cols; c++) {
        if (rnd() > 0.35) {
          const wx = x + 10 + c * 26, wy = H - bh + 14 + rnd() * (bh - 34);
          g.rect(wx, wy, 9, 12).fill({ color: 0xffcf7a, alpha: 0.5 + rnd() * 0.35 });
        }
      }
      x += bw - 4;
    }
    layers.city.addChild(g);
  }

  // ---------- 路面缎带（按路宽剖面） ----------
  function drawRoad(path, prof) {
    layers.road.removeChildren().forEach((c) => c.destroy());
    const g = new PIXI.Graphics();
    const N = path.nodes.length;
    const left = [], right = [];
    for (let i = 0; i < N; i++) {
      const nd = path.nodes[i];
      const w = prof.widthAt(nd.s, path.total);
      left.push({ x: nd.x + nd.nx * w / 2, y: nd.y + nd.ny * w / 2 });
      right.push({ x: nd.x - nd.nx * w / 2, y: nd.y - nd.ny * w / 2 });
    }
    // 路面
    g.poly([...left, ...right.reverse()]).fill({ color: 0x3a3346, alpha: 0.92 });
    // 两侧路缘石
    g.moveTo(left[0].x, left[0].y);
    left.forEach((p) => g.lineTo(p.x, p.y));
    g.stroke({ width: 4, color: 0x6b5d78, alpha: 0.9 });
    const r2 = right.reverse();
    g.moveTo(r2[0].x, r2[0].y);
    r2.forEach((p) => g.lineTo(p.x, p.y));
    g.stroke({ width: 4, color: 0x6b5d78, alpha: 0.9 });
    // 中线虚线
    g.moveTo(0, 0);
    for (let s = 0; s < path.total; s += 34) {
      const a = path.sample(s), b = path.sample(Math.min(s + 16, path.total));
      g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 2, color: 0xc9b48a, alpha: 0.35 });
    }
    layers.road.addChild(g);
    drawCheckpoints(path, prof);
  }

  // ---------- 对照点：宽街/窄口/回旋 标记与牌楼 ----------
  function drawCheckpoints(path, prof) {
    const g = new PIXI.Graphics();
    const marks = [
      { f: 0.13, label: '宽街', kind: 'wide' },
      { f: 0.30, label: '窄口·让行', kind: 'gate' },
      { f: 0.52, label: '回旋广场', kind: 'plaza' },
      { f: 0.805, label: '窄口·贴身', kind: 'gate' }
    ];
    for (const m of marks) {
      const smp = path.sample(m.f * path.total);
      const w = prof.widthAt(m.f * path.total, path.total);
      if (m.kind === 'gate') {
        // 牌楼：两根立柱 + 横梁，卡在窄口两侧
        const lx = smp.x + smp.nx * (w / 2 + 10), ly = smp.y + smp.ny * (w / 2 + 10);
        const rx = smp.x - smp.nx * (w / 2 + 10), ry = smp.y - smp.ny * (w / 2 + 10);
        g.rect(lx - 5, ly - 34, 10, 40).fill(0x7a2e3a);
        g.rect(rx - 5, ry - 6, 10, 40).fill(0x7a2e3a);
        g.moveTo(lx - 14, ly - 34).lineTo(rx + 14, ry - 6).stroke({ width: 8, color: 0x9c3a48, alpha: 0.95 });
        g.moveTo(lx - 18, ly - 40).lineTo(rx + 18, ry - 12).stroke({ width: 3, color: 0xe8b14f, alpha: 0.9 });
      } else if (m.kind === 'plaza') {
        g.circle(smp.x, smp.y, w * 0.55).stroke({ width: 2, color: 0x8a7ba0, alpha: 0.5 });
        g.circle(smp.x, smp.y, w * 0.35).stroke({ width: 2, color: 0x8a7ba0, alpha: 0.35 });
      } else {
        g.circle(smp.x, smp.y, 7).fill({ color: 0x9fd0ff, alpha: 0.8 }).stroke({ width: 2, color: 0xdfeeff, alpha: 0.9 });
      }
    }
    layers.road.addChild(g);
    // 文字标签（独立容器，避免随路面重建）
    const labelLayer = layers.fx;
    labelLayer.removeChildren().forEach((c) => c.destroy());
    for (const m of marks) {
      const smp = path.sample(m.f * path.total);
      const t = new PIXI.Text({ text: m.label, style: { fontFamily: 'PingFang SC, Microsoft YaHei, sans-serif', fontSize: 15, fill: m.kind === 'gate' ? 0xffd0a0 : 0xbfe0ff, fontWeight: '600' } });
      t.anchor.set(0.5);
      t.x = smp.x; t.y = smp.y - 56;
      labelLayer.addChild(t);
    }
  }

  // ---------- 花灯 + 抬灯人 ----------
  function makeLanternActor(def, index) {
    const root = new PIXI.Container();   // 只负责定位，不旋转 → 文字始终水平
    const rig = new PIXI.Container();    // 随行进方向旋转（灯体/抬灯人/光晕/状态环）
    root.addChild(rig);
    const color = def.color;

    // 光晕（最底层）
    const glow = new PIXI.Sprite(glowTexture);
    glow.anchor.set(0.5);
    glow.tint = color;
    glow.width = glow.height = 150;
    glow.blendMode = 'add';
    rig.addChild(glow);

    // 抬灯人 + 横杆（在灯后）
    const crew = new PIXI.Graphics();
    rig.addChild(crew);

    // 吊绳 + 灯体
    const body = new PIXI.Container();
    rig.addChild(body);
    const stringG = new PIXI.Graphics();
    stringG.moveTo(0, -30).lineTo(0, -10).stroke({ width: 2, color: 0xd8c79a });
    body.addChild(stringG);
    drawLanternShape(body, def);

    // 状态环（随灯旋转，圈住灯组）
    const ring = new PIXI.Graphics();
    ring.circle(0, 6, 40).stroke({ width: 2, color: MODE_RING[0], alpha: 0.0 });
    rig.addChild(ring);

    // 名牌 + 状态徽标（挂在 root 上，永不旋转）
    const nameTag = new PIXI.Text({ text: def.name, style: { fontFamily: 'PingFang SC, Microsoft YaHei, sans-serif', fontSize: 13, fill: 0xfff2d8, fontWeight: '600' } });
    nameTag.anchor.set(0.5, 1);
    nameTag.y = -56;
    root.addChild(nameTag);

    const badge = new PIXI.Container();
    const badgeG = new PIXI.Graphics();
    badgeG.roundRect(-26, -11, 52, 20, 9).fill({ color: 0x10131f, alpha: 0.78 }).stroke({ width: 1.5, color: 0x6f86b8 });
    badge.addChild(badgeG);
    const badgeTxt = new PIXI.Text({ text: '行进', style: { fontFamily: 'PingFang SC, Microsoft YaHei, sans-serif', fontSize: 12, fill: 0xcfe6ff, fontWeight: '700' } });
    badgeTxt.anchor.set(0.5);
    badge.addChild(badgeTxt);
    badge.y = 50;
    root.addChild(badge);

    root.eventData = { rig, glow, crew, body, badge, badgeTxt, badgeG, ring, nameTag, def, index, crewPhase: index * 1.3 };
    root.visible = false;
    return root;
  }

  function drawLanternShape(parent, def) {
    const g = new PIXI.Graphics();
    const c = def.color;
    const dark = shade(c, -0.35), light = shade(c, 0.25);
    switch (def.shape) {
      case 'beast': // 瑞兽：圆角兽首 + 角 + 鬃毛
        g.roundRect(-26, -16, 52, 40, 14).fill(c).stroke({ width: 2, color: dark });
        g.moveTo(-16, -16).lineTo(-10, -30).lineTo(-4, -16).fill(light);
        g.moveTo(16, -16).lineTo(10, -30).lineTo(4, -16).fill(light);
        g.circle(-9, 0, 4).fill(0x2a1a1a); g.circle(9, 0, 4).fill(0x2a1a1a);
        g.circle(-8, -1, 1.5).fill(0xfff); g.circle(10, -1, 1.5).fill(0xfff);
        g.roundRect(-7, 11, 14, 5, 2).fill(dark);
        break;
      case 'lotus': // 莲花：层叠花瓣
        for (let i = -2; i <= 2; i++) g.ellipse(i * 9, 8, 8, 20).fill(i % 2 ? c : light).stroke({ width: 1.5, color: dark });
        g.ellipse(0, 2, 16, 14).fill(light);
        g.circle(0, -12, 5).fill(0xfff0b0);
        break;
      case 'drum': // 走马：圆柱宫灯 + 旋转窗格
        g.roundRect(-24, -18, 48, 40, 10).fill(c).stroke({ width: 2, color: dark });
        g.rect(-24, -18, 48, 7).fill(dark); g.rect(-24, 15, 48, 7).fill(dark);
        for (let i = -1; i <= 1; i++) g.rect(i * 15 - 4, -8, 8, 20).fill({ color: light, alpha: 0.85 });
        g.circle(0, 2, 4).fill(0xfff0b0);
        break;
      case 'rabbit': // 玉兔：圆身 + 长耳
        g.circle(0, 6, 22).fill(c).stroke({ width: 2, color: dark });
        g.ellipse(-9, -22, 5, 16).fill(light).stroke({ width: 1.5, color: dark });
        g.ellipse(8, -22, 5, 16).fill(light).stroke({ width: 1.5, color: dark });
        g.circle(-7, 2, 3).fill(0x2a3a55); g.circle(7, 2, 3).fill(0x2a3a55);
        g.circle(0, 10, 3).fill(0xd98ca0);
        break;
      case 'fish': // 锦鲤：鱼身 + 尾鳍
        g.ellipse(0, 4, 24, 16).fill(c).stroke({ width: 2, color: dark });
        g.moveTo(-22, 4).lineTo(-38, -10).lineTo(-34, 4).lineTo(-38, 18).lineTo(-22, 4).fill(light);
        g.circle(12, 0, 4).fill(0x2a1a1a); g.circle(13, -1, 1.4).fill(0xfff);
        for (let i = -6; i <= 6; i += 6) g.moveTo(i, -8).lineTo(i, 14).stroke({ width: 1.5, color: dark, alpha: 0.6 });
        break;
      default: // 绣球：圆球 + 流苏纹
        g.circle(0, 4, 22).fill(c).stroke({ width: 2, color: dark });
        g.circle(0, 4, 14).stroke({ width: 1.5, color: light, alpha: 0.9 });
        g.moveTo(-18, 4).lineTo(18, 4).stroke({ width: 1.5, color: light, alpha: 0.9 });
        g.moveTo(0, -14).lineTo(0, 22).stroke({ width: 1.5, color: light, alpha: 0.9 });
        g.circle(0, 28, 3).fill(light);
    }
    // 顶底盖
    g.rect(-8, -22, 16, 5).fill(0x8a5a2a);
    g.rect(-8, 22, 16, 5).fill(0x8a5a2a);
    parent.addChild(g);
  }

  // 抬灯人（两个小人抬横杆），随时间画步态
  function drawCrew(crew, phase, moving) {
    crew.clear();
    const swing = moving ? Math.sin(phase) * 5 : 0;
    const bob = moving ? Math.abs(Math.sin(phase)) * 1.5 : 0;
    const positions = [-24, 24];
    for (const px of positions) {
      const dir = px < 0 ? -1 : 1;
      const legSwing = moving ? Math.sin(phase + (px < 0 ? 0 : Math.PI)) * 4 : 0;
      // 腿
      crew.moveTo(px - 3, 22 - bob).lineTo(px - 3 + legSwing, 34).stroke({ width: 3, color: 0x3a2f33 });
      crew.moveTo(px + 3, 22 - bob).lineTo(px + 3 - legSwing, 34).stroke({ width: 3, color: 0x3a2f33 });
      // 身
      crew.roundRect(px - 6, 6 - bob, 12, 17, 4).fill(0x5a4636);
      // 手举横杆
      crew.moveTo(px + dir * 4, 8 - bob).lineTo(px, -6).stroke({ width: 2.5, color: 0x6b5340 });
      // 头
      crew.circle(px, 0 - bob, 5).fill(0xe8b98a);
      crew.arc(px, 0 - bob, 5, Math.PI, 0).stroke({ width: 2, color: 0x2e2620 });
    }
    // 横杆
    crew.moveTo(-30, -8).lineTo(30, -8).stroke({ width: 3, color: 0x8a5a2a });
  }

  // 颜色明暗
  function shade(hex, amt) {
    let r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255;
    if (amt >= 0) { r += (255 - r) * amt; g += (255 - g) * amt; b += (255 - b) * amt; }
    else { r *= 1 + amt; g *= 1 + amt; b *= 1 + amt; }
    return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
  }

  // ---------- 路线 ----------
  // 自适应路宽剖面：短路线按比例压缩特征间距，保证宽街/窄口/回旋/贴身口都能完整呈现
  function makeProfileFor(path) {
    const base = S.defaultWidthKeys();
    const minLen = 1500;
    if (path.total >= minLen) return S.buildWidthProfile(base, S.EXACT_WIDTH);
    const squeeze = Math.max(0.55, path.total / minLen);
    const center = 0.5;
    const keys = base.map((k) => ({ f: center + (k.f - center) * squeeze, w: k.w }));
    return S.buildWidthProfile(keys, S.EXACT_WIDTH);
  }

  function loadRoute(wps, autoplay) {
    if (!wps || wps.length < 2) return false;
    const path0 = S.buildPath(wps);
    if (path0.total < 480) {
      $('status').textContent = '路线太短，请拖出更长的巡游路线（至少约 500px）';
      return false;
    }
    waypoints = wps.slice();
    const path = path0;
    profile = makeProfileFor(path);
    run = S.precompute(path, profile);
    drawRoad(path, profile);
    buildActors();
    playTime = 0;
    playing = !!autoplay;
    $('timeline').max = String(Math.floor(run.duration * 10));
    updatePlayButton();
    $('hint').style.display = 'none';
    $('status').textContent = `路线长 ${Math.round(path.total)}px · 全程 ${run.duration.toFixed(1)}s · ${run.n} 盏灯`;
    return true;
  }

  function buildActors() {
    layers.actors.removeChildren().forEach((c) => c.destroy());
    actors = [];
    run.defs.forEach((def, i) => {
      const actor = makeLanternActor(def, i);
      layers.actors.addChild(actor);
      actors.push(actor);
    });
  }

  // ---------- 拖拽绘制路线 ----------
  function setupDrawInteraction() {
    draftGfx = new PIXI.Graphics();
    layers.route.addChild(draftGfx);
    const stageEl = $('stage');
    const toLocal = (e) => {
      const r = app.canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
    };
    stageEl.addEventListener('pointerdown', (e) => {
      drawing = true; draftPts = [toLocal(e)];
      playing = false; updatePlayButton();
      stageEl.setPointerCapture(e.pointerId);
    });
    stageEl.addEventListener('pointermove', (e) => {
      if (!drawing) return;
      const p = toLocal(e);
      const last = draftPts[draftPts.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) > 22) draftPts.push(p);
      renderDraft();
    });
    const end = (e) => {
      if (!drawing) return;
      drawing = false;
      draftGfx.clear();
      if (draftPts.length >= 2) loadRoute(draftPts, true);
      draftPts = [];
    };
    stageEl.addEventListener('pointerup', end);
    stageEl.addEventListener('pointercancel', end);
  }

  function renderDraft() {
    draftGfx.clear();
    if (draftPts.length < 2) return;
    draftGfx.moveTo(draftPts[0].x, draftPts[0].y);
    draftPts.forEach((p) => draftGfx.lineTo(p.x, p.y));
    draftGfx.stroke({ width: 3, color: 0xffd98a, alpha: 0.9, cap: 'round', join: 'round' });
    draftPts.forEach((p) => draftGfx.circle(p.x, p.y, 3).fill(0xffe9bd));
  }

  // ---------- 主循环：按时间取快照，位置/让行/光晕全部可回溯 ----------
  function loop(ticker) {
    const now = performance.now();
    if (!lastTs) lastTs = now;
    const dt = Math.min(0.05, (now - lastTs) / 1000);
    lastTs = now;
    if (playing && run) {
      playTime += dt;
      if (playTime >= run.duration) { playTime = run.duration; playing = false; updatePlayButton(); }
      $('timeline').value = String(Math.round(playTime * 10));
      $('timeLabel').textContent = `${playTime.toFixed(1)}s / ${run.duration.toFixed(1)}s`;
    }
    if (run) renderFrame(playTime);
  }

  function renderFrame(t) {
    const fr = S.sampleRun(run, t);
    const path = run.path;
    for (let i = 0; i < run.n; i++) {
      const actor = actors[i];
      if (fr.exited[i] || fr.s[i] < 0) { actor.visible = false; continue; }
      actor.visible = true;
      const smp = path.sample(fr.s[i]);
      const cx = smp.x + smp.nx * fr.lat[i];
      const cy = smp.y + smp.ny * fr.lat[i];
      actor.x = cx; actor.y = cy;
      actor.rotation = 0;                              // 外层不旋转，保证文字水平
      actor.eventData.rig.rotation = smp.angle + Math.PI / 2; // 灯组局部朝上，旋转到行进方向

      const d = actor.eventData;
      const moving = fr.v[i] > 4;
      drawCrew(d.crew, t * 9 + d.crewPhase, moving);
      // 灯体轻摆
      d.body.rotation = Math.sin(t * 2.2 + d.crewPhase) * 0.06;
      d.body.y = Math.sin(t * 2.2 + d.crewPhase) * 1.6;

      // 光晕：拥挤收窄变暗，疏开展宽变亮，叠加呼吸
      const crowd = fr.crowd[i];
      const breath = 1 + 0.05 * Math.sin(t * 3 + d.crewPhase);
      const baseScale = 1.25 - crowd * 0.55;       // 拥挤→小，疏开→大
      const alpha = (0.85 - crowd * 0.5) * breath; // 拥挤→暗，疏开→亮
      d.glow.width = d.glow.height = 150 * baseScale;
      d.glow.alpha = Math.max(0.18, alpha);

      // 状态徽标与环
      const mode = fr.mode[i];
      const info = MODE_INFO[mode];
      d.badgeTxt.text = info.text;
      d.badgeTxt.style.fill = info.color;
      d.badgeG.clear().roundRect(-26, -11, 52, 20, 9)
        .fill({ color: 0x10131f, alpha: 0.78 }).stroke({ width: 1.5, color: MODE_RING[mode] });
      d.ring.clear().circle(0, 6, 42).stroke({ width: 2.5, color: MODE_RING[mode], alpha: mode === 0 ? 0.0 : 0.85 });
    }

    // 实时行头顺序与行进距离（行进距离由各灯在队里的位置决定）
    const alive = [];
    for (let i = 0; i < run.n; i++) if (!fr.exited[i] && fr.s[i] >= 0) alive.push(i);
    alive.sort((a, b) => fr.s[b] - fr.s[a]); // s 越大越靠前
    if (alive.length) {
      const lead = alive[0], tail = alive[alive.length - 1];
      const span = fr.s[lead] - fr.s[tail];
      $('status').textContent =
        `队首 ${run.defs[lead].name} 行进 ${Math.round(Math.max(0, fr.s[lead]))}px · 队尾 ${run.defs[tail].name} ${Math.round(Math.max(0, fr.s[tail]))}px · 队列跨度 ${Math.round(span)}px · 全程 ${run.duration.toFixed(1)}s`;
    }
  }

  // ---------- UI ----------
  function buildUI() {
    $('play').addEventListener('click', () => {
      if (!run) return;
      if (playTime >= run.duration) playTime = 0;
      playing = !playing; updatePlayButton();
    });
    $('restart').addEventListener('click', () => { playTime = 0; playing = true; updatePlayButton(); });
    $('preset').addEventListener('click', () => loadRoute(PRESET_WP, true));
    $('timeline').addEventListener('input', (e) => {
      playing = false; updatePlayButton();
      playTime = Number(e.target.value) / 10;
      $('timeLabel').textContent = `${playTime.toFixed(1)}s / ${run ? run.duration.toFixed(1) : '0.0s'}`;
    });
  }
  function updatePlayButton() { $('play').textContent = playing ? '⏸ 暂停' : '▶ 播放'; }

  // 只读调试钩子（供自动化验证，不影响交互）
  window.__parade = {
    get run() { return run; },
    get actors() { return actors; },
    get playTime() { return playTime; },
    get playing() { return playing; },
    get profile() { return profile; },
    get waypoints() { return waypoints; },
    actorStates() {
      if (!run) return [];
      const fr = S.sampleRun(run, playTime);
      return run.defs.map((d, i) => ({
        name: d.name, visible: actors[i] && actors[i].visible,
        mode: fr.mode[i], modeText: MODE_INFO[fr.mode[i]].text,
        crowd: +fr.crowd[i].toFixed(3), s: +fr.s[i].toFixed(1), lat: +fr.lat[i].toFixed(1),
        exited: fr.exited[i], glowAlpha: +actors[i].eventData.glow.alpha.toFixed(3),
        glowSize: +actors[i].eventData.glow.width.toFixed(1)
      }));
    },
    seek(t) { playTime = Math.max(0, Math.min(run.duration, t)); playing = false; updatePlayButton(); $('timeline').value = String(Math.round(playTime * 10)); renderFrame(playTime); }
  };

  document.addEventListener('DOMContentLoaded', init);
})();
