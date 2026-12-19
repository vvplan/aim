# 安装 handpy-web 技能

解压 `handpy-web-skill.zip`，将整个 `handpy-web/` 目录放进智能体的技能目录。Codex 用户级目录通常是 `~/.codex/skills/`，DeepSeek Harness 通常是 `~/.dsh/skills/`。安装后对智能体说「用 `$handpy-web` 做一个掌控板传感器网页」。

要直接体验模板，将 `templates/minimal.html` 和 `templates/board-serial.js` 放在同一目录，用桌面 Chrome 或 Edge 打开 HTML。点击「连接掌控板」并选择浏览器列出的设备。插入掌控板后选择串口即可自动识别官方 mPython 固件和 pinpong 的 FirmataExpress 固件。具体兼容条件和采样字段见 [技能说明](SKILL.md)。

版本 `1.2.3`。
