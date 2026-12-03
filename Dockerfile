# ---------------------------------------------------------------------------
# OmniBox Cast —— 在官方 OmniBox 镜像上叠加「一键投屏」能力
#
#   docker build -t omnibox-cast .
#   docker run -d --init -p 7023:7023 -p 7024:7024 -v ./data:/app/data omnibox-cast
#
# 上游是闭源编译产物，这里不改它一行代码：
#   /app/main        -> 原样保留，作为后端
#   /app/static/*    -> 只在 index.html 的 </head> 前注入一段 loader
#   /opt/cast/*      -> 我们自己的投屏服务（Node，零第三方依赖）
#
# 默认基镜像锁定截至 2026-10 的最新发布 v3.2.1-beta.1（上游 3.x 仍在 beta）。
# 想回到 2.x 最后的稳定版：--build-arg BASE_IMAGE=lampon/omnibox:latest
# ---------------------------------------------------------------------------
ARG BASE_IMAGE=lampon/omnibox:v3.2.1-beta.1
FROM ${BASE_IMAGE}

ARG CAST_PORT=7024
ENV CAST_PORT=${CAST_PORT} \
    CAST_LOG_LEVEL=info \
    NODE_ENV=production

LABEL org.opencontainers.image.title="omnibox-cast" \
      org.opencontainers.image.description="OmniBox + 一键投屏（DLNA 电视 / 投影仪），电视直连源站优先" \
      org.opencontainers.image.version="1.3.1" \
      org.opencontainers.image.licenses="MIT"

COPY package.json /opt/cast/package.json
COPY src/ /opt/cast/src/
COPY web/ /opt/cast/web/
COPY scripts/ /opt/cast/scripts/
COPY spiders/ /opt/cast/spiders/

# 注入前端 loader（幂等，重复构建不会叠加），并对全部脚本做一次语法自检
RUN node /opt/cast/scripts/patch-static.mjs /app/static/index.html "${CAST_PORT}" \
 && grep -q "omnibox-cast-loader" /app/static/index.html \
 && for f in $(find /opt/cast/src /opt/cast/scripts -name '*.mjs'); do node --check "$f" || exit 1; done \
 && node --check /opt/cast/web/cast.js \
 && (if command -v python3 >/dev/null 2>&1; then python3 -c "compile(open('/opt/cast/scripts/seed-spiders.py','rb').read(), 'seed-spiders.py', 'exec')"; else echo "[build] 无 python3，内置源注入不可用"; fi) \
 && echo "[build] 前端注入完成" \
 && (ffmpeg -version >/dev/null 2>&1 && echo "[build] ffmpeg 可用，兼容模式开启" || echo "[build] 镜像内无 ffmpeg，兼容模式不可用")

WORKDIR /app
EXPOSE 7023 7024

HEALTHCHECK --interval=30s --timeout=8s --start-period=40s --retries=3 \
  CMD node -e "const p=process.env.CAST_PORT||7024;fetch('http://127.0.0.1:'+p+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["node", "/opt/cast/src/boot.mjs"]
