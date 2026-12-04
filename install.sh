#!/bin/sh
# ---------------------------------------------------------------------------
# OmniBox 投屏一键安装脚本
#
#   在仓库目录里跑：   sudo sh install.sh --up
#   或者远程一行：     curl -fsSL https://raw.githubusercontent.com/Einsphoton/AwesomeOmniBox/main/install.sh | sudo sh -s -- --up
#
# 做的事：
#   1. 检查 Docker / Compose；
#   2. 拉取官方 OmniBox 镜像，国内源优先（失败自动换下一个），本地已有就跳过；
#   3. 下载/复制补丁文件到安装目录；
#   4. 生成 docker-compose.yml（数据目录、端口、直连优先都配好）；
#   5. 加 --up 直接部署并等待健康检查。
#
# 常用参数：
#   --dir DIR        安装目录（默认：有 /volume1/docker 时用它，否则 ./omnibox-cast）
#   --data DIR       数据目录（默认：$DIR/data；已有 OmniBox 数据就指向它）
#   --port N         OmniBox 网页端口（默认 7023；投屏端口固定 7024，不要改）
#   --image IMAGE    上游镜像（默认 lampon/omnibox:v3.2.1-beta.1）
#   --no-pull        跳过拉取（本地已有镜像）
#   --offline FILE   从 docker save 出来的 tar.gz 导入镜像（全程不联网）
#   --up             生成后立即 docker compose up -d
#   --force          端口/容器被占用时也继续
#   -h, --help       看帮助
# ---------------------------------------------------------------------------
set -eu

REPO="Einsphoton/AwesomeOmniBox"
BRANCH="main"
DEFAULT_IMAGE="lampon/omnibox:v3.2.1-beta.1"
# 截至 2026-10 的官方镜像 digest，用来校验镜像源没有给错内容
DEFAULT_DIGEST="sha256:5cd75ed86222f07256efdeb48e214d6fd7a78c0935e3dd2d6cb33343ebfde1dd"
# 补丁包固定到 tag：jsDelivr 的 @main 有缓存，可能发旧包导致 sha 对不上
PATCH_REF="v1.3.4"
MIRRORS="docker.1ms.run dockerproxy.net docker.m.daocloud.io"

DIR=""
DATA=""
IMAGE="$DEFAULT_IMAGE"
DIGEST="$DEFAULT_DIGEST"
WEB_PORT=7023
CAST_PORT=7024
DO_PULL=1
DO_UP=0
OFFLINE=""
FORCE=0

die() { echo "✗ $*" >&2; exit 1; }
info() { echo "• $*"; }
ok() { echo "✓ $*"; }

usage() {
  cat <<'USAGE'
OmniBox 投屏一键安装脚本

  sudo sh install.sh --up

参数：
  --dir DIR        安装目录（默认 /volume1/docker/omnibox-cast 或 ./omnibox-cast）
  --data DIR       数据目录（默认 $DIR/data；已有 OmniBox 数据就指向它）
  --port N         OmniBox 网页端口（默认 7023；投屏端口固定 7024）
  --image IMAGE    上游镜像（默认 lampon/omnibox:v3.2.1-beta.1）
  --no-pull        跳过拉取（本地已有镜像）
  --offline FILE   从 docker save 的 tar.gz 导入镜像（全程不联网）
  --up             生成后立即 docker compose up -d
  --force          端口被占用时也继续
  -h, --help       显示本帮助
USAGE
}

while [ $# -gt 0 ]; do
  case "$1" in
    --dir) DIR="${2:-}"; shift 2 ;;
    --data) DATA="${2:-}"; shift 2 ;;
    --port) WEB_PORT="${2:-}"; shift 2 ;;
    --image) IMAGE="${2:-}"; DIGEST=""; shift 2 ;;
    --no-pull) DO_PULL=0; shift ;;
    --offline) OFFLINE="${2:-}"; DO_PULL=0; shift 2 ;;
    --up) DO_UP=1; shift ;;
    --force) FORCE=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "未知参数：$1（--help 看用法）" ;;
  esac
done

[ -n "$IMAGE" ] || die "镜像名不能为空"
[ -n "$WEB_PORT" ] || die "端口不能为空"
[ "$CAST_PORT" = "7024" ] || die "投屏端口固定 7024（前端写死了），不要改"

# ---------------------------------------------------------------- 环境检查
command -v docker >/dev/null 2>&1 || die "没找到 docker，请先在 NAS 应用中心安装 Docker"
docker info >/dev/null 2>&1 || die "连不上 Docker（没启动，或当前用户没权限；试试 sudo sh install.sh ...）"

if docker compose version >/dev/null 2>&1; then
  COMPOSE="docker compose"
elif command -v docker-compose >/dev/null 2>&1; then
  COMPOSE="docker-compose"
else
  die "没找到 docker compose / docker-compose"
fi

# ---------------------------------------------------------------- 目录
if [ -z "$DIR" ]; then
  if [ -d /volume1/docker ]; then
    DIR=/volume1/docker/omnibox-cast
  else
    DIR="$(pwd)/omnibox-cast"
  fi
fi
[ -n "$DATA" ] || DATA="$DIR/data"
mkdir -p "$DIR" "$DATA" || die "创建目录失败：$DIR / $DATA"
DIR=$(cd "$DIR" && pwd)
DATA=$(cd "$DATA" && pwd)
PATCH_DIR="$DIR/omnibox-cast-patch"

info "安装目录：$DIR"
info "数据目录：$DATA"
info "镜像：$IMAGE"

# ---------------------------------------------------------------- 端口占用
busy_ports=""
for p in "$WEB_PORT" "$CAST_PORT"; do
  if docker ps --format '{{.Ports}}' 2>/dev/null | grep -q ":$p->"; then
    busy_ports="$busy_ports $p"
  fi
done
if [ -n "$busy_ports" ] && [ "$FORCE" -ne 1 ]; then
  echo "✗ 端口被占用：$busy_ports"
  echo "  已有容器在用。先停掉旧容器（例如 docker stop omnibox），"
  echo "  或者加 --force 继续（部署时 compose 会报冲突）。"
  exit 1
fi

# ---------------------------------------------------------------- 镜像
tag_of() { printf '%s' "${IMAGE##*:}"; }
repo_of() { printf '%s' "${IMAGE%:*}"; }

image_exists() { docker image inspect "$IMAGE" >/dev/null 2>&1; }

# 校验镜像 digest 和官方一致（防止镜像源给错内容）
verify_digest() {
  [ -n "$DIGEST" ] || return 0
  got=$(docker image inspect "$1" --format '{{range .RepoDigests}}{{println .}}{{end}}' 2>/dev/null | head -n1)
  case "$got" in
    *"$DIGEST"*) return 0 ;;
  esac
  echo "✗ 镜像 digest 不一致：$got（期望包含 $DIGEST）" >&2
  return 1
}

retry_pull() {
  ref="$1"
  if command -v timeout >/dev/null 2>&1; then
    timeout 1200 docker pull "$ref" && return 0
    return 1
  fi
  docker pull "$ref"
}

if [ -n "$OFFLINE" ]; then
  [ -f "$OFFLINE" ] || die "离线包不存在：$OFFLINE"
  info "导入离线镜像：$OFFLINE（不联网）"
  docker load -i "$OFFLINE" || die "docker load 失败"
  # 兼容官方名、1ms 源名、脚本导出的 omnibox-offline 名
  for cand in "omnibox-offline:$(tag_of)" "$IMAGE" "$(repo_of):$(tag_of)"; do
    if docker image inspect "$cand" >/dev/null 2>&1 && ! image_exists; then
      docker tag "$cand" "$IMAGE" && ok "已标记为 $IMAGE"
    fi
  done
  image_exists || die "导入后没有找到 $IMAGE，请手动 docker tag <镜像> $IMAGE"
elif [ "$DO_PULL" -eq 1 ] && ! image_exists; then
  pulled=0
  for m in $MIRRORS; do
    ref="$m/$(repo_of):$(tag_of)"
    info "尝试国内源：$ref"
    if retry_pull "$ref"; then
      if ! verify_digest "$ref"; then
        die "镜像源返回的内容和官方不一致，已停止。可换一个源或手动拉取官方镜像"
      fi
      docker tag "$ref" "$IMAGE"
      pulled=1
      ok "拉取成功（来源：$m，digest 已校验）"
      break
    fi
    info "该源失败，换下一个"
  done
  if [ "$pulled" -eq 0 ]; then
    info "改试官方源：$IMAGE"
    if retry_pull "$IMAGE"; then
      verify_digest "$IMAGE" || die "官方镜像 digest 校验失败"
      pulled=1
    fi
  fi
  [ "$pulled" -eq 1 ] || die "镜像拉取失败。可以换网络重试，或用 --offline 导入离线包"
else
  image_exists && ok "本地已有镜像，跳过拉取" || info "跳过拉取（--no-pull）"
fi

# ---------------------------------------------------------------- 补丁文件
SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
TMP=""
cleanup() { [ -n "$TMP" ] && rm -rf "$TMP"; }
trap cleanup EXIT INT TERM
TMP=$(mktemp -d 2>/dev/null || mktemp -d -t obx)

download() {
  _url="$1"; _out="$2"
  rm -f "$_out"
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL --retry 2 -m 300 -o "$_out" "$_url"
  elif command -v wget >/dev/null 2>&1; then
    wget -q -T 120 -O "$_out" "$_url"
  else
    return 1
  fi
}

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print $1}'
  else
    echo ""
  fi
}

# 从源码目录组装补丁（在仓库里运行、或整仓 tarball 兜底时用）
prepare_from_dir() {
  _src="$1"
  [ -f "$_src/src/server.mjs" ] || die "源码不完整：$_src"
  rm -rf "$PATCH_DIR"
  mkdir -p "$PATCH_DIR"
  cp -R "$_src/src" "$PATCH_DIR/src"
  cp -R "$_src/web" "$PATCH_DIR/web"
  cp "$_src/package.json" "$PATCH_DIR/package.json"
  cp "$_src/scripts/patch/boot.mjs" "$PATCH_DIR/boot.mjs"
  [ -f "$_src/scripts/patch/README.md" ] && cp "$_src/scripts/patch/README.md" "$PATCH_DIR/README.md"
  return 0
}

# 1) 仓库目录里直接跑：用本地源码
if [ -f "$SCRIPT_DIR/src/server.mjs" ] && [ -f "$SCRIPT_DIR/scripts/patch/boot.mjs" ]; then
  info "使用当前目录的源码：$SCRIPT_DIR"
  prepare_from_dir "$SCRIPT_DIR"
  ok "补丁已就位：$PATCH_DIR"
else
  # 2) 下载预打包补丁（只有 50KB，国内 CDN 优先）
  done_patch=0
  for base in "https://cdn.jsdelivr.net/gh/$REPO@$PATCH_REF" "https://raw.githubusercontent.com/$REPO/$PATCH_REF"; do
    url="$base/patch/omnibox-cast-patch.tar.gz"
    info "下载补丁包：$url"
    if download "$url" "$TMP/patch.tgz"; then
      if download "$url.sha256" "$TMP/patch.sha256" 2>/dev/null; then
        expect=$(awk '{print $1}' "$TMP/patch.sha256")
        actual=$(sha256_of "$TMP/patch.tgz")
        if [ -n "$actual" ] && [ "$expect" != "$actual" ]; then
          info "该源补丁包 sha256 不匹配（可能是 CDN 缓存），换下一个源"
          continue
        fi
        [ -n "$actual" ] && ok "补丁包校验通过"
      fi
      rm -rf "$PATCH_DIR"
      mkdir -p "$PATCH_DIR"
      tar -xzf "$TMP/patch.tgz" -C "$PATCH_DIR" --strip-components=1 || die "解压补丁失败"
      [ -f "$PATCH_DIR/boot.mjs" ] || die "补丁包内容不完整（缺 boot.mjs）"
      done_patch=1
      ok "补丁已下载：$PATCH_DIR"
      break
    fi
  done

  # 3) 兜底：下载整个仓库源码
  if [ "$done_patch" -eq 0 ]; then
    url="https://codeload.github.com/$REPO/tar.gz/refs/heads/$BRANCH"
    info "补丁包下载失败，改下载仓库源码：$url"
    download "$url" "$TMP/repo.tgz" || die "下载失败，请检查网络；也可在仓库目录里运行本脚本"
    tar -xzf "$TMP/repo.tgz" -C "$TMP" || die "解压失败"
    found=$(find "$TMP" -maxdepth 2 -name src -type d | head -n1 || true)
    SRC=""
    [ -n "$found" ] && SRC=$(dirname "$found")
    [ -n "$SRC" ] && [ -f "$SRC/src/server.mjs" ] || die "下载的仓库里没找到 src/server.mjs"
    prepare_from_dir "$SRC"
    ok "补丁已就位：$PATCH_DIR"
  fi
fi

# ---------------------------------------------------------------- compose
cat > "$DIR/docker-compose.yml" <<EOF
services:
  omnibox:
    image: $IMAGE
    # 镜像只用本地这份，部署时不联网校验，避免网络差时卡住
    pull_policy: never
    container_name: omnibox
    restart: unless-stopped
    init: true
    ports:
      - "$WEB_PORT:7023"
      - "$CAST_PORT:7024"
    environment:
      TZ: Asia/Shanghai
      # 电视直连源站（服务端不转发流量）
      CAST_PREFER_DIRECT: "1"
      # 直连没开播时自动退回中转
      CAST_AUTO_FALLBACK: "1"
    volumes:
      - $DATA:/app/data
      - $PATCH_DIR:/opt/cast-patch:ro
    entrypoint: ["node", "/opt/cast-patch/boot.mjs"]
EOF
ok "compose 已生成：$DIR/docker-compose.yml"

# ---------------------------------------------------------------- 部署
if [ "$DO_UP" -eq 1 ]; then
  info "部署中：$COMPOSE up -d"
  ( cd "$DIR" && $COMPOSE up -d ) || die "部署失败，看上面的报错"

  info "等待服务就绪…"
  i=0
  while [ "$i" -lt 60 ]; do
    if command -v curl >/dev/null 2>&1; then
      code=$(curl -s -o /dev/null -m 2 -w '%{http_code}' "http://127.0.0.1:$CAST_PORT/health" 2>/dev/null || true)
    else
      code=200
    fi
    [ "$code" = "200" ] && break
    i=$((i + 1))
    sleep 2
  done
  if [ "$code" = "200" ]; then
    ok "投屏服务已就绪"
  else
    echo "⚠ 投屏服务还没响应，稍等一会儿执行："
    echo "   docker logs -f omnibox"
    echo "   curl -s http://127.0.0.1:$CAST_PORT/health"
  fi

  ip=$(ip route get 1 2>/dev/null | awk '{print $7; exit}' || true)
  [ -n "$ip" ] || ip=$(hostname -I 2>/dev/null | awk '{print $1}' || true)
  [ -n "$ip" ] || ip="NAS地址"
  echo
  echo "打开：http://$ip:$WEB_PORT"
  echo "投屏服务：http://$ip:$CAST_PORT/health"
else
  echo
  echo "下一步："
  echo "  cd \"$DIR\" && $COMPOSE up -d"
  echo "  或者重新执行：sh install.sh --dir \"$DIR\" --no-pull --up"
fi

echo
echo "说明："
echo "  • 投屏端口固定 7024（前端写死），只给局域网用，别映射到公网"
echo "  • 升级 OmniBox：改 --image 重新跑一次，或 docker compose pull（需要能访问源）"
echo "  • 自定义爬虫：放到 $DATA/cast-spiders/<名字>/index.js，重启容器自动注入"
echo "  • 卸载投屏：删掉 compose 里的 entrypoint 和 /opt/cast-patch 挂载，重建容器"
