(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const limits = {
    lx: { on: 50, off: 80, max: 100000, scale: 300, label: 'lx' },
    raw: { on: 800, off: 1200, max: 4095, scale: 4095, label: 'ADC' },
  };
  const onField = $('on-level');
  const offField = $('off-level');
  const demoLevel = $('demo-level');
  const connectButton = $('connect');
  const disconnectButton = $('disconnect');
  const demoButton = $('demo');
  const protocolField = $('protocol');
  const lightFormat = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
  const serialAvailable = 'serial' in navigator && Boolean(window.BoardWeb);
  const waitForLightMs = 3500;
  let currentUnit = 'lx';
  let light = null;
  let lampOn = false;
  let simulating = false;
  let busy = false;
  let connection = null;
  let lightTimer;

  function setStatus(text, tone = 'idle') {
    $('status').textContent = text;
    $('connection').dataset.tone = tone;
  }

  function showFeedback(text = '') {
    $('feedback').textContent = text;
    $('feedback').hidden = !text;
  }

  function updateButtons() {
    connectButton.hidden = Boolean(connection);
    connectButton.disabled = busy || !serialAvailable;
    disconnectButton.hidden = !connection;
    disconnectButton.disabled = Boolean(connection?.closing);
    demoButton.disabled = busy || Boolean(connection);
    protocolField.disabled = busy || Boolean(connection);
  }

  function setLamp(on) {
    if (lampOn === on) return;
    lampOn = on;
    $('weather').dataset.night = String(on);
    $('weather').querySelector('b').textContent = on ? '夜晚' : '白天';
    $('scene-lamp').dataset.on = String(on);
    $('scene-lamp').textContent = on ? '台灯已开启' : '台灯已关闭';
    $('scene').setAttribute('aria-label', on ? '夜间的窗边书桌，台灯亮起' : '日间的窗边书桌，台灯关闭');
    window.setLampScene?.(on);
  }

  function chooseUnit(unit) {
    currentUnit = unit;
    const profile = limits[unit];
    for (const [field, key] of [[onField, 'on'], [offField, 'off']]) {
      field.max = profile.max;
      field.value = profile[key];
    }
    $('rule-unit').textContent = profile.label;
  }

  function render() {
    const profile = limits[currentUnit];
    const on = onField.valueAsNumber;
    const off = offField.valueAsNumber;
    const valid = onField.validity.valid && offField.validity.valid && Number.isFinite(on) && Number.isFinite(off) && off > on;
    for (const field of [onField, offField]) field.setAttribute('aria-invalid', String(!valid));
    $('rule-note').classList.toggle('invalid', !valid);
    $('rule-note').textContent = valid ? '两个阈值之间保持当前灯光。' : '请输入有效阈值，关灯阈值须高于开灯阈值。';
    if (valid && light !== null) {
      if (light <= on) setLamp(true);
      else if (light >= off) setLamp(false);
    }
    $('value').textContent = light === null ? '—' : lightFormat.format(light);
    $('unit').textContent = light === null ? '' : profile.label;
    const meter = $('meter');
    const scale = Math.max(profile.scale, off || 0, light ?? 0);
    const position = value => `${100 * Math.max(0, Math.min(value, scale)) / scale}%`;
    meter.dataset.ready = String(light !== null);
    meter.style.setProperty('--position', position(light ?? 0));
    meter.style.setProperty('--on', position(valid ? on : 0));
    meter.style.setProperty('--off', position(valid ? off : 0));
    meter.classList.toggle('invalid', !valid);
    if (simulating) demoLevel.max = Math.max(profile.scale, valid ? off : 0, demoLevel.valueAsNumber);
  }

  function clearReadings(source = '等待数据') {
    clearTimeout(lightTimer);
    light = null;
    $('source').textContent = source;
    setLamp(false);
    render();
  }

  function handleSample(sample) {
    const unit = sample.lightUnit === 'lx' ? 'lx' : 'raw';
    if (unit !== currentUnit && sample.lightUnit != null) chooseUnit(unit);
    const valid = Number.isFinite(sample.light) && sample.light >= 0;
    light = valid ? sample.light : null;
    if (simulating) $('source').textContent = '演示数据';
    else {
      clearTimeout(lightTimer);
      $('source').textContent = valid ? '掌控板实时数据' : '暂无光照读数';
      lightTimer = setTimeout(() => {
        light = null;
        $('source').textContent = '光照数据已中断';
        render();
      }, waitForLightMs);
    }
    render();
    window.dispatchEvent(new CustomEvent('board-web:sample', { detail: sample }));
  }

  function updateDemo() {
    const value = demoLevel.valueAsNumber;
    $('demo-value').textContent = `${value} lx`;
    handleSample({ light: value, lightUnit: 'lx', source: 'demo' });
  }

  function toggleDemo() {
    simulating = !simulating;
    $('demo-controls').hidden = !simulating;
    demoButton.setAttribute('aria-expanded', String(simulating));
    demoButton.textContent = simulating ? '停止演示' : '演示数据';
    if (simulating) {
      showFeedback();
      if (currentUnit !== 'lx') chooseUnit('lx');
      setStatus('演示模式', 'ok');
      updateDemo();
    } else {
      clearReadings();
      setStatus('未连接');
    }
  }

  async function readPort(session) {
    const reader = session.reader;
    try {
      while (!session.closing) {
        const { value, done } = await reader.read();
        if (done || session.closing) break;
        if (value?.length) session.link.receive(value);
      }
    } finally {
      reader.releaseLock();
      session.reader = null;
    }
  }

  async function disconnect(session, status = '已断开', detail = '') {
    if (!session || session.closing) return;
    session.closing = true;
    setStatus('正在断开…', 'pending');
    updateButtons();
    try {
      if (session.reader) {
        try { await session.reader.cancel(); } catch {}
        try { await session.readTask; } catch {}
      }
      if (session.writer) {
        try { await session.link?.leaveRaw(); } catch {}
        session.writer.releaseLock();
      }
      await session.port.close();
    } catch (error) {
      if (error.name !== 'InvalidStateError' && !detail) detail = `关闭串口失败。${error.message}`;
    } finally {
      connection = null;
      busy = false;
      clearReadings();
      setStatus(status, detail ? 'error' : 'idle');
      showFeedback(detail);
      updateButtons();
    }
  }

  async function connect() {
    if (!serialAvailable || busy || connection) return;
    if (simulating) toggleDemo();
    busy = true;
    updateButtons();
    showFeedback();
    setStatus('请选择串口', 'pending');
    const mode = protocolField.value;
    let phase = '选择串口';
    let session;
    try {
      const port = await navigator.serial.requestPort();
      const { usbVendorId, usbProductId } = port.getInfo();
      const nativeUsb = usbVendorId === 0x303A && usbProductId === 0x1001;
      phase = '打开串口';
      setStatus('正在打开串口…', 'pending');
      await port.open({ baudRate: 115200 });
      session = { port, closing: false };
      connection = session;
      updateButtons();
      setStatus('正在识别掌控板…', 'pending');
      clearReadings();
      if (!nativeUsb) {
        try { await port.setSignals({ dataTerminalReady: false, requestToSend: false }); } catch {}
      }
      if (session.closing) return;
      phase = '识别固件';
      session.writer = port.writable.getWriter();
      session.link = BoardWeb.createSensorLink({
        writer: session.writer, nativeUsb, mode, closing: () => session.closing,
        onProgress: text => setStatus(text, 'pending'),
        onProtocol(name) {
          setStatus('已连接 · ' + name, 'ok');
        },
        onSample: handleSample,
      });
      session.reader = port.readable.getReader();
      session.readTask = readPort(session);
      session.readTask.then(() => {
        if (!session.closing) void disconnect(session, '串口已断开', '请确认 USB 数据线已插好，再重新连接。');
      }, error => {
        if (!session.closing) void disconnect(session, '读取中断', `请检查 USB 连接后重试。${error.message}`);
      });
      await session.link.run();
    } catch (error) {
      if (session?.closing) return;
      if (phase === '选择串口' && error.name === 'NotFoundError') {
        setStatus('未选择串口');
        return;
      }
      const advice = session ? '请核对板上固件，或在连接选项中手动选择固件。' : '请关闭占用串口的 mPython 编辑器、串口工具或其他网页后重试。';
      const label = `${phase}失败`;
      if (session) await disconnect(session, label, `${error.message}。${advice}`);
      else {
        setStatus(label, 'error');
        showFeedback(`${error.message}。${advice}`);
      }
    } finally {
      if (!session) {
        busy = false;
        updateButtons();
      }
    }
  }

  onField.addEventListener('input', render);
  offField.addEventListener('input', render);
  connectButton.addEventListener('click', connect);
  disconnectButton.addEventListener('click', () => void disconnect(connection));
  demoButton.addEventListener('click', toggleDemo);
  demoLevel.addEventListener('input', updateDemo);
  $('demo-dark').addEventListener('click', () => {
    demoLevel.value = '0';
    updateDemo();
  });
  $('demo-light').addEventListener('click', () => {
    demoLevel.value = String(Math.max(220, Math.min(limits.lx.max, offField.valueAsNumber || 80)));
    updateDemo();
  });
  if (serialAvailable) navigator.serial.addEventListener('disconnect', event => {
    if (connection && (event.port ?? event.target) === connection.port) {
      void disconnect(connection, '设备已拔出', '请重新插入掌控板，再点击连接。');
    }
  });
  window.addEventListener('pagehide', () => {
    if (connection) void disconnect(connection);
  });
  if (!serialAvailable) $('device-hint').textContent = '此浏览器无法访问串口。请用桌面版 Chrome 或 Edge 连接掌控板，也可以试用演示数据。';
  chooseUnit('lx');
  updateButtons();
  render();
})();
