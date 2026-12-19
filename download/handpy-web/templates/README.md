# 模板用法

把 `minimal.html` 与 `board-serial.js` 一起复制到项目目录。可以将 HTML 改名为 `index.html`，用桌面 Chrome 或 Edge 打开。点击「连接掌控板」，选择设备的 COM 口。默认自动识别，排查时可手选「mPython 官方固件」或「FirmataExpress」。没有设备时用「演示数据」预览。

串口打开后未收到可用传感器数据时，保留模板中的固件提示和官方更新链接。 [mPython 在线平台](https://online.mpython.cn/)

`minimal.html` 负责界面与串口生命周期，`board-serial.js` 负责协议和采样。可在 `handleSample()` 里用读数更新图表、实验数据或虚拟设备，也可以追加事件监听。

```js
window.addEventListener('handpy-web:sample', ({ detail: sample }) => {
  if (sample.light != null) chart.addPoint(sample.light, sample.lightUnit);
});
```

`sample.source` 可用来识别 `demo`、`micropython` 和 `firmata`。字段和单位见 [采样记录](../references/mpython.md#采样记录)。制作离线页面时继续用普通 `<script>` 引入本地脚本。

## 改造页面时必须保留的部分

重写连接代码或换成游戏、图表等新页面时，下面几项容易漏掉，漏掉后表现为"能连上但看起来没识别"或"出错没有提示"：

1. **状态栏要随连接过程更新**。把 `onProgress` 接到页面的状态文字上；识别成功后会依次出现"正在识别 mPython 固件…"和"实时数据 · 固件名"。状态栏一直停在"正在识别…"，通常是页面没有更新状态，而不是识别失败。
2. **页面要显示实时读数**。至少显示一项原始读数（如加速度、按键状态），用来区分"没有收到数据"和"收到了但映射不对"。
3. **固件不兼容提示**。串口打开但收不到数据时，显示可点击的 [mPython 在线平台](https://online.mpython.cn/) 链接，见上文。
4. **数据中断要回到空挡**。超过约 1.5 秒没有新读数时，把按键和倾斜清零，避免页面按最后一次读数一直动作。
5. **断开时释放串口**。沿用模板的断开顺序：取消读取、退出 raw REPL、释放写入锁、关闭串口。
