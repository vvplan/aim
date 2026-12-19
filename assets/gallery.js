/* ============================================================
   画廊布局：一棵大树，作品卡片如果实般挂在枝头，轻轻摇曳。
   页面通过 window.GALLERY = { accent, palette?, works: [...] } 提供数据。
   ============================================================ */
(() => {
  'use strict';
  const cfg = window.GALLERY;
  const stage = document.getElementById('stage');
  if (!cfg || !stage) return;

  const NS = 'http://www.w3.org/2000/svg';
  const works = cfg.works;
  const cards = [];
  let hovered = null;
  let timer = null;

  const PALETTE = cfg.palette || [
    cfg.accent || '#69b7ff', '#7be495', '#ff8fb1', '#ffd27a', '#b48cff', '#3ddbc4'
  ];
  /* 墨色与季节色取自页面 CSS 变量（春 / 秋 / 混季） */
  const cs = getComputedStyle(document.body);
  const V = (n, d) => (cs.getPropertyValue(n) || '').trim() || d;
  const TREE_DARK = V('--tree-dark', '#40382c');
  const TREE_INK = V('--tree-ink', '#5a4c38');
  const TREE_LIGHT = V('--tree-light', '#7a6a50');
  const TREE_DOT = V('--tree-dot', '#b3352c');
  const GROUND = V('--ground', 'rgba(150,150,90,.35)');
  const isMobile = () => innerWidth <= 760;
  const frac = x => x - Math.floor(x);
  const rand = (a, b) => a + Math.random() * (b - a);

  function svgEl(tag, attrs) {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }

  /* ---------- 果树 SVG 层 ---------- */
  const treeSvg = document.createElementNS(NS, 'svg');
  treeSvg.classList.add('tree-svg');
  treeSvg.setAttribute('aria-hidden', 'true');
  stage.appendChild(treeSvg);

  function drawTree(W, H, anchors) {
    treeSvg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    treeSvg.innerHTML = `
      <defs>
        <linearGradient id="trunkG" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stop-color="${TREE_DARK}"/>
          <stop offset=".55" stop-color="${TREE_INK}"/>
          <stop offset="1" stop-color="${TREE_LIGHT}"/>
        </linearGradient>
        <radialGradient id="groundG" cx=".5" cy=".5" r=".5">
          <stop offset="0" stop-color="${GROUND}"/>
          <stop offset="1" stop-color="${GROUND}" stop-opacity="0"/>
        </radialGradient>
        <filter id="soft" x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="9"/>
        </filter>
      </defs>`;

    /* 草地 */
    treeSvg.appendChild(svgEl('ellipse', {
      cx: W / 2, cy: H + 26, rx: W * .6, ry: 84, fill: 'url(#groundG)'
    }));

    /* 树冠光晕（柔焦彩色叶雾） */
    const haze = svgEl('g', { filter: 'url(#soft)' });
    for (let i = 0; i < 9; i++) {
      haze.appendChild(svgEl('circle', {
        cx: W * rand(.08, .92), cy: H * rand(.05, .4),
        r: rand(30, 68), fill: PALETTE[i % PALETTE.length], opacity: rand(.08, .15).toFixed(2)
      }));
    }
    treeSvg.appendChild(haze);

    const tx = W * .5;
    const trunkTop = H * .34;

    /* 树干 */
    const trunkD = `M ${tx} ${H + 30} C ${tx - W * .02} ${H * .8}, ${tx + W * .022} ${H * .58}, ${tx} ${trunkTop}`;
    treeSvg.appendChild(svgEl('path', {
      d: trunkD, stroke: 'url(#trunkG)', fill: 'none',
      'stroke-width': Math.max(20, W * .02), 'stroke-linecap': 'round'
    }));
    treeSvg.appendChild(svgEl('path', {
      d: trunkD, stroke: TREE_LIGHT, fill: 'none', opacity: .5,
      'stroke-width': Math.max(7, W * .007), 'stroke-linecap': 'round'
    }));
    /* 根系 */
    treeSvg.appendChild(svgEl('path', {
      d: `M ${tx} ${H - 4} q ${-W * .045} 16 ${-W * .085} 14`,
      stroke: TREE_DARK, 'stroke-width': 9, 'stroke-linecap': 'round', fill: 'none', opacity: .85
    }));
    treeSvg.appendChild(svgEl('path', {
      d: `M ${tx} ${H - 4} q ${W * .045} 16 ${W * .085} 14`,
      stroke: TREE_DARK, 'stroke-width': 9, 'stroke-linecap': 'round', fill: 'none', opacity: .85
    }));

    /* 叶簇：每个挂果点一簇，另加散布树冠 */
    const leaves = svgEl('g');
    const cluster = (x, y, i, alpha) => {
      const offs = [[-19, -14, 18], [17, -19, 20], [-2, -31, 16], [12, -2, 13]];
      offs.forEach(([ox, oy, r], k) => {
        leaves.appendChild(svgEl('circle', {
          cx: x + ox, cy: y + oy, r, fill: PALETTE[(i + k) % PALETTE.length], opacity: alpha
        }));
      });
      leaves.appendChild(svgEl('circle', {
        cx: x + rand(-10, 10), cy: y - rand(18, 30), r: rand(2, 3.4),
        fill: TREE_DOT, opacity: .85
      }));
    };
    anchors.forEach((a, i) => cluster(a.x, a.y, i, .38));
    for (let i = 0; i < 8; i++) {
      cluster(W * rand(.1, .9), H * rand(.08, .34), i + 3, .2);
    }
    treeSvg.appendChild(leaves);

    /* 枝条：从树干弯向每个挂果点 */
    anchors.forEach((a, i) => {
      const sy = H * (.44 + .34 * frac(i * .618 + .13));
      const sx = tx + (i % 2 ? 5 : -5);
      const dx = a.x - sx;
      const d = `M ${sx} ${sy} C ${sx + dx * .22} ${sy - H * .09}, ${a.x - dx * .18} ${a.y + H * .1}, ${a.x} ${a.y}`;
      treeSvg.appendChild(svgEl('path', {
        d, stroke: TREE_INK, 'stroke-width': 7, fill: 'none',
        'stroke-linecap': 'round', opacity: .95
      }));
      treeSvg.appendChild(svgEl('path', {
        d, stroke: TREE_LIGHT, 'stroke-width': 2.4, fill: 'none',
        'stroke-linecap': 'round', opacity: .7
      }));
    });

    /* 萤火 */
    for (let i = 0; i < 7; i++) {
      const f = svgEl('circle', {
        cx: W * rand(.06, .94), cy: H * rand(.15, .8), r: rand(1.6, 2.6),
        fill: i % 2 ? TREE_DOT : TREE_INK, class: 'firefly'
      });
      f.setAttribute('style', `animation-delay:${(-rand(0, 3.6)).toFixed(2)}s;animation-duration:${rand(2.8, 4.6).toFixed(2)}s`);
      treeSvg.appendChild(f);
    }
  }

  /* ---------- 构建果实卡片 ---------- */
  works.forEach((w, i) => {
    const el = document.createElement('article');
    el.className = 'work fruit';
    el.style.setProperty('--ac', w.accent || cfg.accent || '#69b7ff');
    el.innerHTML = `
      <div class="hang">
        <span class="stem"></span>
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
      if (isMobile()) return;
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
    setTimeout(() => el.classList.add('in'), 300 + i * 110);
  });

  /* ---------- 挂果位置 ---------- */
  function computeAnchors(W, H, n) {
    const list = [];
    const x0 = W * .05, x1 = W * .95;
    const baseW = Math.min((x1 - x0) / n * .98, 235);
    for (let i = 0; i < n; i++) {
      const t = (i + .5) / n;
      const tier = i % 2;                                  // 高低两层枝头
      list.push({
        x: x0 + (x1 - x0) * t + rand(-1, 1) * (x1 - x0) / n * .1,
        y: H * (tier ? .31 : .15) + rand(0, H * .06),
        w: Math.round(baseW * rand(.82, 1)),
        stem: Math.round(rand(24, 90)),
        tier
      });
    }
    /* 卡片底边不越过舞台 */
    list.forEach(a => {
      const h = a.w * .625 + 106;
      const overflow = a.y + a.stem + h - (H - 10);
      if (overflow > 0) a.stem = Math.max(14, a.stem - overflow);
    });
    return list;
  }

  function layout(fade) {
    if (isMobile()) return; // 小屏走 CSS 网格
    const W = stage.clientWidth, H = stage.clientHeight;
    const anchors = computeAnchors(W, H, cards.length);
    if (fade) treeSvg.style.opacity = .15;
    drawTree(W, H, anchors);
    if (fade) requestAnimationFrame(() => { treeSvg.style.opacity = 1; });

    cards.forEach((el, i) => {
      const a = anchors[i];
      el.style.left = Math.round(a.x - a.w / 2) + 'px';
      el.style.top = Math.round(a.y) + 'px';
      el.style.width = a.w + 'px';
      el.style.setProperty('--stem', a.stem + 'px');
      el.style.setProperty('--sd', rand(5.2, 8.6).toFixed(2) + 's');
      el.style.setProperty('--fd', (-rand(0, 6)).toFixed(2) + 's');
      el.style.zIndex = 10 + (a.tier ? 6 : 0) + Math.floor(rand(0, 4));
      /* 悬停放大方向：朝舞台中心生长，避免边缘裁切 */
      el.style.setProperty('--ox', a.x < W / 2 ? '24%' : '76%');
      el.style.setProperty('--oy', a.tier ? '58%' : '12%');
    });
  }

  function startTimer() {
    clearInterval(timer);
    timer = setInterval(() => {
      if (!hovered && !document.hidden) layout(true);
    }, 8000);
  }

  const btn = document.getElementById('shuffle');
  if (btn) btn.addEventListener('click', () => { layout(true); startTimer(); });

  let rt = null;
  addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => layout(false), 200); });

  layout(false);
  startTimer();
})();
