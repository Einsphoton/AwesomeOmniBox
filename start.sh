#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

NODE_VERSION="${AURORA_NODE_VERSION:-22.23.1}"
RUNTIME_DIR="$PWD/.runtime"
NODE_HOME="$RUNTIME_DIR/node"
NODE_BIN=""

version_ok() {
  "$1" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' >/dev/null 2>&1
}

if command -v node >/dev/null 2>&1 && command -v npm >/dev/null 2>&1 && version_ok "$(command -v node)"; then
  NODE_BIN="$(command -v node)"
elif [ -x "$NODE_HOME/bin/node" ] && [ -x "$NODE_HOME/bin/npm" ] && version_ok "$NODE_HOME/bin/node"; then
  NODE_BIN="$NODE_HOME/bin/node"
  export PATH="$NODE_HOME/bin:$PATH"
else
  OS="$(uname -s)"
  ARCH="$(uname -m)"
  case "$OS" in
    Darwin)
      case "$ARCH" in
        arm64) PLATFORM="darwin-arm64" ;;
        x86_64) PLATFORM="darwin-x64" ;;
        *) echo "不支持的 macOS 架构：$ARCH"; exit 1 ;;
      esac
      ;;
    Linux)
      case "$ARCH" in
        aarch64|arm64) PLATFORM="linux-arm64" ;;
        x86_64) PLATFORM="linux-x64" ;;
        *) echo "不支持的 Linux 架构：$ARCH"; exit 1 ;;
      esac
      ;;
    *)
      echo "请在 Windows 上使用 start.cmd / start.ps1。"
      exit 1
      ;;
  esac

  echo "[aurora] 未检测到 Node.js 20+，正在安装便携版 Node.js v$NODE_VERSION（无需管理员权限）..."
  mkdir -p "$RUNTIME_DIR"
  ARCHIVE="$RUNTIME_DIR/node.tar.gz"
  URL="https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-$PLATFORM.tar.gz"
  if command -v curl >/dev/null 2>&1; then
    curl -fL --retry 3 --connect-timeout 20 "$URL" -o "$ARCHIVE"
  elif command -v wget >/dev/null 2>&1; then
    wget -O "$ARCHIVE" "$URL"
  else
    echo "需要 curl 或 wget 下载 Node.js。"; exit 1
  fi
  rm -rf "$NODE_HOME"
  mkdir -p "$NODE_HOME"
  tar -xzf "$ARCHIVE" -C "$NODE_HOME" --strip-components=1
  rm -f "$ARCHIVE"
  NODE_BIN="$NODE_HOME/bin/node"
  export PATH="$NODE_HOME/bin:$PATH"
  echo "[aurora] Node.js 已安装到 $NODE_HOME"
fi

if ! version_ok "$NODE_BIN"; then
  echo "[aurora] Node.js 版本过低，需要 20+。"
  exit 1
fi

exec "$NODE_BIN" "$PWD/scripts/bootstrap.mjs" "$@"
