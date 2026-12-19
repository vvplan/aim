---
name: handpy-web
description: 这是一个软硬结合的交互网页制作技能，为掌控板（handpy）设计，提供掌控板和网页交互的编程模板，支持掌控板 1.0、2.0 和 3.0。建议使用掌控板的官方固件（在线刷固件地址 https://online.mpython.cn/ ），同时支持 pinpong 库固件，即 FirmataExpress。插入掌控板后，选择串口即可自动识别。相关作品和插件支持地址 https://github.com/vvplan/ 和 https://aim.quickform.cc/ 。适用于课堂实验、虚拟掌控板、实时图表和串口连接故障排查。
metadata:
  version: 1.2.3
  updated: 2026-12-07
  requires: 桌面 Chrome 或 Edge（Web Serial）
---

# 掌控板互动网页

## 功能简介

这是一个软硬结合的交互网页制作技能，为掌控板（handpy）设计，提供了掌控板和网页交互的编程模板，支持掌控板 1.0、2.0 和 3.0。建议使用掌控板的官方固件（[在线刷固件地址](https://online.mpython.cn/)），同时支持 pinpong 库固件，即 FirmataExpress。

插入掌控板后，选择串口即可自动识别。

相关作品和插件支持地址：

- <https://github.com/vvplan/>
- <https://aim.quickform.cc/>

## 快速开始

从 `templates/` 复制 `minimal.html` 和 `board-serial.js` 到交付目录，可将 HTML 改名为 `index.html`。两个文件同目录，用桌面 Chrome/Edge 打开本地文件或 HTTPS 页面，点击「连接掌控板」，在浏览器选择 USB 串口。官方固件与 pinpong 的 FirmataExpress 固件都可通过 USB 自动识别，并使用各自的传感器接口。用「演示数据」测试界面。

## 连接与兼容性

- 在点击事件里调用无筛选的 `navigator.serial.requestPort()`。Windows 的 `USB JTAG/serial debug unit (COM…)` 是常见的 ESP 原生 USB 设备名。`303A:1001` 只用于调整探测顺序，实际以 REPL 握手或兼容数据帧为准。串口按 115200 打开，关闭占用端口的编辑器、串口助手或旧网页。
- **官方固件 mPython（推荐）**。掌控板 3.0 走 USB Serial/JTAG REPL。网页通过 `Ctrl-C` 暂停板上正在运行的程序，在 raw REPL 内临时加载采样函数。每次只执行一次采样，断开时退出 raw REPL。页面提前说明这会中断当前程序。整个流程在内存中完成，复位会重新启动板上原程序。实现、传感器单位和兼容范围见 [mPython 接入](references/mpython.md)。
- **pinpong 库固件 FirmataExpress**。在读循环启动后等板子启动，再查询并重发上报命令，匹配 38 字节帧后才显示实时数据。完整字段见 [Firmata 协议](references/protocol.md)。
- **串口已打开但收不到可用的传感器数据**。固件不兼容是常见原因。生成的网页应显示可点击的官方更新入口，包括没有收到字节、收到日志但解析不出数据、REPL 没有返回可用读数等情况。更新时按实际板型选择固件，完成后回到原网页重连。 [mPython 在线平台](https://online.mpython.cn/) · [验证与排查](references/verification.md)

## 用读数驱动页面

复用模板的 `handleSample(sample)` 或监听 `handpy-web:sample`，从事件 `detail` 取值。零是有效读数，字段缺失或为 `null` 时显示 `—`。3.0 的数字光照可用 `lx`，旧 ADC 按原始值显示。加速度统一为 `mg`，可用于平滑倾斜 3D 模型。实测掌控板的轴向对应是 `accel[1]`（Y 轴）为左右倾、`accel[0]`（X 轴）为前后倾，与传感器坐标轴的直觉相反，映射时不要用反；左右倾取负号才是与画面一致的方向。用协议实际提供的触摸状态，Firmata 才使用原始值 `<50` 的规则。完整字段、空值和单位见 [采样记录](references/mpython.md#采样记录)。

## 验证

验证首次选择设备、协议识别、模拟输入、真机实时读数和断开后重连。用遮光、按 A/B、触摸、倾斜和转动板子核对面板。用「演示数据」或模拟串口验证时，区分模拟结果和实机结果。没有数据时根据日志判断是打开失败、传输超时还是协议不符。见 [验证与排查](references/verification.md)。

## 改造成新页面时

把模板改造成游戏、图表等新页面时，按 [改造检查清单](templates/README.md#改造页面时必须保留的部分) 逐项保留：状态栏随连接过程更新、显示实时读数、固件不兼容提示、读数中断回到空挡、断开时释放串口。交付前用真机或模拟串口走一遍连接流程，确认状态栏从"正在识别…"变为"实时数据"。
