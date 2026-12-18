# Aurora Hub API

Base URL：`http://host:8080`。所有响应统一为：

```json
{ "ok": true, "data": {} }
{ "ok": false, "error": { "code": "bad_request", "message": "..." } }
```

## 健康与设置

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 版本、引擎、片源数、运行时长 |
| GET | `/api/ping` | 纯文本 `aurora` |
| GET | `/api/settings` | 公开设置（站点名、播放偏好） |
| PATCH | `/api/settings` | 修改 `siteName/tagline/imageProxy/ambientLight/autoUpdateSources/playback` |
| GET | `/api/stats` | 数据目录、缓存文件数、运行时 |

## 片源

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/sources` | 全部片源 |
| POST | `/api/sources/import` | `{ repo, paths[] }` 或 `{ url, name?, group? }` |
| PATCH | `/api/sources/:id` | `enabled/indexs/order/env/name/group` |
| DELETE | `/api/sources/:id` | 删除（内置源不可删） |
| POST | `/api/sources/:id/probe` | 执行 `home`，返回耗时/数量/日志 |
| POST | `/api/sources/:id/refresh` | 从 `scriptUrl` 更新脚本 |
| POST | `/api/sources/update` | `{ force?: boolean }` 批量检查并更新脚本（含内置源） |
| POST | `/api/sources/reorder` | `{ ids: [] }` |
| POST | `/api/catalog/scan` | `{ repo, force? }` 扫描仓库，返回脚本列表 |

示例：

```bash
curl -X POST http://127.0.0.1:8080/api/sources/import \
  -H 'content-type: application/json' \
  -d '{"repo":"Silent1566/OmniBox-Spider","paths":["影视/采集/4KMP.js"]}'
```

## 内容

| 方法 | 路径 | 参数 |
|---|---|---|
| GET | `/api/home` | `refresh=1`，可选 `source=id` 只看单源，`progressive=1` 返回已有片源并通过 `pending` 指示后台刷新 |
| GET | `/api/category` | `source, categoryId, page, filters`（filters 为 JSON 字符串） |
| GET | `/api/detail` | `source, id` |
| GET | `/api/rating` | `source, id`，匹配后返回 `rating: { score, doubanId }`，缺失时为 `null` |
| GET | `/api/search` | `q`；传 `source` 时只搜该源 |
| POST | `/api/play` | `{ source, playId, flag? }` |

`/api/play` 返回：

```json
{
  "sourceId": "sp_xxx",
  "play": {
    "urls": [{ "name": "HLS", "url": "https://.../index.m3u8" }],
    "url": "https://.../index.m3u8",
    "header": { "Referer": "https://..." },
    "parse": 0
  },
  "elapsedMs": 320
}
```

## 投屏

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/cast/targets` | 在线的极光影视接收器和局域网发现的 DLNA 设备。使用 `?refresh=1` 重新发现。 |
| POST | `/api/cast/register` | 电视注册：`{deviceId,name,ip,port,platform}`，15 秒一次心跳 |
| POST | `/api/cast/unregister` | `{deviceId}` |
| POST | `/api/cast/send` | `{targetId,url,headers,title,episode,poster,position,hls}` |

`/api/cast/send` 接受接收端可访问的 HTTP(S) 媒体地址。极光影视接收器支持传入原始请求头，由电视端的 ExoPlayer 拉流。DLNA 通过 AVTransport 发送媒体地址和播放命令，发送端可以使用 Hub 的媒体代理保留片源所需的请求头。位置以秒为单位，DLNA 接收器需要支持 Seek 才能从指定位置播放。

## 片库

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/history` | 观看记录（最多 300 条） |
| POST | `/api/history` | 覆盖同 key 的进度 |
| DELETE | `/api/history` | 清空 |
| GET | `/api/favorites` | 收藏 |
| POST | `/api/favorites` | 切换收藏，返回 `{ favorited }` |

## 代理

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/proxy?url=&h=` | 媒体代理；`h` 是 header JSON 的 base64url |
| GET | `/api/image?url=&referer=` | 图片代理 |

HLS 播放列表会被递归重写，分片/密钥/字幕都经过同一代理。

## 内部接口

`POST /api/internal/history` 供脚本 SDK 回写历史；设置 `AURORA_INTERNAL_TOKEN` 后会校验 `x-aurora-token`。
