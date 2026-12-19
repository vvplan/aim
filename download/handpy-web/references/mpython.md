# 原厂 mPython 接入

掌控板 3.0 的原厂固件在 ESP32-S3 原生 USB Serial/JTAG 上提供 MicroPython REPL。官方 3.0 板载库为 `mpython`，网页也兼容 `mpythons` 模块名。常见原生 USB 枚举是 `303A:1001`，这个 VID/PID 可由其他 ESP 设备共享。旧款使用原厂 mPython 且开放 REPL 时，可走同一采样器，字段取决于板载库版本。

## 串口采样

1. 点连接，使用无筛选的 Web Serial 选择器，115200。先启动读循环再给板子发命令。原生 USB 的探测顺序优先 REPL，USB-UART 优先短探测 Firmata。
2. 发送回车和 `Ctrl-C`，再按 `Ctrl-A` 请求 raw REPL。分段接收 `raw REPL; CTRL-B to exit` 和 `>`。收到握手后才发送模板里的固定采样代码。
3. `Ctrl-D` 只用于提交已经发送的代码。初始化返回 `HANDPY_WEB_READY`，之后每次 `_hw_sample()` 返回带 `HANDPY_WEB_DATA` 前缀的一行 JSON。raw REPL 的 `OK` 和两个 `0x04` 分隔符区分结果与错误。等完整响应再发下一次采样，按实际耗时采样。
4. 断开时尝试 `Ctrl-C`、`Ctrl-B` 并关闭串口。采样函数在 RAM 中运行，网页不写入板上文件或固件。已有运行任务会被中断，按 RESET 可恢复设备的正常启动流程。

## 采样记录

网页事件 `handpy-web:sample` 的 `detail` 数据如下。硬件或协议没有暴露的字段为空或省略。扩展传感器和自定义固件需要独立的数据源。

| 字段 | mPython | FirmataExpress.HANDPY.2.9 |
| --- | --- | --- |
| `source`, `board` | `micropython` 和固件报告的板型 | `firmata`，没有板型字段 |
| `light`, `lightUnit` | 3.0 的 LTR-308ALS 返回 `lx`，旧 ADC 为 `raw` | `raw`，0–4095 |
| `sound` | `sound.read()` 的声音强度原始值，0–4095 | 麦克风原始值 |
| `accel` | `[x, y, z]`，`g` 转成 `mg`。实测 `accel[1]`（Y 轴）对应左右倾，`accel[0]`（X 轴）对应前后倾 | `[x, y, z]`，`mg` |
| `gyro` | `[x, y, z]`，°/s | 空 |
| `mag`, `heading` | `[x, y, z]`，mG 和罗盘角度 °，水平读角度 | 空 |
| `buttons` | `A`、`B` 当前按下状态 | `A`、`B` 当前按下状态 |
| `touch` | `P/Y/T/H/O/N` 的 `raw` 和 `pressed`，使用驱动返回状态 | 同结构，低于 50 判按下 |
| `gesture` | 固件提供 `current_gesture()` 时读取 | 手势码，见旧版协议 |
| `oledBrightness` | 空 | OLED 亮度设置 |
| `ticksMs` | MicroPython `ticks_ms()`，会回绕 | 开机计时毫秒数 |

3.0 的板载屏幕、RGB 和喇叭是输出设备。网页示例采集双麦克风系统经 `sound.read()` 暴露的强度值，音频波形、双声道 PCM 等须通过对应音频 API 单独采集。外接模块须按实际引脚和驱动接入。

## 官方资料

- [掌控板 3.0 REPL](https://mpython-esp32s3-doc.readthedocs.io/zh-cn/latest/3_examples/basics/1_repl.html)
- [掌控板 3.0 技术参数](https://mpython-esp32s3-doc.readthedocs.io/zh-cn/latest/1_hardware/1_2_Technical_parameters.html)
- [板载 mPython API](https://mpython-esp32s3-doc.readthedocs.io/zh-cn/latest/5_api/library/mPython/mpython.html)
- [原厂 3.0 板级 USB 配置](https://github.com/labplus-cn/mpython_esp32s3/blob/293be3d9aed1fa39d4bde319e5aef6f37e1fd830/port/boards/mpython_pro/mpconfigboard.h)
- [3.0 光线驱动实现](https://github.com/labplus-cn/mpython_esp32s3/blob/293be3d9aed1fa39d4bde319e5aef6f37e1fd830/port/boards/mpython_pro/modules/ltr308.py)。驱动把 `light.read()` 的结果换算成勒克斯。
