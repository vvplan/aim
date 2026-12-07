/* BoardLink —— 掌控板交互网页的核心组件
 *
 * 一句话：connect() 负责把板子接好并持续吐数据；连上了却读不到数据时，
 * 自动询问是否写入 pinpong 固件，写完整好再连回来。
 *
 * 依赖（都是 classic script，file:// 可用）：
 *   board-link.js          本文件
 *   flash.js    (可选)     检测/烧录模块；没有它则只能读数据、不能烧
 *   vendor.js   (可选)     esptool-js IIFE 包，flash.js 需要
 *   firmware.js (可选)     固件 base64，flash.js 需要
 *
 * 用法：
 *   const link = await BoardLink.connect({
 *     onFrame: f => { console.log(f.light, f.ax, f.buttons.a); },
 *     onStatus: (s, info) => setStatus(s, info),
 *     onLog: (msg, kind) => log(msg, kind),
 *   });
 *   // link.disconnect() 主动断开；link.flash() 手动烧录
 */
(() => {
  'use strict';

  const BAUD = 115200;
  const CMD_ENABLE = [0xF0, 0x0D, 0x20, 0x01, 0xF7];   // 开启板载传感器上报
  const CMD_QUERY  = [0xF0, 0x79, 0xF7];               // 查询固件版本
  const FW_NAME = 'FirmataExpress';
  const NO_DATA_MS = 6000;      // 超过这个时间没有帧 → 判定固件不可用
  const FILTERS = [
    { usbVendorId: 0x10C4 },    // CP210x
    { usbVendorId: 0x1A86 },    // CH34x / CH9102
    { usbVendorId: 0x0403 },    // FTDI
  ];

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const noop = () => {};

  // ---------------- 帧解析 ----------------
  /** 把 38 字节原始帧解析成字段对象；传入非传感器帧返回 null */
  function decode(frame) {
    if (frame.length !== 38 || frame[0] !== 0xF0 || frame[1] !== 0x0D || frame[2] !== 0x0A) return null;
    const d = i => frame[2 + i];
    const u7 = i => (d(i) & 0x7f) | ((d(i + 1) & 0x7f) << 7);
    const s7 = (sign, i) => (d(sign) ? -1 : 1) * u7(i);

    return {
      light: u7(18),                                        // 0-4095
      mic: u7(16),
      gesture: d(15),
      touch: { P: u7(3), Y: u7(5), T: u7(7), H: u7(9), O: u7(11), N: u7(13) },
      buttons: { a: d(1) === 1, b: d(2) === 1 },
      ax: s7(20, 21), ay: s7(23, 24), az: s7(26, 27),       // mg
      brightness: d(29) & 0x7f,
      millis: (d(30) & 0x7f) | ((d(31) & 0x7f) << 7) | ((d(32) & 0x7f) << 14)
            | ((d(33) & 0x7f) << 21) | ((d(34) & 0x7f) << 28),
      percent: +(u7(18) * 100 / 4095).toFixed(1),
    };
  }

  function describePort(port) {
    try {
      const { usbVendorId: v, usbProductId: p } = port.getInfo();
      const name = v === 0x10c4 ? 'CP210x' : v === 0x1a86 ? 'CH34x/CH9102' : v === 0x0403 ? 'FTDI' : 'USB 串口';
      return `${name}（VID 0x${(v ?? 0).toString(16)} PID 0x${(p ?? 0).toString(16)}）`;
    } catch { return '串口'; }
  }

  // ---------------- 串口工具 ----------------
  async function pickPort() {
    const granted = await navigator.serial.getPorts();
    if (granted.length === 1) return { port: granted[0], reused: true };
    return { port: await navigator.serial.requestPort({ filters: FILTERS }), reused: false };
  }

  /** close() 常因 reader 锁未释放被拒绝：重试并以 readable/writable 为 null 判定 */
  async function closePortFully(port, tries = 12) {
    for (let i = 0; i < tries && (port.readable || port.writable); i++) {
      try { await port.close(); } catch {}
      await sleep(200);
    }
    return !port.readable && !port.writable;
  }

  // ---------------- 主流程 ----------------
  async function connect(options = {}) {
    const {
      onFrame = noop, onLog = noop, onStatus = noop, onVersion = noop,
      confirmFlash = defaultConfirm, autoPrompt = true,
      noDataMs = NO_DATA_MS,
    } = options;

    if (!('serial' in navigator)) {
      onLog('当前浏览器不支持 Web Serial，请用桌面版 Chrome / Edge', 'err');
      onStatus('unsupported');
      throw new Error('Web Serial unsupported');
    }

    const state = {
      port: null, reader: null, readLoop: null, writer: null,
      reading: false, gotData: false, flushing: false,
      bytesIn: 0, frames: 0, version: null, busy: false,
    };
    let noDataTimer = null;

    const link = {
      get port() { return state.port; },
      get version() { return state.version; },
      get frames() { return state.frames; },
      disconnect,
      flash: manualFlash,
      write,
    };

    // 返回给页面的状态值：connecting / ready / no-data / flashing / reconnecting / error
    function status(name, info) { onStatus(name, info || {}); }

    async function startReading() {
      state.reader = state.port.readable.getReader();
      state.readLoop = (async () => {
        let buf = [];
        try {
          while (state.reading) {
            const { value, done } = await state.reader.read();
            if (done) break;
            state.bytesIn += value.length;
            for (const b of value) {
              buf.push(b);
              if (b === 0xF7) {
                const f = buf; buf = [];
                if (f.length >= 4 && f[0] === 0xF0 && f[1] === 0x79) {
                  state.version = { major: f[2], minor: f[3], text: `${f[2]}.${f[3]}` };
                  onVersion({ ...state.version, name: FW_NAME });
                } else {
                  const parsed = decode(f);
                  if (parsed) {
                    state.frames += 1;
                    if (!state.gotData) {
                      state.gotData = true;
                      status('ready', { port: describePort(state.port) });
                    }
                    onFrame(parsed);
                  }
                }
              } else if (buf.length > 400) buf = [];
            }
          }
        } catch { /* 关闭端口时读循环会抛错，忽略 */ }
        finally { try { state.reader.releaseLock(); } catch {} }
      })();
    }

    async function startCommands() {
      state.writer = state.port.writable.getWriter();
      try {
        for (let i = 0; i < 8 && state.reading && !state.gotData; i++) {
          await sleep(i === 0 ? 800 : 600);          // 首轮等板子从 DTR 复位中启动
          if (!state.reading || state.gotData) break;
          if (i === 0) { await state.writer.write(new Uint8Array(CMD_QUERY)); await sleep(150); }
          await state.writer.write(new Uint8Array(CMD_ENABLE));
        }
      } finally { try { state.writer.releaseLock(); } catch {} }
      state.writer = null;
    }

    async function openAndStart(port) {
      state.port = port;
      status('connecting', { port: describePort(port) });
      await port.open({ baudRate: BAUD });
      // 打开串口会拉 DTR 让板子复位；取消并等它启动
      try { await port.setSignals({ dataTerminalReady: false, requestToSend: false }); } catch {}
      state.reading = true;
      state.gotData = false;
      state.bytesIn = 0;

      await startReading();

      // 计时从打开算起，不受后面命令重试耗时影响
      clearTimeout(noDataTimer);
      noDataTimer = setTimeout(() => onNoData(), noDataMs);

      await startCommands();
    }

    async function teardown() {
      state.reading = false;
      clearTimeout(noDataTimer);
      try { await state.reader?.cancel(); } catch {}
      if (state.readLoop) {
        try { await Promise.race([state.readLoop, sleep(2000)]); } catch {}
      }
      state.readLoop = null;
      state.reader = null;
      if (state.port) await closePortFully(state.port);
      state.port = null;
    }

    async function disconnect(silent = true) {
      await teardown();
      if (!silent) onLog('已断开串口');
      status('idle');
    }

    // 连上了但读不到数据
    async function onNoData() {
      if (state.gotData || !state.reading || state.busy) return;
      const portLabel = describePort(state.port);
      status('no-data', { port: portLabel, bytes: state.bytesIn });
      onLog(state.bytesIn === 0
        ? '6 秒内没有收到任何字节：板子里可能不是 pinpong 固件（例如 mPython 程序）'
        : `收到 ${state.bytesIn} 字节但解析不出传感器帧，固件可能不是 pinpong 固件`, 'warn');

      if (!autoPrompt) return;
      if (!window.BoardFlash || !window.BoardFlash.ready()) {
        onLog('缺少烧录资源（vendor.js / firmware.js / flash.js），可用 tools/prepare-flash-assets.sh 生成', 'warn');
        return;
      }
      const yes = await confirmFlash({ port: portLabel, name: FW_NAME });
      if (!yes) { onLog('已跳过写入固件', 'warn'); status('no-data', { port: portLabel, skipped: true }); return; }
      await doFlash();
    }

    async function doFlash() {
      if (state.busy) return;
      state.busy = true;
      const port = state.port;
      try {
        status('flashing', { name: FW_NAME });
        await teardown();                          // 必须先真正释放端口
        if (port.readable || port.writable) {
          const freed = await closePortFully(port);
          if (!freed) throw new Error('串口仍被占用，请刷新页面后重试');
        }
        await window.BoardFlash.flash(port, {
          onLog: msg => onLog(msg),
          onProgress: pct => status('flashing', { name: FW_NAME, progress: pct }),
        });
        onLog('固件写入完成', 'ok');

        // 重新连回来（板子重新枚举需要时间）
        status('reconnecting', {});
        let target = null;
        for (let i = 0; i < 4 && !target; i++) {
          const ports = await navigator.serial.getPorts();
          target = ports.find(p => p === port) || ports[0] || null;
          if (!target) await sleep(800);
        }
        if (!target) { onLog('请手动点击连接重新选择串口', 'warn'); status('idle'); return; }

        for (let i = 0; i < 3; i++) {
          try { await openAndStart(target); onLog('已重新连接掌控板', 'ok'); return; }
          catch (e) { await sleep(1200); }
        }
        throw new Error('写入后重连失败，请刷新页面');
      } catch (e) {
        onLog('写入固件失败：' + (e.message || e), 'err');
        status('error', { message: e.message || String(e) });
      } finally {
        state.busy = false;
      }
    }

    async function manualFlash() {
      if (!state.port) { onLog('请先连接掌控板', 'warn'); return false; }
      const yes = await confirmFlash({ port: describePort(state.port), name: FW_NAME, manual: true });
      if (!yes) return false;
      await doFlash();
      return true;
    }

    /** 可选：向板子发原始字节（例如 OLED 指令） */
    async function write(bytes) {
      if (!state.port || !state.port.writable) return false;
      try {
        const w = state.port.writable.getWriter();
        try { await w.write(new Uint8Array(bytes)); } finally { w.releaseLock(); }
        return true;
      } catch { return false; }
    }

    // 起步
    const { port, reused } = await pickPort();
    if (reused) onLog('使用上次授权的串口');
    await openAndStart(port);
    return link;
  }

  function defaultConfirm(info) {
    const where = info.manual ? '重新写入' : '写入';
    return Promise.resolve(window.confirm(
      `检测到 ${info.port}，但没有读到掌控板的数据。\n\n` +
      `是否${where} pinpong 固件（${FW_NAME}）？\n` +
      `写入会覆盖板子里的现有程序，约需 1 分钟，请勿拔线。`
    ));
  }

  window.BoardLink = { connect, decode, FW_NAME };
})();
