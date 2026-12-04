# 给「已经装好的原生 OmniBox」加投屏（补丁包）

不用换镜像、不用重建 OmniBox。把本目录挂进容器，改一行 entrypoint，启动时自动：

1. 给 `/app/static/index.html` 注入投屏 loader（幂等，原文件备份为 `index.html.orig`）；
2. 照常启动 `/app/main`（OmniBox 本体，原封不动）；
3. 在 `7024` 启动投屏服务（DLNA 发现、电视直连源站优先、必要时中转 / 转封装）。

## 一、放文件

把整个 `omnibox-cast-patch` 目录放到 NAS 上，例如：

```
/volume1/docker/omnibox-cast-patch/
├── boot.mjs
├── package.json
├── src/                    # 投屏服务（零第三方依赖）
├── web/                    # 前端投屏按钮 / 样式
├── spiders/                # 内置爬虫源 + manifest.json
├── scripts/seed-spiders.py # 启动时注入爬虫
└── docker-compose.yml
```

## 二、改 compose

在原来 OmniBox 的 compose 里加两处：**挂载目录** + **entrypoint**，再补一个 `7024` 端口：

```yaml
services:
  omnibox:
    image: lampon/omnibox:v3.2.1-beta.1   # 你原来用的版本
    container_name: omnibox
    restart: unless-stopped
    ports:
      - "7023:7023"                        # 原有网页端口
      - "7024:7024"                        # 新增：投屏服务，电视要能访问
    volumes:
      - /volume1/docker/omnibox:/app/data                    # 你原来的数据目录
      - /volume1/docker/omnibox-cast-patch:/opt/cast-patch:ro # 补丁目录
    entrypoint: ["node", "/opt/cast-patch/boot.mjs"]
    environment:
      TZ: Asia/Shanghai
      CAST_PREFER_DIRECT: "1"     # 电视直连源站（默认开）
      CAST_AUTO_FALLBACK: "1"     # 直连没开播自动退回中转
```

保存 → 部署。首次启动日志里应出现：

```
[cast-patch] 已注入投屏 loader（端口 7024）-> /app/static/index.html
[cast-patch] 启动 OmniBox：/app/main（cwd=/app）
[cast-patch] 投屏服务已就绪：http://0.0.0.0:7024
```

## 三、验证

```bash
curl -s http://NAS地址:7024/health | jq '.version, .capabilities.direct'
# 期望 "1.3.0" 和 true

curl -s --compressed http://NAS地址:7023/ | grep -c omnibox-cast-loader
# 期望 2（注入的 start/end 标记）
```

打开 `http://NAS地址:7023`，进影片播放页，右上角出现「投屏」。

## 四、自己的爬虫脚本

放进数据目录即可，重启容器自动注入（详见仓库 README「加上你自己的爬虫」）：

```
/app/data/cast-spiders/<slug>/index.js   # 容器内路径
```

宿主机就是 `你的数据目录/cast-spiders/<slug>/index.js`。同名 slug 会覆盖内置源。

## 五、说明

- **升级 OmniBox**：换回官方新版本镜像即可，补丁在每次容器启动时重新注入，不依赖版本。
- **不想用了**：删掉 `entrypoint`、`/opt/cast-patch` 挂载和 `7024` 端口，重建容器即恢复原样（容器内被改的 `index.html` 随容器重建消失）。
- **只读根文件系统**：如果给容器开了 `read_only: true`，需要额外挂一个可写目录给 `/app/static`，否则注入失败（日志会提示）。
- **端口 7024 不要改宿主侧**：前端 loader 里写的就是 7024；只给局域网用，别映射到公网。
- 投屏链路：绿色「直连源站」= 电视自己去片源下载；灰色「服务端中转」= 源站有防盗链；黄色「兼容转封装」= 电视不认 HLS。
