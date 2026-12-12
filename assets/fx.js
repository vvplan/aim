/* 星空背景：缓慢漂移 + 闪烁 + 偶发流星。所有页面共用。 */
(() => {
  const canvas = document.getElementById('fx');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W = 0, H = 0, stars = [], meteors = [];

  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.min(190, Math.round(W * H / 9000));
    stars = Array.from({ length: n }, () => ({
      x: Math.random() * W, y: Math.random() * H,
      r: Math.random() * 1.3 + .3,
      a: Math.random() * .6 + .2,
      tw: Math.random() * Math.PI * 2,
      ts: Math.random() * .02 + .004,
      vx: -(Math.random() * .05 + .01), vy: Math.random() * .02 + .004
    }));
  }

  function spawnMeteor() {
    meteors.push({
      x: Math.random() * W * .8 + W * .1, y: Math.random() * H * .3,
      vx: -(Math.random() * 5 + 4), vy: Math.random() * 2.4 + 1.6,
      life: 1, len: Math.random() * 70 + 50
    });
  }

  function frame() {
    ctx.clearRect(0, 0, W, H);
    for (const s of stars) {
      s.tw += s.ts;
      if (!reduced) { s.x += s.vx; s.y += s.vy; }
      if (s.x < -3) s.x = W + 3; if (s.y > H + 3) s.y = -3;
      const a = s.a * (.6 + .4 * Math.sin(s.tw));
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 7);
      ctx.fillStyle = `rgba(200,220,255,${a.toFixed(3)})`; ctx.fill();
    }
    if (!reduced) {
      if (Math.random() < .004 && meteors.length < 2) spawnMeteor();
      for (let i = meteors.length - 1; i >= 0; i--) {
        const m = meteors[i];
        m.x += m.vx; m.y += m.vy; m.life -= .014;
        if (m.life <= 0 || m.x < -120 || m.y > H + 120) { meteors.splice(i, 1); continue; }
        const g = ctx.createLinearGradient(m.x, m.y, m.x - m.vx * m.len / 6, m.y - m.vy * m.len / 6);
        g.addColorStop(0, `rgba(220,235,255,${(.85 * m.life).toFixed(3)})`);
        g.addColorStop(1, 'rgba(220,235,255,0)');
        ctx.strokeStyle = g; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(m.x, m.y);
        ctx.lineTo(m.x - m.vx * m.len / 6, m.y - m.vy * m.len / 6); ctx.stroke();
      }
    }
    requestAnimationFrame(frame);
  }

  addEventListener('resize', resize);
  resize();
  frame();
})();