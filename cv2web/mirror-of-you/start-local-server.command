#!/bin/bash
# 「镜子里的另一个你」本地服务器启动脚本
# 双击即可启动，然后浏览器访问 http://127.0.0.1:8787
DIR="$(cd "$(dirname "$0")" && pwd)"
PORT=8787
if lsof -i :$PORT -sTCP:LISTEN >/dev/null 2>&1; then
  echo "本地服务器已在运行：http://127.0.0.1:$PORT"
else
  nohup python3 -m http.server $PORT --bind 127.0.0.1 --directory "$DIR" > "$DIR/.server.log" 2>&1 &
  sleep 1
  echo "本地服务器已启动：http://127.0.0.1:$PORT"
fi
open "http://127.0.0.1:$PORT"