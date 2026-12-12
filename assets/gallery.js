/* ============================================================
   画廊布局：作品卡片随机大小叠放，定时变换，悬停放大。
   页面通过 window.GALLERY = { accent, works: [...] } 提供数据。
   ============================================================ */
(() => {
  'use strict';
  const cfg = window.GALLERY;
  const stage = document.getElementById('stage');
  if (!cfg || !stage) return;

  const works = cfg.works;
  const cards = [];
  let hovered = null;
  let timer = null;

  /* ---------- 构建卡片 ---------- */
  works.forEach((w, i) => {
    const el = document.createElement('article');
    el.className = 'work';
    el.style.setProperty('--ac', w.accent || cfg.accent || '#69b7ff');
    el.innerHTML = `
      <div class="work-float">
        <a class="work-inner" href="${w.href}" title="打开：${w.title}">
          <div class="thumb">
            <span class="kind">${w.kind}</span>
            <img src="${w.thumb}" alt="${w.title} 预览" loading="lazy">
            <div class="thumb-fallback">${w.emoji || '✦'}</div>
          </div>
          <div class="meta">
            <h3>${w.title}</h3>
            <div class="en">${w.en}</div>
            <div class="tags">${w.tags.map(t => `<span>${t}</span>`).join('')}</div>
          </div>
          <span class="go">打开作品
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M7 17L17 7M9 7h8v8"/></svg>
          </span>
        </a>
      </div>`;
    const img = el.querySelector('img');
    img.addEventListener('error', () => img.closest('.thumb').classList.add('noimg'));
    if (img.complete && img.naturalWidth === 0) img.closest('.thumb').classList.add('noimg');

    el.addEventListener('pointerenter', () => {
      if (innerWidth <= 760) return;
      hovered = el;
      el.classList.add('hovered');
      stage.classList.add('dimmed');
    });
    el.addEventListener('pointerleave', () => {
      if (hovered === el) hovered = null;
      el.classList.remove('hovered');
      if (!hovered) stage.classList.remove('dimmed');
    });
    stage.appendChild(el);
    cards.push(el);
    setTimeout(() => el.classList.add('in'), 120 + i * 90);
  });

  /* ---------- 随机布局 ---------- */
  function layout() {
    if (innerWidth <= 760) return; // 小屏走 CSS 网格
    const W = stage.clientWidth, H = stage.clientHeight;
    const n = cards.length;
    const cols = n <= 3 ? n : (n <= 6 ? 3 : 4);
    const rows = Math.ceil(n / cols);
    const cellW = W / cols, cellH = H / rows;
    const baseW = Math.min(cellW * .84, 350);

    cards.forEach((el, i) => {
      const col = i % cols, row = Math.floor(i / cols);
      const scale = .76 + Math.random() * .52;           // 随机大小 0.76–1.28
      const w = Math.round(baseW * scale);
      const h = w * .625 + 104;                          // 缩略图 16:10 + 文字区
      const cx = cellW * (col + .5) + (Math.random() - .5) * cellW * .34;
      const cy = cellH * (row + .5) + (Math.random() - .5) * cellH * .3;
      let left = cx - w / 2, top = cy - h / 2;
      left = Math.max(-w * .1, Math.min(W - w * .9, left));
      top = Math.max(-6, Math.min(H - h * .92, top));

      // 放大方向朝向画面中心，避免边缘卡片放大后被裁切
      el.style.setProperty('--ox', cx < W / 2 ? '18%' : '82%');
      el.style.setProperty('--oy', cy < H / 2 ? '18%' : '82%');
      el.style.left = Math.round(left) + 'px';
      el.style.top = Math.round(top) + 'px';
      el.style.width = w + 'px';
      el.style.zIndex = 10 + Math.floor(Math.random() * 20);
      el.style.setProperty('--fd', (Math.random() * -7).toFixed(2) + 's');
    });
  }

  function startTimer() {
    clearInterval(timer);
    timer = setInterval(() => {
      if (!hovered && !document.hidden) layout();
    }, 8000);
  }

  const btn = document.getElementById('shuffle');
  if (btn) btn.addEventListener('click', () => { layout(); startTimer(); });

  let rt = null;
  addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(layout, 200); });

  layout();
  startTimer();
})();