/* 宣纸背景：按主题飘落花瓣（春）/ 秋叶（秋）/ 花叶混合（首页）。所有页面共用。 */
(() => {
  const canvas = document.getElementById('fx');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cls = document.body.classList;
  const theme = cls.contains('theme-spring') ? 'spring'
    : cls.contains('theme-autumn') ? 'autumn' : 'ink';
  const SETS = {
    spring: ['232,168,184', '240,192,204', '216,143,160', '156,196,154', '188,216,168'],
    autumn: ['216,168,72', '200,120,72', '176,88,56', '224,192,112', '201,162,79'],
    ink: ['232,168,184', '216,168,72', '156,196,154', '200,120,72', '200,140,160']
  };
  const COLORS = SETS[theme];
  let W = 0, H = 0, ps = [], t = 0;

  function spawn(anywhere) {
    return {
      x: Math.random() * W,
      y: anywhere ? Math.random() * H : -14,
      r: Math.random() * 4 + 3,
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - .5) * .02,
      vy: Math.random() * .45 + .22,
      sp: Math.random() * .012 + .004,
      ph: Math.random() * Math.PI * 2,
      c: COLORS[(Math.random() * COLORS.length) | 0],
      a: Math.random() * .35 + .38
    };
  }

  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.min(44, Math.round(W * H / 26000));
    ps = Array.from({ length: n }, () => spawn(true));
  }

  function frame() {
    t++;
    ctx.clearRect(0, 0, W, H);
    for (const p of ps) {
      if (!reduced) {
        p.y += p.vy;
        p.x += Math.sin(t * p.sp + p.ph) * .5 + .12;
        p.rot += p.vr;
        if (p.y > H + 16 || p.x > W + 24) Object.assign(p, spawn(false));
      }
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = `rgba(${p.c},${p.a.toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, p.r, p.r * .6, 0, 0, 7);
      ctx.fill();
      ctx.strokeStyle = 'rgba(90,70,40,.22)';
      ctx.lineWidth = .8;
      ctx.beginPath();
      ctx.moveTo(-p.r * .8, 0); ctx.lineTo(p.r * .8, 0);
      ctx.stroke();
      ctx.restore();
    }
    requestAnimationFrame(frame);
  }

  addEventListener('resize', resize);
  resize();
  frame();
})();
