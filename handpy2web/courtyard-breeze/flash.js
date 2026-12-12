/* BoardFlash —— 掌控板固件检测与网页烧录（即插即用的独立模块）
 *
 * 依赖（见 tools/prepare-flash-assets.sh 生成）：
 *   <script src="assets/vendor.js"></script>    window.ESPTOOLJS（esptool-js IIFE 包）
 *   <script src="assets/firmware.js"></script>  window.FIRMWARE_IMAGES（4 个镜像的 base64）
 *
 * 用法：
 *   if (!BoardFlash.ready()) { 提示缺少资源 }
 *   const ok = await BoardFlash.probe(port);          // 能否读到传感器帧
 *   if (!ok && confirm('写入固件会覆盖板内程序，继续？'))
 *     await BoardFlash.flash(port, { onLog: log, onProgress: p => ... });
 *
 * 注意：probe() 会自行开关串口；flash() 要求串口处于关闭状态。
 */
(() => {
  'use strict';

  const BAUD = 115200;
  const CMD_ENABLE = [0xF0, 0x0D, 0x20, 0x01, 0xF7];
  const CMD_QUERY = [0xF0, 0x79, 0xF7];
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  /** 资源是否就绪（vendor.js + firmware.js 都已加载） */
  function ready() {
    return !!(window.ESPTOOLJS && window.FIRMWARE_IMAGES
      && window.ESPTOOLJS.ESPLoader && window.ESPTOOLJS.Transport);
  }

  /**
   * 探测：打开串口，发开启上报命令，看能否收到合法的 38 字节传感器帧。
   * @returns {Promise<boolean>} true = 板子里有可用的 pinpong 固件
   */
  async function probe(port, { timeout = 4000 } = {}) {
    let reader = null;
    let opened = false;
    try {
      await port.open({ baudRate: BAUD });
      opened = true;
      try { await port.setSignals({ dataTerminalReady: false, requestToSend: false }); } catch {}
      await sleep(800);   // 打开串口会拉 DTR 让板子复位，等它启动

      let buf = [];
      let found = false;
      reader = port.readable.getReader();
      const reading = (async () => {
        try {
          while (!found) {
            const { value, done } = await reader.read();
            if (done) break;
            for (const b of value) {
              buf.push(b);
              if (b === 0xF7) {
                const f = buf; buf = [];
                if (f.length === 38 && f[0] === 0xF0 && f[1] === 0x0D && f[2] === 0x0A) {
                  found = true;
                  return;
                }
              } else if (buf.length > 400) buf = [];
            }
          }
        } catch { /* 关闭串口时读循环会抛错，忽略 */ }
      })();

      const writer = port.writable.getWriter();
      try {
        for (let i = 0; i < 4 && !found; i++) {
          if (i === 0) { await writer.write(new Uint8Array(CMD_QUERY)); await sleep(150); }
          await writer.write(new Uint8Array(CMD_ENABLE));
          const deadline = Date.now() + Math.min(900, timeout);
          while (Date.now() < deadline && !found) await sleep(50);
        }
      } finally { try { writer.releaseLock(); } catch {} }

      await Promise.race([reading.catch(() => {}), sleep(1500)]);   // 等读循环退出、释放锁
      return found;
    } catch (e) {
      return false;
    } finally {
      try { await reader?.cancel(); } catch {}
      if (opened) {
        // close() 可能因锁未释放失败：重试并以 readable/writable 为 null 判定
        for (let i = 0; i < 12 && (port.readable || port.writable); i++) {
          try { await port.close(); } catch {}
          await sleep(200);
        }
      }
    }
  }

  /**
   * 烧录 pinpong 固件（调用方必须先拿到用户确认）。
   * @param {SerialPort} port  串口必须是关闭状态
   * @param {{onLog?:Function, onProgress?:Function}} opts
   * @returns {Promise<{chip:string}>}
   */
  async function flash(port, { onLog = () => {}, onProgress = () => {} } = {}) {
    if (!ready()) throw new Error('缺少 vendor.js 或 firmware.js，请先运行 tools/prepare-flash-assets.sh');

    const { ESPLoader, Transport } = window.ESPTOOLJS;
    const transport = new Transport(port, true);
    const loader = new ESPLoader({
      transport,
      baudrate: BAUD,
      terminal: {
        clean() {},
        writeLine(d) { const t = String(d).trim(); if (t && !t.startsWith('Debug:')) onLog(t); },
        write(d) { const t = String(d).trim(); if (t && !t.startsWith('Debug:')) onLog(t); },
      },
    });

    onLog('进入下载模式并识别芯片…');
    const chip = await loader.main();     // 首次同步偶发失败会自动重试
    onLog('芯片：' + chip);

    const decode = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const order = ['bootloader', 'partitions', 'boot_app0', 'app'];
    const fileArray = order.map(k => ({
      data: decode(window.FIRMWARE_IMAGES[k].b64),
      address: window.FIRMWARE_IMAGES[k].address,
    }));

    onLog('写入 4 个镜像（约 17 秒，请勿拔线）…');
    await loader.writeFlash({
      fileArray,
      flashMode: 'dio',
      flashFreq: '80m',
      flashSize: 'detect',      // 实测自动检测 8MB，不要写死
      eraseAll: false,
      compress: true,
      reportProgress: (i, written, total) => {
        onProgress(Math.round(written / total * 100));
      },
    });

    onLog('写入完成，复位板子…');
    try { await loader.after('hard_reset'); } catch {}
    try { await transport.disconnect(); } catch {}
    await sleep(1500);            // 等重新枚举
    return { chip };
  }

  window.BoardFlash = { ready, probe, flash };
})();
