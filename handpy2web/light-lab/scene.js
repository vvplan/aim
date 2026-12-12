(() => {
  'use strict';
  const T = window.THREE;
  const viewport = document.getElementById('scene');
  if (!T) {
    document.getElementById('scene-error').hidden = false;
    return;
  }

  let renderer;
  try {
    renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch (error) {
    document.getElementById('scene-error').hidden = false;
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.6));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  viewport.appendChild(renderer.domElement);

  const scene = new T.Scene();
  scene.background = new T.Color('#aeb5a8');
  const camera = new T.PerspectiveCamera(39, 1, 0.1, 60);
  const v = (x, y, z) => new T.Vector3(x, y, z);
  const matte = (color, options) => new T.MeshStandardMaterial({ color, roughness: 0.84, ...options });
  let seed = 9707;
  function random() {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  function texture(width, height, paint) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    paint(canvas.getContext('2d'), width, height);
    const map = new T.CanvasTexture(canvas);
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return map;
  }

  const oakMap = texture(1024, 512, (ctx, w, h) => {
    ctx.fillStyle = '#b88961';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 820; i++) {
      const y = random() * h;
      const x = random() * w;
      const length = 35 + random() * 390;
      const bend = (random() - 0.5) * 11;
      ctx.strokeStyle = random() < 0.62 ? `rgba(93,49,25,${random() * 0.2})` : `rgba(249,207,153,${random() * 0.37})`;
      ctx.lineWidth = 0.4 + random() * 2.1;
      ctx.beginPath();
      ctx.moveTo(x - length, y);
      ctx.bezierCurveTo(x, y + bend, x + 70, y - bend, x + length, y + bend);
      ctx.stroke();
    }
  });
  const plasterMap = texture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#eeeae1';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 11000; i++) {
      ctx.fillStyle = random() < 0.5 ? 'rgba(41,39,28,.06)' : 'rgba(255,255,240,.25)';
      ctx.fillRect(random() * w, random() * h, 1, 1);
    }
  });
  plasterMap.wrapS = plasterMap.wrapT = T.RepeatWrapping;
  plasterMap.repeat.set(4, 3);
  const wall = matte('#dfe1d8', { map: plasterMap });
  const trim = matte('#e2ded0');
  const wood = matte('#e4c7a8', { map: oakMap, roughness: 0.59 });
  const green = matte('#354b3e', { roughness: 0.38 });
  const brass = matte('#ac8352', { roughness: 0.36, metalness: 0.54 });

  function mesh(geometry, material, x, y, z, parent = scene) {
    const object = new T.Mesh(geometry, material);
    object.position.set(x, y, z);
    object.castShadow = true;
    object.receiveShadow = true;
    parent.add(object);
    return object;
  }
  function box(w, h, d, material, x, y, z, parent) {
    return mesh(new T.BoxGeometry(w, h, d), material, x, y, z, parent);
  }
  function cylinder(top, bottom, height, material, x, y, z, parent) {
    return mesh(new T.CylinderGeometry(top, bottom, height, 40), material, x, y, z, parent);
  }
  function rod(from, to, radius, material) {
    const center = from.clone().lerp(to, 0.5);
    const shaft = cylinder(radius, radius, from.distanceTo(to), material, ...center);
    shaft.quaternion.setFromUnitVectors(v(0, 1, 0), to.clone().sub(from).normalize());
    return shaft;
  }

  // Leave an actual opening in the wall so the window frame casts shadows into the room.
  const opening = { x: -1.2, y: 2.95, width: 3.25, height: 2.5 };
  const left = opening.x - opening.width / 2;
  const right = opening.x + opening.width / 2;
  const bottom = opening.y - opening.height / 2;
  const top = opening.y + opening.height / 2;
  box(8 + left, 6, 0.28, wall, (-8 + left) / 2, 2.5, -1.68);
  box(8 - right, 6, 0.28, wall, (right + 8) / 2, 2.5, -1.68);
  box(opening.width, top + 0.5 - opening.height, 0.28, wall, opening.x, (bottom - 0.5) / 2, -1.68);
  box(opening.width, 5.5 - top, 0.28, wall, opening.x, (top + 5.5) / 2, -1.68);
  for (const x of [left + 0.055, opening.x, right - 0.055]) {
    box(0.11, opening.height, 0.23, trim, x, opening.y, -1.57);
  }
  for (const y of [top - 0.055, opening.y - 0.2, bottom + 0.055]) {
    box(opening.width, 0.11, 0.22, trim, opening.x, y, -1.57);
  }
  box(opening.width + 0.24, 0.11, 0.52, trim, opening.x, bottom - 0.012, -1.47);
  box(16, 0.14, 16, matte('#696453'), 0, -0.08, 0);

  // The distant landscape uses two painted backgrounds behind the three-dimensional window.
  function landscape(night) {
    seed = 114;
    return texture(1200, 820, (ctx, w, h) => {
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      const palette = night ? ['#142039', '#35466b', '#788399'] : ['#87b4c9', '#c7dde0', '#f1e7ce'];
      palette.forEach((color, index) => sky.addColorStop(index / 2, color));
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);
      const skyObject = (x, y, radius, color) => {
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      };
      if (night) {
        for (let i = 0; i < 90; i++) skyObject(random() * w, random() * h * 0.65, 0.5 + random() * 1.5, '#e1e9ff');
        skyObject(752, 287, 27, '#e7ebd7');
      } else {
        for (let i = 0; i < 16; i++) {
          ctx.fillStyle = 'rgba(247,246,225,.14)';
          ctx.beginPath();
          ctx.ellipse(random() * w, 190 + random() * 160, 50 + random() * 110, 6 + random() * 15, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      seed = 148;
      const ridges = night ? ['#4b5c78', '#3e5067', '#2f4754', '#293e45'] : ['#91afb1', '#789b96', '#658778', '#4f7360'];
      ridges.forEach((color, index) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let x = 0; x <= w; x += 6) {
          const y = h * (0.56 + index * 0.096) + 24 * Math.sin(x / (100 - index * 13) + index * 2) + 9 * Math.cos(x / 36) + random() * (3 + index * 5);
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fill();
      });
    });
  }
  const daySky = mesh(new T.PlaneGeometry(6.25, 4.26), new T.MeshBasicMaterial({ map: landscape(false), toneMapped: false }), -1.38, 2.97, -2.95);
  const nightSky = mesh(daySky.geometry, new T.MeshBasicMaterial({ map: landscape(true), transparent: true, toneMapped: false, depthWrite: false }), -1.38, 2.97, -2.94);
  for (const sky of [daySky, nightSky]) sky.castShadow = sky.receiveShadow = false;
  nightSky.renderOrder = 1;

  // Desk, open notebook, pencil, cup and stacked hardbacks.
  box(5.9, 0.17, 2.15, wood, 0, 1.26, -0.19);
  box(5.68, 0.13, 0.14, wood, 0, 1.13, 0.73);
  for (const x of [-2.7, 2.7]) {
    for (const z of [-1.01, 0.67]) box(0.13, 1.2, 0.14, wood, x, 0.6, z);
  }
  const paper = matte('#e7dfca');
  const book = new T.Group();
  book.position.set(-0.37, 1.348, 0.24);
  book.rotation.y = 0.13;
  scene.add(book);
  box(1.32, 0.025, 0.87, matte('#56634f'), 0, 0.007, 0, book);
  const linedPaper = texture(384, 512, (ctx, w, h) => {
    ctx.fillStyle = '#f7f0d9';
    ctx.fillRect(0, 0, w, h);
    for (let y = 53; y < h - 26; y += 29) {
      ctx.fillStyle = '#b9bbaa';
      ctx.fillRect(27, y, w - 54, 1.5);
    }
    ctx.strokeStyle = '#738078';
    ctx.lineWidth = 2.6;
    for (const [y, length] of [[54, 170], [84, 201], [113, 128], [141, 226], [172, 155]]) {
      ctx.beginPath();
      ctx.moveTo(39, y - 4);
      for (let x = 45; x < length + 39; x += 7) ctx.lineTo(x, y - 5 + random() * 6);
      ctx.stroke();
    }
  });
  for (const side of [-1, 1]) {
    const page = box(0.64, 0.041, 0.83, [paper, paper, matte('#fff', { map: linedPaper }), paper, paper, paper], side * 0.323, 0.041, 0, book);
    page.rotation.z = side * 0.035;
  }
  rod(v(-0.13, 1.414, 0.40), v(0.32, 1.414, 0.08), 0.014, brass);
  const cup = matte('#d8ded1', { roughness: 0.25 });
  const cupProfile = [[0, 0], [0.104, 0], [0.135, 0.022], [0.163, 0.29], [0.151, 0.29], [0.123, 0.056], [0, 0.056]];
  mesh(new T.LatheGeometry(cupProfile.map(([x, y]) => new T.Vector2(x, y)), 40), cup, 0.53, 1.35, -0.59);
  cylinder(0.141, 0.137, 0.015, matte('#51351e', { roughness: 0.28 }), 0.53, 1.581, -0.59);
  mesh(new T.TorusGeometry(0.088, 0.021, 12, 30), cup, 0.703, 1.507, -0.59);

  for (const [i, color] of ['#615643', '#965c4a', '#758074'].entries()) {
    const group = new T.Group();
    group.position.set(2.09, 1.347 + i * 0.101, -0.64);
    group.rotation.y = 0.05 + i * -0.13;
    scene.add(group);
    const cover = matte(color);
    box(0.80, 0.07, 0.50, paper, 0, 0.05, 0, group);
    for (const y of [0.012, 0.091]) box(0.84, 0.018, 0.53, cover, 0, y, 0, group);
    box(0.82, 0.089, 0.027, cover, 0, 0.051, -0.25, group);
    for (let j = 0; j < 4; j++) box(0.79, 0.0018, 0.003, matte('#bdb49d'), 0, 0.026 + j * 0.014, 0.251, group);
  }

  // Ceramic planter and individually shaped leaves.
  const terra = matte('#ad7154', { roughness: 0.67 });
  cylinder(0.265, 0.19, 0.36, terra, -2.06, 1.53, -0.45);
  const rim = mesh(new T.TorusGeometry(0.248, 0.021, 10, 32), terra, -2.06, 1.711, -0.45);
  rim.rotation.x = -Math.PI / 2;
  cylinder(0.233, 0.233, 0.016, matte('#52463a'), -2.06, 1.712, -0.45);
  const stems = matte('#6d7840');
  for (let i = 0; i < 22; i++) {
    const angle = i * 2.399;
    const length = 0.14 + random() * 0.49;
    const end = v(-2.06 + Math.cos(angle) * length, 1.88 + random() * 0.66, -0.45 + Math.sin(angle) * length);
    rod(v(-2.06, 1.70, -0.45), end, 0.009, stems);
    const direction = v(Math.cos(angle), 0.25 + random() * 0.5, Math.sin(angle)).normalize();
    const size = 0.24 + random() * 0.20;
    const leaf = new T.BufferGeometry();
    leaf.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, -size * 0.27, size * 0.49, 0, 0, size * 0.51, size * 0.10, size * 0.22, size * 0.53, 0, 0, size, -size * 0.12], 3));
    leaf.setIndex([0, 2, 1, 0, 3, 2, 1, 2, 4, 2, 3, 4]);
    leaf.computeVertexNormals();
    const material = matte(new T.Color().setHSL(0.23 + random() * 0.10, 0.27 + random() * 0.19, 0.23 + random() * 0.14), { side: T.DoubleSide });
    const blade = mesh(leaf, material, ...end);
    blade.quaternion.setFromUnitVectors(v(0, 1, 0), direction);
    const vein = v(0, size * 0.82, -size * 0.012).applyQuaternion(blade.quaternion).add(end);
    rod(end, vein, 0.0026, stems);
  }

  // Wall print, built from a painted canvas and a shallow wooden frame.
  const print = texture(340, 450, (ctx, w, h) => {
    ctx.fillStyle = '#ece5d1'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#c89e69'; ctx.beginPath(); ctx.arc(212, 147, 49, 0, Math.PI * 2); ctx.fill();
    for (const [i, shade] of ['#a5a78a', '#778b76', '#535f51'].entries()) {
      ctx.fillStyle = shade;
      ctx.beginPath(); ctx.moveTo(36, 285 + i * 35);
      ctx.quadraticCurveTo(127, 125 + i * 47, 304, 250 + i * 25);
      ctx.lineTo(304, 405); ctx.lineTo(36, 405); ctx.fill();
    }
  });
  box(0.89, 1.13, 0.055, wood, 2.17, 3.36, -1.49);
  const picture = mesh(new T.PlaneGeometry(0.81, 1.05), matte('#ffffff', { map: print }), 2.17, 3.36, -1.46);
  picture.castShadow = false;

  // Articulated lamp with a hollow shade. The spotlight illuminates the desk and casts shadows.
  cylinder(0.30, 0.32, 0.075, green, 1.33, 1.388, 0.12);
  cylinder(0.09, 0.105, 0.058, brass, 1.33, 1.449, 0.12);
  const pivot = v(1.51, 2.29, 0.10);
  const shoulder = v(1.08, 2.68, 0.10);
  for (const z of [0.057, 0.138]) rod(v(1.33, 1.466, z), v(pivot.x, pivot.y, z), 0.025, green);
  rod(pivot, shoulder, 0.038, green);
  const joint = new T.SphereGeometry(0.073, 20, 12);
  for (const point of [pivot, shoulder]) mesh(joint, brass, ...point);
  const shade = new T.Group();
  shade.position.copy(shoulder);
  const direction = v(-0.48, -0.88, 0.17).normalize();
  shade.quaternion.setFromUnitVectors(v(0, 1, 0), direction);
  scene.add(shade);
  const profile = [[0.07, -0.01], [0.135, 0.02], [0.201, 0.10], [0.27, 0.21], [0.304, 0.32], [0.295, 0.327], [0.261, 0.21], [0.192, 0.10], [0.123, 0.027], [0.065, 0.005]];
  const shadeGeometry = new T.LatheGeometry(profile.map(([x, y]) => new T.Vector2(x, y)), 56);
  mesh(shadeGeometry, green, 0, 0, 0, shade);
  const lining = matte('#ede7cd', { emissive: '#ffd497', emissiveIntensity: 0 });
  const inside = new T.LatheGeometry(profile.slice(5).map(([x, y]) => new T.Vector2(x - 0.001, y)), 56);
  mesh(inside, lining, 0, 0, 0, shade);
  const bulbMaterial = matte('#f8ece0', { emissive: '#ffce8e', emissiveIntensity: 0 });
  mesh(new T.SphereGeometry(0.077, 24, 16), bulbMaterial, 0, 0.245, 0, shade);
  const lip = mesh(new T.TorusGeometry(0.300, 0.009, 10, 52), green, 0, 0.322, 0, shade);
  lip.rotation.x = Math.PI / 2;

  const task = new T.SpotLight('#ffbb72', 0, 7, 0.91, 0.65, 2);
  task.position.copy(shoulder).addScaledVector(direction, 0.35);
  task.target.position.copy(task.position).addScaledVector(direction, 1.55);
  task.castShadow = true;
  task.shadow.mapSize.set(1024, 1024);
  task.shadow.bias = -0.0003;
  task.shadow.normalBias = 0.018;
  scene.add(task, task.target);
  const bounce = new T.PointLight('#ffb16d', 0, 2.7, 2);
  bounce.position.set(0.41, 1.54, 0.47);
  scene.add(bounce);
  const ambient = new T.HemisphereLight('#edf5ff', '#b7a18b');
  const sun = new T.DirectionalLight('#ffefd2');
  sun.position.set(-4.6, 6.3, -4.4);
  sun.target.position.set(0, 0.9, 0.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1536, 1536);
  Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 0.1, far: 16 });
  sun.shadow.normalBias = 0.025;
  sun.shadow.bias = -0.00025;
  const fill = new T.DirectionalLight('#dceafa');
  fill.position.set(-0.8, 3.8, 4.6);
  scene.add(ambient, sun, sun.target, fill);

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const dayAmbient = new T.Color('#e9f3fa');
  const nightAmbient = new T.Color('#788dce');
  const dayFill = new T.Color('#eaf6fc');
  const nightFill = new T.Color('#829cfa');
  let night = 0;
  let goal = 0;
  let animation = 0;
  let lastFrame;

  function paint() {
    ambient.color.copy(dayAmbient).lerp(nightAmbient, night);
    ambient.intensity = T.MathUtils.lerp(1.45, 0.34, night);
    fill.color.copy(dayFill).lerp(nightFill, night);
    fill.intensity = T.MathUtils.lerp(1.15, 0.31, night);
    sun.intensity = T.MathUtils.lerp(3.7, 0.16, night);
    task.intensity = 39 * night;
    bounce.intensity = 0.88 * night;
    lining.emissiveIntensity = 0.72 * night;
    bulbMaterial.emissiveIntensity = 3.4 * night;
    nightSky.material.opacity = night;
    nightSky.visible = night > 0;
    renderer.render(scene, camera);
  }

  function frame(time) {
    animation = 0;
    const dt = Math.min(lastFrame == null ? 16 : time - lastFrame, 50);
    lastFrame = time;
    night = T.MathUtils.damp(night, goal, 7, dt / 1000);
    if (Math.abs(goal - night) < 0.003) night = goal;
    paint();
    if (night !== goal) animation = requestAnimationFrame(frame);
    else lastFrame = undefined;
  }

  function resize() {
    const w = viewport.clientWidth;
    const h = viewport.clientHeight;
    if (!w || !h) return;
    camera.aspect = w / h;
    const distance = Math.max(1, 1.46 / camera.aspect);
    camera.position.set(2.36 * distance, 2.1 + 1.38 * distance, 6.0 * distance);
    camera.lookAt(-0.02, 2.20, -0.34);
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    paint();
  }

  new ResizeObserver(resize).observe(viewport);
  viewport.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    document.getElementById('scene-error').hidden = false;
  }, true);
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    document.getElementById('scene-error').hidden = true;
    resize();
  });
  window.setLampScene = on => {
    goal = Number(on);
    if (reducedMotion.matches) {
      cancelAnimationFrame(animation);
      animation = 0;
      lastFrame = undefined;
      night = goal;
      paint();
    } else if (!animation && night !== goal) animation = requestAnimationFrame(frame);
  };
  resize();
})();
