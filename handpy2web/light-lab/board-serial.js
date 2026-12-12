/* board-web transport and sensor adapters. Load as a classic script for file://. */
(() => {
  'use strict';
  const encoder = new TextEncoder();
  const touchKeys = ['P', 'Y', 'T', 'H', 'O', 'N'];
  const rawPrompt = 'raw REPL; CTRL-B to exit';
  const wifiRetryLog = /\bwifi:\s*(?:Reconnecting .+? \(attempt \d+\s*\/\s*\d+\)|No more AP to connect, wait for next scan)/i;
  const report = Uint8Array.of(0xf0, 0x0d, 0x20, 0x01, 0xf7);
  const query = Uint8Array.of(0xf0, 0x79, 0xf7);
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

  // Fixed MicroPython code. It keeps functions in RAM and takes one sample per request.
  const sampler = `import sys as _bw_sys, os as _bw_os, time as _bw_time
try:
 import json as _bw_json
except ImportError:
 import ujson as _bw_json
try:
 import mpython as _bw_board
except ImportError:
 import mpythons as _bw_board
_bw_name = getattr(_bw_sys.implementation, '_machine', '') or _bw_os.uname().machine
_bw_light = getattr(_bw_board, 'light', None)
_bw_lux = 'ltr_308' in type(_bw_light).__name__.lower() or 'mpython pro' in _bw_name.lower()
def _bw_call(obj, name):
 try:
  return getattr(obj, name)()
 except Exception:
  return None
def _bw_get(obj, name):
 return _bw_call(getattr(_bw_board, obj, None), name)
def _bw_num(value, scale=1):
 if isinstance(value, (int, float)) and -1e9 < value < 1e9:
  return round(value * scale, 3)
 return None
def _bw_xyz(obj, scale=1):
 values = [_bw_num(_bw_get(obj, 'get_' + axis), scale) for axis in 'xyz']
 return values if None not in values else None
def _bw_pressed(value):
 return None if value is None else bool(value)
def _bw_sample():
 light = _bw_num(_bw_get('light', 'read'))
 touch = {}
 for key in 'PYTHON':
  pad = getattr(_bw_board, 'touchpad_' + key.lower(), None) or getattr(_bw_board, 'touchPad_' + key, None)
  raw = _bw_num(_bw_call(pad, 'read'))
  pressed = _bw_pressed(_bw_call(pad, 'is_pressed'))
  if raw is not None or pressed is not None:
   touch[key] = {'raw': raw, 'pressed': pressed}
 gesture = _bw_get('accelerometer', 'current_gesture')
 if not isinstance(gesture, (int, str)):
  gesture = None
 data = {'light': light if light is not None and light >= 0 else None,
  'lightUnit': 'lx' if _bw_lux else 'raw', 'sound': _bw_num(_bw_get('sound', 'read')),
  'accel': _bw_xyz('accelerometer', 1000), 'gyro': _bw_xyz('gyroscope'), 'mag': _bw_xyz('magnetic'),
  'heading': _bw_num(_bw_get('magnetic', 'get_heading')), 'gesture': gesture,
  'buttons': {'A': _bw_pressed(_bw_get('button_a', 'is_pressed')), 'B': _bw_pressed(_bw_get('button_b', 'is_pressed'))},
  'touch': touch, 'ticksMs': _bw_time.ticks_ms()}
 print('BOARD_WEB_DATA ' + _bw_json.dumps(data))
print('BOARD_WEB_READY ' + _bw_name)
`;

  function firmataSample(frame) {
    const u7 = i => frame[i] + frame[i + 1] * 128;
    const signed = i => (frame[i] ? -1 : 1) * u7(i + 1);
    return {
      source: 'firmata', light: u7(20), lightUnit: 'raw', sound: u7(18),
      accel: [signed(22), signed(25), signed(28)], gestureEncoding: 'firmata',
      buttons: { A: !!frame[3], B: !!frame[4] }, gesture: frame[17],
      touch: Object.fromEntries(touchKeys.map((key, i) => {
        const raw = u7(5 + i * 2);
        return [key, { raw, pressed: raw < 50 }];
      })),
      oledBrightness: frame[31], ticksMs: frame.slice(32, 37).reduce((total, value, i) => total + value * 128 ** i, 0),
    };
  }

  function createSensorLink({ writer, nativeUsb, mode, onSample, onProtocol, onProgress, closing }) {
    const decoder = new TextDecoder();
    let input = '';
    let frame = [];
    let protocol = null;
    let rawRequested = false;
    let bytesReceived = 0;
    let allowFirmata = false;
    let sawWifiRetryLog = false;

    function receive(bytes) {
      bytesReceived += bytes.length;
      if (protocol !== 'firmata') {
        input = (input + decoder.decode(bytes, { stream: true })).slice(-8192);
        sawWifiRetryLog ||= wifiRetryLog.test(input);
      }
      if (!allowFirmata || protocol === 'micropython') return;
      for (const byte of bytes) {
        if (byte === 0xf0) frame = [byte];
        else if (frame.length) frame.push(byte);
        if (byte === 0xf7 || frame.length > 38) {
          if (frame.length === 38 && frame[1] === 0x0d && frame[2] === 0x0a && byte === 0xf7) {
            if (!protocol) {
              protocol = 'firmata';
              onProtocol('FirmataExpress');
            }
            onSample(firmataSample(frame));
          }
          frame = [];
        }
      }
    }

    async function until(read, timeout) {
      const deadline = performance.now() + timeout;
      while (!closing() && performance.now() < deadline) {
        const value = read();
        if (value) return value;
        await sleep(25);
      }
      return null;
    }

    async function write(bytes) {
      if (closing()) return;
      // USB drivers can leave an OUT transfer pending. Bound the wait so the UI can release the port.
      let timeout;
      try {
        await Promise.race([writer.write(bytes), new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error('USB 串口写入超时')), 1800);
        })]);
      } finally {
        clearTimeout(timeout);
      }
    }

    async function enterRaw() {
      onProgress('正在识别 mPython 固件…');
      for (let attempt = 0; attempt < 2 && !closing(); attempt++) {
        rawRequested = true;
        input = '';
        await write(Uint8Array.of(13, 3, 3));
        await sleep(100);
        await write(Uint8Array.of(1));
        const ready = await until(() => input.includes(rawPrompt) && />\s*$/.test(input), 950);
        if (ready) return true;
      }
      return false;
    }

    async function execute(source, timeout) {
      input = '';
      const bytes = encoder.encode(source);
      for (let offset = 0; offset < bytes.length && !closing(); offset += 48) {
        await write(bytes.subarray(offset, offset + 48));
        if (offset + 48 < bytes.length) await sleep(8);
      }
      if (closing()) return '';
      await write(Uint8Array.of(4));
      const result = await until(() => {
        const end = input.indexOf('\x04>');
        return end < 0 ? null : { text: input.slice(0, end) };
      }, timeout);
      if (closing()) return '';
      if (!result) throw new Error('MicroPython 未在规定时间内返回采样结果');
      const [out, stderr] = result.text.split('\x04');
      if (!out.startsWith('OK') || stderr?.trim()) {
        const detail = stderr?.trim().split(/\r?\n/).pop();
        throw new Error(detail || 'MicroPython 返回了意外的响应');
      }
      return out.slice(2);
    }

    async function micropython() {
      const setup = await execute(sampler, 4500);
      if (closing()) return;
      const board = setup.match(/^BOARD_WEB_READY (.+)$/m)?.[1]?.trim();
      if (!board) throw new Error('MicroPython 未确认板载 mPython 接口');
      while (!closing()) {
        const result = await execute('_bw_sample()\r\n', 2500);
        if (closing()) return;
        const line = result.match(/^BOARD_WEB_DATA (.+)$/m)?.[1];
        if (!line) throw new Error('MicroPython 未返回传感器记录');
        const sample = JSON.parse(line);
        if (sample.light == null && sample.sound == null && !sample.accel && !sample.gyro &&
            !sample.mag && !Object.keys(sample.touch).length &&
            sample.buttons.A == null && sample.buttons.B == null) {
          throw new Error('mPython 已响应，但当前固件没有返回可用的板载传感器读数');
        }
        if (!protocol) {
          protocol = 'micropython';
          onProtocol('mPython · ' + board);
        }
        onSample({ ...sample, source: 'micropython', board });
        await sleep(90);
      }
    }

    async function firmata(attempts) {
      allowFirmata = true;
      onProgress('正在识别 FirmataExpress…');
      await write(query);
      await sleep(150);
      for (let i = 0; i < attempts && !protocol && !closing(); i++) {
        await write(report);
        await until(() => protocol, 550);
        // A normal MicroPython prompt gives an early indication on external USB adapters.
        if (mode === 'auto' && />>>|MicroPython/.test(input)) break;
      }
      allowFirmata = protocol === 'firmata';
      return allowFirmata;
    }

    async function run() {
      await sleep(800);
      if (closing()) return;
      const pythonFirst = mode === 'micropython' || (mode === 'auto' && nativeUsb);
      if (pythonFirst && await enterRaw()) return micropython();
      if (mode !== 'micropython' && await firmata(pythonFirst ? 6 : mode === 'firmata' ? 8 : 3)) return;
      if (!pythonFirst && mode === 'auto' && await enterRaw()) return micropython();
      if (!pythonFirst && mode === 'auto' && await firmata(4)) return;
      if (closing()) return;
      if (sawWifiRetryLog) {
        const error = new Error(`串口已打开，收到 ${bytesReceived} 字节，其中包含 Wi-Fi 重试日志。未识别到传感器协议，设备可能正在运行小智或其他应用固件。`);
        error.code = 'WIFI_APP_LOG';
        throw error;
      }
      const printable = input.replace(/[^\x20-\x7e\r\n]/g, '').trim().slice(-120);
      throw new Error(bytesReceived
        ? `收到 ${bytesReceived} 字节，但未找到兼容的传感器协议${printable ? `（最近响应：${printable}）` : ''}`
        : '收到 0 字节，请核对 USB 串口、板上固件或重新插拔后再连接');
    }

    async function leaveRaw() {
      if (!rawRequested || protocol === 'firmata') return;
      rawRequested = false;
      // Cancel any incomplete input, then leave raw REPL. No empty Ctrl-D or reset.
      let timeout;
      try {
        await Promise.race([writer.write(Uint8Array.of(3, 2)), new Promise(resolve => {
          timeout = setTimeout(resolve, 300);
        })]);
      } finally { clearTimeout(timeout); }
    }

    return { receive, run, leaveRaw };
  }

  window.BoardWeb = { createSensorLink };
})();
