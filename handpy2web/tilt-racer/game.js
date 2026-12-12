/* 掌控板 3D 赛车：伪 3D 赛道（透视投影）+ 掌控板 A/B 键与倾斜输入。经典脚本，file:// 可用。 */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const canvas = $('game');
  const ctx = canvas.getContext('2d');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  // ---------- 参数 ----------
  const SEG = 200;                 // 每段长度（世界单位）
  const RUMBLE = 3;                // 几段一组交替颜色
  const LANES = 3;
  const LANE_X = [-2 / 3, 0, 2 / 3]; // 车道中心（1 = 路面半宽）
  const ROAD_W = 1600;            // 路面半宽（世界单位）
  const CAM_H = 1100;
  const CAM_DEPTH = 1 / Math.tan(105 / 2 * Math.PI / 180);
  const PLAYER_Z = CAM_H * CAM_DEPTH;
  const DRAW = 300;                // 绘制距离（段）
  const FOG_DENSITY = 5;
  const FOG = '#cfdce8';
  const CAR_W = 0.36;              // 车宽（1 = 路面半宽）
  const MAX_SPEED = SEG * 60;
  const ACCEL = MAX_SPEED / 5, BRAKE = -MAX_SPEED / 1.4, DECEL = -MAX_SPEED / 8;
  const OFF_ROAD_LIMIT = MAX_SPEED / 4, OFF_ROAD_DECEL = -MAX_SPEED / 2;
  const TOP_KMH = 240;             // 满速对应的表显时速
  const TILT_FULL = 520, TILT_DEAD = 110;   // 倾斜（mg）：满打 / 死区
  const CAR_COLORS = ['#d7263d', '#2e6fdb', '#f2b705', '#2ba84a', '#8a4fbf', '#f0f0f0'];
  const COLORS = {
    light: { road: '#6d7178', grass: '#5aa347', rumble: '#f4f4f4' },
    dark: { road: '#666a70', grass: '#549a42', rumble: '#d2372b' },
    start: { road: '#e9e9e9', grass: '#5aa347', rumble: '#e9e9e9' }
  };

  let W = canvas.width, H = canvas.height;
  function resize() {
    const cssW = Math.max(320, $('stage').clientWidth);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssW * dpr * 620 / 1100);
    canvas.style.height = Math.round(cssW * 620 / 1100) + 'px';
    W = canvas.width; H = canvas.height;
  }
  window.addEventListener('resize', resize);

  // ---------- 赛道 ----------
  let segments = [], trackLength = 0;
  const lastY = () => segments.length ? segments[segments.length - 1].p2.world.y : 0;
  const easeIn = (a, b, t) => a + (b - a) * t * t;
  const easeInOut = (a, b, t) => a + (b - a) * (-Math.cos(t * Math.PI) / 2 + 0.5);

  function addSegment(curve, y) {
    const n = segments.length;
    segments.push({
      index: n, curve,
      p1: { world: { x: 0, y: lastY(), z: n * SEG }, camera: {}, screen: {} },
      p2: { world: { x: 0, y, z: (n + 1) * SEG }, camera: {}, screen: {} },
      cars: []
    });
  }
  function addRoad(enter, hold, leave, curve, y) {
    const startY = lastY(), endY = startY + y * SEG, total = enter + hold + leave;
    for (let n = 0; n < enter; n++) addSegment(easeIn(0, curve, n / enter), easeInOut(startY, endY, n / total));
    for (let n = 0; n < hold; n++) addSegment(curve, easeInOut(startY, endY, (enter + n) / total));
    for (let n = 0; n < leave; n++) addSegment(easeInOut(curve, 0, n / leave), easeInOut(startY, endY, (enter + hold + n) / total));
  }
  function buildTrack() {
    segments = [];
    addRoad(30, 40, 30, 0, 0);            // 起步直道
    addRoad(30, 50, 30, -2.5, 10);       // 左弯上坡
    addRoad(25, 40, 25, 0, -8);
    addRoad(30, 50, 30, 3.2, 0);          // 右弯
    addRoad(20, 30, 20, -1.6, 14);
    addRoad(20, 30, 20, 1.6, -14);       // S 弯
    addRoad(40, 60, 40, 0, 22);          // 大上坡
    addRoad(40, 50, 40, -3.6, -30);      // 长下坡左弯
    addRoad(30, 40, 30, 2.4, 6);
    addRoad(30, 60, 30, 0, 0);           // 回到起点的直道
    trackLength = segments.length * SEG;
  }
  const findSegment = z => segments[Math.floor(z / SEG) % segments.length];
  const fogOf = t => 1 / Math.pow(Math.E, t * t * FOG_DENSITY);

  // ---------- 车辆 ----------
  let cars = [];
  function resetCars() {
    cars = [];
    for (let n = 0; n < 30; n++) {
      const z = Math.floor(Math.random() * segments.length) * SEG;
      // 起步段前方留出安全距离
      cars.push({
        offset: LANE_X[n % LANES], z: (z + SEG * 40) % trackLength,
        speed: MAX_SPEED * (0.12 + Math.random() * 0.45), color: CAR_COLORS[n % CAR_COLORS.length],
        ahead: true
      });
    }
  }
  function updateCars(dt) {
    for (const seg of segments) seg.cars.length = 0;
    for (const car of cars) {
      car.z = (car.z + car.speed * dt) % trackLength;
      findSegment(car.z).cars.push(car);
    }
  }

  // ---------- 游戏状态 ----------
  const game = { state: 'ready', position: 0, playerX: 0, speed: 0, steer: 0, lives: 3, invuln: 0,
    elapsed: 0, overtakes: 0, distanceKm: 0, topKmh: 0, skyOffset: 0, usingBoard: false, kmh: 0 };
  const kmh = () => Math.round(game.speed / MAX_SPEED * TOP_KMH);

  function startGame() {
    Object.assign(game, { state: 'playing', position: 0, playerX: 0, speed: 0, steer: 0, lives: 3,
      invuln: 0, elapsed: 0, overtakes: 0, distanceKm: 0, topKmh: 0 });
    resetCars();
    log('比赛开始：按住 A 加速，按住 B 减速，左右倾斜变换车道', 'ok');
  }

  // ---------- 输入 ----------
  const keys = { up: false, down: false, left: false, right: false, enter: false };
  const board = { connected: false, protocol: '', fresh: false, demo: false, rawAx: null, level: 0,
    invert: -1, tilt: 0, A: false, B: false,   last: 0, prevA: false };   // 实测 Y 轴为正时是向左倾
  let demoTimer = null;

  let clock = 0;                                    // 游戏累计时间（秒），用于判断读数是否中断
  function handleSample(sample) {
    board.fresh = true;
    board.lastAt = clock;
    board.demo = sample.source === 'demo';
    const ax = sample.accel?.[1];   // 实测 Y 轴对应左右倾（X 轴是前后倾）
    if (typeof ax === 'number') {
      board.rawAx = ax;
      board.tilt = (ax - board.level) * board.invert;
    }
    board.A = sample.buttons?.A === true;
    board.B = sample.buttons?.B === true;
  }
  window.handleSample = handleSample;

  function readInput() {
    if (board.lastAt != null && clock - board.lastAt > 1.5) {   // 数据中断：回到空挡
      board.fresh = false; board.A = board.B = false; board.tilt = 0;
    }
    const usingBoard = board.connected && board.fresh;
    let steer, accel, brake, aEdge = false;
    if (usingBoard) {
      const t = Math.abs(board.tilt) <= TILT_DEAD ? 0 : board.tilt - Math.sign(board.tilt) * TILT_DEAD;
      steer = clamp(t / (TILT_FULL - TILT_DEAD), -1, 1);
      accel = board.A; brake = board.B;
      aEdge = board.A && !board.prevA;
    } else {
      steer = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      accel = keys.up; brake = keys.down;
    }
    board.prevA = board.A;
    game.usingBoard = usingBoard;
    return { steer, accel, brake, aEdge };
  }

  // ---------- 自动驾驶（开始界面与演示按钮共用） ----------
  function autopilot() {
    let best = game.playerX, bestScore = -Infinity;
    for (const lane of LANE_X) {
      let gap = 30;
      for (const car of cars) {
        if (Math.abs(car.offset - lane) > 0.3) continue;
        const rel = ((car.z - game.position - PLAYER_Z + trackLength) % trackLength) / SEG;
        if (rel > 0 && rel < gap) gap = rel;
      }
      // 偏好当前车道，避免来回摆动
      const score = gap - Math.abs(lane - game.playerX) * 1.5;
      if (score > bestScore) { bestScore = score; best = lane; }
    }
    return clamp((best - game.playerX) * 4, -1, 1);
  }

  // ---------- 更新 ----------
  function update(dt) {
    const input = readInput();
    const auto = game.state === 'ready' || board.demo;
    const seg = findSegment(game.position + PLAYER_Z);
    const pct = game.speed / MAX_SPEED;
    const dx = dt * 2 * pct;
    const playing = game.state === 'playing';

    if (playing && (input.aEdge || keys.enter)) { /* 游戏中 A 键用于加速 */ }
    if (!playing && (input.aEdge || keys.enter)) startGame();
    keys.enter = false;

    game.skyOffset = (game.skyOffset + seg.curve * pct * dt * 0.02) % 1;
    game.steer = lerp(game.steer, auto ? autopilot() : input.steer, 1 - Math.pow(0.002, dt));
    game.playerX += game.steer * dx;
    game.playerX -= dx * pct * seg.curve * 0.1;      // 弯道离心力（放平不动时缓慢外甩，需要倾斜修正）
    game.playerX = clamp(game.playerX, -1.9, 1.9);

    if (game.state === 'over') {
      game.speed = Math.max(0, game.speed + BRAKE * dt);
    } else if (auto) {
      const target = playing ? MAX_SPEED * 0.82 : MAX_SPEED * 0.45;
      game.speed += (game.speed < target ? ACCEL : DECEL) * dt;
    } else if (input.accel) {
      game.speed += ACCEL * dt;
    } else if (input.brake) {
      game.speed += BRAKE * dt;
    } else {
      game.speed += DECEL * dt;                      // 松开按键自然滑行减速
    }
    if (Math.abs(game.playerX) > 1 - CAR_W / 2 && game.speed > OFF_ROAD_LIMIT) {
      game.speed += OFF_ROAD_DECEL * dt;            // 冲出路面会减速
    }
    game.speed = clamp(game.speed, 0, MAX_SPEED);
    game.kmh = kmh();
    game.position = (game.position + game.speed * dt) % trackLength;
    if (playing) {
      game.elapsed += dt;
      game.distanceKm += game.kmh / 3600 * dt;
      game.topKmh = Math.max(game.topKmh, game.kmh);
    }
    if (game.invuln > 0) game.invuln -= dt;

    updateCars(dt);
    const pz = game.position + PLAYER_Z;
    for (const car of cars) {
      const rel = (car.z - pz + trackLength) % trackLength;
      const ahead = rel < trackLength / 2;
      if (car.ahead && !ahead && playing && game.speed > car.speed) game.overtakes++;
      car.ahead = ahead;
    }
    if (game.invuln <= 0) {
      // 高速或掉帧时一帧可能跨过好几段，检查本帧经过的每一段，避免漏判
      const segIndex = Math.floor(pz / SEG);
      const passed = Math.min(6, Math.ceil(game.speed * dt / SEG));
      for (let k = 0; k <= passed; k++) {
        for (const car of segments[(segIndex - k + segments.length) % segments.length].cars) {
          if (game.speed > car.speed && Math.abs(car.offset - game.playerX) < CAR_W) { crash(car); break; }
        }
        if (game.invuln > 0) break;
      }
    }
  }

  function crash(car) {
    game.speed = Math.max(MAX_SPEED * 0.12, car.speed * 0.5);
    if (game.state !== 'playing') return;           // 开始界面的演示不记撞车
    game.lives--; game.invuln = 2.5;
    log(`撞车！剩余 ${game.lives} 条命`, 'warn');
    if (game.lives <= 0) {
      game.state = 'over';
      log('比赛结束：按 A 键或回车重新开始', 'err');
    }
  }

  // ---------- 渲染：基础形状 ----------
  function roundRect(x, y, w, h, r) {
    r = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function polygon(x1, y1, x2, y2, x3, y3, x4, y4, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
    ctx.closePath(); ctx.fill();
  }
  function project(p, camX, camY, camZ) {
    p.camera.x = p.world.x - camX;
    p.camera.y = p.world.y - camY;
    p.camera.z = p.world.z - camZ;
    const s = CAM_DEPTH / p.camera.z;
    p.screen.scale = s;
    p.screen.x = Math.round(W / 2 + s * p.camera.x * W / 2);
    p.screen.y = Math.round(H / 2 - s * p.camera.y * H / 2);
    p.screen.w = Math.round(s * ROAD_W * W / 2);
  }

  // ---------- 渲染：背景 ----------
  const ridge = (t, s) => 0.5 + 0.28 * Math.sin(t * 2.1 + s) + 0.14 * Math.sin(t * 5.3 + s * 1.7) + 0.08 * Math.sin(t * 11 + s * 0.7);
  function drawSky() {
    const horizon = H / 2;
    const g = ctx.createLinearGradient(0, 0, 0, horizon);
    g.addColorStop(0, '#3a7fcf');
    g.addColorStop(1, '#cfe6f7');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, horizon);
    ctx.fillStyle = 'rgba(255,238,170,.18)';
    ctx.beginPath(); ctx.arc(W * 0.8, H * 0.17, W * 0.08, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,238,170,.95)';
    ctx.beginPath(); ctx.arc(W * 0.8, H * 0.17, W * 0.045, 0, Math.PI * 2); ctx.fill();
    const layer = (amp, color, shift) => {
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.moveTo(0, horizon);
      for (let x = 0; x <= W; x += 8) {
        ctx.lineTo(x, horizon - Math.max(0, ridge(x / W * 5 + game.skyOffset * shift, shift)) * amp);
      }
      ctx.lineTo(W, horizon); ctx.closePath(); ctx.fill();
    };
    layer(H * 0.17, '#93b7dc', 4);
    layer(H * 0.1, '#7aa67c', 9);
    ctx.fillStyle = FOG;
    ctx.fillRect(0, horizon, W, H - horizon);
  }

  // ---------- 渲染：赛道 ----------
  function drawSegment(seg) {
    const c = Math.floor(seg.index / RUMBLE) % 2 ? COLORS.dark : COLORS.light;
    const { p1, p2 } = seg;
    const r1 = p1.screen.w / 6, r2 = p2.screen.w / 6;
    ctx.fillStyle = c.grass;
    ctx.fillRect(0, p2.screen.y, W, p1.screen.y - p2.screen.y);
    polygon(p1.screen.x - p1.screen.w - r1, p1.screen.y, p1.screen.x - p1.screen.w, p1.screen.y,
      p2.screen.x - p2.screen.w, p2.screen.y, p2.screen.x - p2.screen.w - r2, p2.screen.y, c.rumble);
    polygon(p1.screen.x + p1.screen.w + r1, p1.screen.y, p1.screen.x + p1.screen.w, p1.screen.y,
      p2.screen.x + p2.screen.w, p2.screen.y, p2.screen.x + p2.screen.w + r2, p2.screen.y, c.rumble);
    polygon(p1.screen.x - p1.screen.w, p1.screen.y, p1.screen.x + p1.screen.w, p1.screen.y,
      p2.screen.x + p2.screen.w, p2.screen.y, p2.screen.x - p2.screen.w, p2.screen.y, c.road);
    if (c === COLORS.light) {
      const lw1 = p1.screen.w * 2 / LANES, lw2 = p2.screen.w * 2 / LANES;
      const l1 = p1.screen.w / 32, l2 = p2.screen.w / 32;
      for (let lane = 1; lane < LANES; lane++) {
        const lx1 = p1.screen.x - p1.screen.w + lw1 * lane, lx2 = p2.screen.x - p2.screen.w + lw2 * lane;
        polygon(lx1 - l1 / 2, p1.screen.y, lx1 + l1 / 2, p1.screen.y, lx2 + l2 / 2, p2.screen.y, lx2 - l2 / 2, p2.screen.y, '#f4f4f4');
      }
    }
    if (seg.fog < 1) {
      ctx.globalAlpha = 1 - seg.fog;
      ctx.fillStyle = FOG;
      ctx.fillRect(0, p2.screen.y, W, p1.screen.y - p2.screen.y);
      ctx.globalAlpha = 1;
    }
  }

  function renderRoad() {
    const base = findSegment(game.position);
    const basePct = (game.position % SEG) / SEG;
    const playerSeg = findSegment(game.position + PLAYER_Z);
    const playerPct = ((game.position + PLAYER_Z) % SEG) / SEG;
    const camY = lerp(playerSeg.p1.world.y, playerSeg.p2.world.y, playerPct) + CAM_H;
    let maxy = H, x = 0, dx = -(base.curve * basePct);
    for (let n = 0; n < DRAW; n++) {
      const seg = segments[(base.index + n) % segments.length];
      const camZ = game.position - (seg.index < base.index ? trackLength : 0);
      project(seg.p1, game.playerX * ROAD_W - x, camY, camZ);
      project(seg.p2, game.playerX * ROAD_W - x - dx, camY, camZ);
      x += dx; dx += seg.curve;
      seg.fog = fogOf(n / DRAW);
      seg.clip = maxy;
      if (seg.p1.camera.z <= CAM_DEPTH || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxy) continue;
      drawSegment(seg);
      maxy = seg.p2.screen.y;
    }
    for (let n = DRAW - 1; n > 0; n--) {              // 车辆从远到近绘制
      const seg = segments[(base.index + n) % segments.length];
      for (const car of seg.cars) {
        const pct = (car.z % SEG) / SEG;
        const scale = lerp(seg.p1.screen.scale, seg.p2.screen.scale, pct);
        const cx = lerp(seg.p1.screen.x, seg.p2.screen.x, pct) + scale * car.offset * ROAD_W * W / 2;
        const by = lerp(seg.p1.screen.y, seg.p2.screen.y, pct);
        drawCar(cx, by, CAR_W * scale * ROAD_W * W / 2, car.color, { alpha: seg.fog, clip: seg.clip });
      }
    }
  }

  // ---------- 渲染：车辆（车尾视角的矢量小车） ----------
  function drawCar(cx, by, w, color, { alpha = 1, clip = H, rotate = 0 } = {}) {
    if (w < 3 || by < clip - w) return;
    const h = w * 0.6, x = cx - w / 2, y = by - h;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, clip); ctx.clip();
    ctx.globalAlpha = alpha;
    if (rotate) {
      ctx.translate(cx, by - h / 2); ctx.rotate(rotate); ctx.translate(-cx, -by + h / 2);
    }
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.beginPath(); ctx.ellipse(cx, by - h * 0.06, w * 0.54, h * 0.1, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#14181f';
    roundRect(x - w * 0.03, by - h * 0.3, w * 0.15, h * 0.3, w * 0.02); ctx.fill();
    roundRect(x + w * 0.88, by - h * 0.3, w * 0.15, h * 0.3, w * 0.02); ctx.fill();
    ctx.fillStyle = '#1f2a3a';
    roundRect(x + w * 0.16, y + h * 0.02, w * 0.68, h * 0.45, w * 0.08); ctx.fill();
    ctx.fillStyle = color;
    roundRect(x, by - h * 0.64, w, h * 0.52, w * 0.09); ctx.fill();
    roundRect(x + w * 0.16, y, w * 0.68, h * 0.12, w * 0.05); ctx.fill();
    ctx.fillStyle = '#ff3b30';
    roundRect(x + w * 0.07, by - h * 0.55, w * 0.15, h * 0.1, w * 0.02); ctx.fill();
    roundRect(x + w * 0.78, by - h * 0.55, w * 0.15, h * 0.1, w * 0.02); ctx.fill();
    ctx.fillStyle = '#2a3240';
    roundRect(x + w * 0.02, by - h * 0.2, w * 0.96, h * 0.11, w * 0.02); ctx.fill();
    ctx.restore();
  }

  function renderPlayer() {
    const scale = CAM_DEPTH / PLAYER_Z;
    const w = CAR_W * scale * ROAD_W * W / 2;
    const blink = game.invuln > 0 && Math.floor(game.invuln * 8) % 2 === 0;
    drawCar(W / 2, H * 0.985, w, '#ff7a1a', { rotate: game.steer * 0.07, alpha: blink ? 0.35 : 1 });
  }

  // ---------- 渲染：仪表与提示 ----------
  function font(size, weight = 600) { return `${weight} ${Math.round(size * W / 1100)}px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif`; }
  function renderHud() {
    const u = W / 1100, pad = 18 * u;
    ctx.save();
    ctx.fillStyle = 'rgba(12,18,26,.62)';
    roundRect(pad, pad, 250 * u, 128 * u, 14 * u); ctx.fill();
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#ffffff';
    ctx.font = font(46, 700);
    ctx.fillText(String(game.kmh), pad + 16 * u, pad + 58 * u);
    ctx.font = font(14);
    ctx.fillStyle = '#c9d4e0';
    ctx.fillText('km/h', pad + 16 * u + ctx.measureText(String(game.kmh)).width + 110 * u, pad + 56 * u);
    ctx.font = font(15);
    ctx.fillText(`里程 ${game.distanceKm.toFixed(2)} km`, pad + 16 * u, pad + 86 * u);
    ctx.fillText(`超车 ${game.overtakes} 辆 · 最高 ${game.topKmh} km/h`, pad + 16 * u, pad + 112 * u);
    // 生命
    ctx.font = font(22);
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i < game.lives ? '#ff4d4f' : 'rgba(255,255,255,.18)';
      ctx.fillText('♥', W - pad - (3 - i) * 30 * u, pad + 30 * u);
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = font(18, 700);
    ctx.textAlign = 'right';
    ctx.fillText(game.state === 'playing' ? `得分 ${Math.round(game.distanceKm * 100 + game.overtakes * 50)}` : '', W - pad - 108 * u, pad + 30 * u);
    ctx.textAlign = 'left';
    // 连接状态（画面上方居中），确认是否已识别固件并收到读数
    const linkText = demoTimer !== null ? '自动驾驶演示 · 合成读数'
      : !board.connected ? '未连接掌控板 · 键盘模式'
      : !board.fresh ? '掌控板已识别 · 等待读数…'
      : `掌控板已连接 · ${board.protocol}`;
    ctx.fillStyle = board.connected && board.fresh ? '#7fe0b0' : '#ffd27a';
    ctx.font = font(14);
    ctx.textAlign = 'center';
    ctx.fillText(linkText, W / 2, pad + 28 * u);
    ctx.textAlign = 'left';
    // 倾斜 / 转向条（放在左下角，避开玩家车）
    const bw = 260 * u, bx = pad, by = H - pad - 6 * u;
    ctx.fillStyle = '#c9d4e0';
    ctx.font = font(12);
    ctx.fillText('倾斜 / 转向', bx, by - 14 * u);
    if (board.connected && board.fresh) {
      ctx.textAlign = 'right';
      ctx.fillText(`Y 轴 ${Math.round(board.rawAx)} mg · A ${board.A ? '按下' : '松开'} · B ${board.B ? '按下' : '松开'}`, bx + bw, by - 14 * u);
      ctx.textAlign = 'left';
    }
    ctx.fillStyle = 'rgba(12,18,26,.55)';
    roundRect(bx, by - 10 * u, bw, 20 * u, 10 * u); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.25)';
    ctx.fillRect(bx + bw / 2 - 1, by - 6 * u, 2, 12 * u);
    ctx.fillStyle = '#f5a623';
    roundRect(bx + bw / 2 + game.steer * (bw / 2 - 9 * u) - 8 * u, by - 8 * u, 16 * u, 16 * u, 5 * u); ctx.fill();
    ctx.restore();
  }
  function renderOverlay() {
    if (game.state === 'playing') return;
    const u = W / 1100;
    ctx.fillStyle = 'rgba(8,12,18,.6)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = font(54, 800);
    ctx.fillText(game.state === 'over' ? '比赛结束' : '掌控板 3D 赛车', W / 2, H * 0.38);
    ctx.font = font(20);
    ctx.fillStyle = '#ffe3a6';
    const lines = game.state === 'over'
      ? [`里程 ${game.distanceKm.toFixed(2)} km · 超车 ${game.overtakes} 辆 · 最高 ${game.topKmh} km/h`,
          `得分 ${Math.round(game.distanceKm * 100 + game.overtakes * 50)}`, '', '按 A 键或回车重新开始']
      : ['按住 A 键加速，按住 B 键减速', '左右倾斜掌控板，变换车道躲避车辆', '', '按 A 键、回车或点击画面开始'];
    lines.forEach((line, i) => ctx.fillText(line, W / 2, H * 0.5 + i * 34 * u));
    ctx.textAlign = 'left';
  }

  function render() {
    drawSky();
    renderRoad();
    renderPlayer();
    renderHud();
    renderOverlay();
  }

  // ---------- 主循环 ----------
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    clock += dt;
    try {
      update(dt);
      render();
    } catch (error) {
      log('运行出错：' + error.message, 'err');
      console.error(error);
    }
    requestAnimationFrame(frame);
  }

  // ---------- 日志与状态 ----------
  function log(msg, kind = '') {
    const d = document.createElement('div');
    d.className = kind;
    d.textContent = `[${new Date().toLocaleTimeString('zh-CN', { hour12: false })}] ${msg}`;
    const box = $('log');
    box.appendChild(d);
    if (box.childElementCount > 60) box.firstElementChild.remove();
    box.scrollTop = box.scrollHeight;
  }
  const setStatus = text => { $('status').textContent = text; };
  window.addEventListener('error', event => log('页面错误：' + event.message, 'err'));

  // ---------- 掌控板连接 ----------
  const connectButton = $('btnConnect'), disconnectButton = $('btnDisconnect'), demoButton = $('btnDemo');
  const firmwareHint = $('firmwareHint');
  const serialAvailable = 'serial' in navigator;
  let connection = null;

  async function disconnect(session, status = '未连接') {
    if (!session || session.closing) return;
    session.closing = true;
    disconnectButton.disabled = true;
    if (session.reader) {
      try { await session.reader.cancel(); } catch {}
      try { await session.readTask; } catch {}
    }
    if (session.writer) {
      try { await session.sensorLink?.leaveRaw(); } catch {}
      session.writer.releaseLock();
      session.writer = null;
    }
    try { await session.port.close(); } catch (error) {
      if (error.name !== 'InvalidStateError') log('关闭串口失败：' + error.message, 'warn');
    } finally {
      connection = null;
      board.connected = false; board.fresh = false; board.protocol = '';
      board.A = board.B = false; board.tilt = 0;
      setStatus(demoTimer !== null ? '自动驾驶演示' : status);
      connectButton.disabled = false;
      disconnectButton.hidden = true;
      demoButton.disabled = false;
    }
  }

  async function readPort(session) {
    const reader = session.reader;
    try {
      while (!session.closing) {
        const { value, done } = await reader.read();
        if (done || session.closing) break;
        if (value?.length) session.sensorLink.receive(value);
      }
    } finally {
      reader.releaseLock();
      session.reader = null;
    }
  }

  async function connect() {
    if (!serialAvailable || !window.HandpyWeb || connection || connectButton.disabled) return;
    if (demoTimer !== null) demo();
    firmwareHint.hidden = true;
    connectButton.disabled = demoButton.disabled = true;
    setStatus('请选择掌控板串口');
    let phase = '选择串口';
    let session;
    try {
      const port = await navigator.serial.requestPort();
      const { usbVendorId, usbProductId } = port.getInfo();
      const nativeUsb = usbVendorId === 0x303A && usbProductId === 0x1001;
      phase = '打开串口';
      setStatus('正在打开串口…');
      await port.open({ baudRate: 115200 });
      session = { port, closing: false, receivedSample: false };
      connection = session;
      disconnectButton.disabled = false;
      disconnectButton.hidden = false;
      setStatus('串口已打开，等待传感器数据…');
      if (!nativeUsb) {
        try { await port.setSignals({ dataTerminalReady: false, requestToSend: false }); } catch {}
      }
      if (session.closing) return;
      phase = '传感器连接';
      session.writer = port.writable.getWriter();
      session.sensorLink = HandpyWeb.createSensorLink({
        writer: session.writer, nativeUsb, mode: 'auto', closing: () => session.closing,
        onProgress: setStatus,
        onProtocol(name) {
          board.connected = true; board.protocol = name;
          setStatus(`实时数据 · ${name}`);
          log(`已识别 ${name}，正在读取板载传感器`, 'ok');
        },
        onSample(sample) {
          session.receivedSample = true;
          handleSample(sample);
        },
      });
      session.reader = port.readable.getReader();
      session.readTask = readPort(session);
      session.readTask.then(() => {
        if (!session.closing) {
          log('串口读取已停止，可重新连接。', 'warn');
          void disconnect(session, '串口读取已停止');
        }
      }, error => {
        if (!session.closing) {
          log('读取中断：' + error.message, 'warn');
          void disconnect(session, '串口读取已中断');
        }
      });
      await session.sensorLink.run();
    } catch (error) {
      if (session?.closing) return;
      if (phase === '选择串口' && error.name === 'NotFoundError') {
        setStatus('未选择串口');
        log('未选择串口。如果列表为空，请确认掌控板已用数据线连接，并出现在设备管理器中。', 'warn');
        return;
      }
      if (session && !session.receivedSample) {
        log(`${phase}失败：${error.message}`, 'warn');
        await disconnect(session, '已检测到掌控板，暂无传感器数据');
        firmwareHint.hidden = false;
        return;
      }
      log(`${phase}失败：${error.message}`, 'err');
      if (session) await disconnect(session, `${phase}失败`);
      else setStatus(`${phase}失败`);
    } finally {
      if (!session) connectButton.disabled = demoButton.disabled = false;
    }
  }

  // ---------- 演示：用自动驾驶生成合成读数，走同一条 handleSample 通道 ----------
  function demo() {
    if (demoTimer !== null) {
      clearInterval(demoTimer);
      demoTimer = null;
      board.demo = false; board.fresh = false;
      demoButton.textContent = '自动驾驶演示';
      setStatus(board.connected ? `实时数据 · ${board.protocol}` : '未连接（键盘模式）');
      return;
    }
    if (game.state !== 'playing') startGame();
    demoButton.textContent = '停止演示';
    setStatus('自动驾驶演示（合成数据）');
    demoTimer = setInterval(() => {
      if (game.state === 'over') startGame();
      const steer = autopilot();
      handleSample({ source: 'demo', accel: [0, steer * TILT_FULL, -1000], lightUnit: 'lx',
        buttons: { A: true, B: false }, touch: {}, ticksMs: 0 });
    }, 60);
  }

  // ---------- 事件 ----------
  const KEYMAP = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
  window.addEventListener('keydown', event => {
    if (event.code === 'Enter') { keys.enter = true; return; }
    const key = KEYMAP[event.code];
    if (key) { keys[key] = true; event.preventDefault(); }
  });
  window.addEventListener('keyup', event => {
    const key = KEYMAP[event.code];
    if (key) keys[key] = false;
  });
  canvas.addEventListener('click', () => { if (game.state !== 'playing') startGame(); });
  connectButton.addEventListener('click', connect);
  disconnectButton.addEventListener('click', () => void disconnect(connection));
  demoButton.addEventListener('click', demo);
  $('tiltDir').addEventListener('change', event => { board.invert = Number(event.target.value); });
  $('btnLevel').addEventListener('click', () => {
    if (typeof board.rawAx !== 'number') { log('请先连接掌控板并把板子放平，再点「校平」', 'warn'); return; }
    board.level = board.rawAx;
    log(`已校平：零点 ${board.rawAx} mg`, 'ok');
  });
  window.addEventListener('pagehide', () => { if (connection) void disconnect(connection); });

  // ---------- 启动 ----------
  buildTrack();
  resetCars();
  resize();
  if (!serialAvailable) {
    connectButton.disabled = true;
    log('此浏览器不支持 Web Serial，可用键盘或「自动驾驶演示」体验', 'warn');
  }
  if (!window.HandpyWeb) {
    connectButton.disabled = true;
    log('采样脚本未加载。请将 board-serial.js 放回 HTML 的同一目录。', 'err');
  } else if (serialAvailable) log('就绪：点击「连接掌控板」并选择串口，插入掌控板后会自动识别固件');
  setStatus('未连接（键盘模式）');
  requestAnimationFrame(frame);
  if (location.hash === '#demo') demo();          // 打开 index.html#demo 可直接观看自动驾驶
  // 供调试与自动化测试使用
  window.__racing = { game, board, startGame, handleSample, autopilot, PLAYER_Z,
    get cars() { return cars; }, get trackLength() { return trackLength; } };
})();
