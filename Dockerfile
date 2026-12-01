# ---------------------------------------------------------------------------
# OmniBox Cast —— 在官方 OmniBox 镜像上叠加「一键投屏」能力
#
#   docker build -t omnibox-cast .
#   docker run -d -p 7023:7023 -p 7024:7024 -v ./data:/app/data omnibox-cast
#
# 上游是闭源编译产物，这里不改它一行代码：
#   /app/main        -> 原样保留，作为后端
#   /app/static/*    -> 只在 index.html 末尾注入一段 loader
#   /opt/cast/*      -> 我们自己的投屏服务（Node，零第三方依赖）
# ---------------------------------------------------------------------------
ARG BASE_IMAGE=lampon/omnibox:latest
FROM ${BASE_IMAGE}

ARG CAST_PORT=7024
ENV CAST_PORT=${CAST_PORT} \
    CAST_LOG_LEVEL=info \
    NODE_ENV=production

LABEL org.opencontainers.image.title="omnibox-cast" \
      org.opencontainers.image.description="OmniBox + 一键投屏（DLNA 电视 / 投影仪）" \
      org.opencontainers.image.source="https://github.com/your-name/omnibox-cast" \
      org.opencontainers.image.licenses="MIT"

COPY package.json /opt/cast/package.json
COPY src/ /opt/cast/src/
COPY web/ /opt/cast/web/
COPY scripts/ /opt/cast/scripts/

# 注入前端 loader（幂等，重复构建不会叠加），并做一次语法自检
RUN node /opt/cast/scripts/patch-static.mjs /app/static/index.html "${CAST_PORT}" \
 && grep -q "omnibox-cast-loader" /app/static/index.html \
 && node --check /opt/cast/src/server.mjs \
 && node --check /opt/cast/src/boot.mjs \
 && node --check /opt/cast/web/cast.js \
 && echo "[build] 前端注入完成" \
 && (ffmpeg -version >/dev/null 2>&1 && echo "[build] ffmpeg 可用，兼容模式开启" || echo "[build] 镜像内无 ffmpeg，兼容模式不可用")

WORKDIR /app
EXPOSE 7023 7024

HEALTHCHECK --interval=30s --timeout=8s --start-period=40s --retries=3 \
  CMD node -e "const p=process.env.CAST_PORT||7024;fetch('http://127.0.0.1:'+p+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["node", "/opt/cast/src/boot.mjs"]
