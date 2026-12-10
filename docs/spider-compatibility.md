# OmniBox 脚本兼容层

Aurora 的兼容目标不是“逐行复刻闭源实现”，而是让公开约定的脚本**无需修改**即可运行。

## 脚本形态

```js
// @name 示例采集
// @version 1.0.0
// @indexs 1
// @push 0
// @dependencies cheerio

const OmniBox = require("omnibox_sdk");
const runner = require("spider_runner");
const cheerio = require("cheerio");

module.exports = { home, category, detail, search, play };
runner.run(module.exports);
```

- `omnibox_sdk` 由运行时通过 `NODE_PATH` / vm `require` 注入。
- `runner.run()` 读取宿主发来的请求，调用同名 handler，并把结果写回 stdout。
- 脚本不需要关心 stdin/stdout 协议。

## Handler 契约

| 方法 | 入参 | 返回 |
|---|---|---|
| `home` | `{}` | `{ class, list, filters?, banner? }` |
| `category` | `{ categoryId, page, filters? }` | `{ page, pagecount, total, list }` |
| `detail` | `{ videoId }` | `{ list: [DetailVod] }` |
| `search` | `{ keyword, page?, quick? }` | `{ page, pagecount, total, list }` |
| `play` | `{ playId, flag? }` | `{ urls, flag?, header?, parse?, danmaku? }` |

`context` 会注入 `{ sourceId, from, baseURL?, headers? }`。Aurora 的 Web/Phone/TV 当前都传 `from: "web"`，以保持脚本行为一致。

## 注释属性

只解析脚本前 60 行：

- `@name` / `@author` / `@description`
- `@version`
- `@downloadURL`
- `@indexs 0|1`
- `@push 0|1`
- `@dependencies a,b`

`@indexs 1` 是聚合搜索的唯一条件；在设置里也有同名开关，可覆盖。

## SDK 支持矩阵

| 能力 | 状态 | 说明 |
|---|---|---|
| `request(url, options)` | ✅ | fetch + 代理 + gzip/brotli + charset + timeout；返回 `statusCode/status/headers/body/data` |
| `log(level, msg)` | ✅ | 写入 stderr，Hub 收集为调试日志 |
| `getEnv` | ✅ | 片源环境变量优先 |
| `getCache/setCache/deleteCache` | ✅ | 文件缓存，支持 TTL |
| `getSourceFavoriteTags` | ✅ | 基于本地收藏 |
| `getSourceCategoryData` | ✅ | history/favorite/follow/标签 |
| `getDriveInfoByShareURL` | ✅ | 识别 quark/uc/aliyun/115/baidu/tianyi/xunlei/mobile |
| `getDriveShareInfo` | 🟡 | 基础信息，不含真实 token |
| `getDriveFileList` | 🟡 | 安全空结构；完整 Pan Provider 未内置 |
| `getDriveVideoPlayInfo` | 🟡 | 安全空结构 |
| `sniffVideo` | 🟡 | 页面内正则嗅探 m3u8/mp4 |
| `processScraping/getScrapeMetadata` | ⚪ | 空实现，避免脚本崩溃 |
| `getDanmakuByFileName` | ⚪ | 返回 `[]` |
| `getVideoMediaInfo` | ⚪ | 返回 `null`（不内置 ffprobe） |
| `addPlayHistory` | 🟡 | 接受调用；历史由客户端写入 |
| `listMediaItems/upsertMediaItems` 等 | ⚪ | 空实现 |

✅ 可用 · 🟡 降级可用 · ⚪ 空实现

未实现的 SDK 方法都会返回类型正确的空值，而不是抛错，这样大多数脚本的 `try/catch` 之外的兜底逻辑仍能工作。

## 进程与超时

| 场景 | 超时 |
|---|---|
| 首页单源 | 18s |
| 分类 | 20s |
| 详情 | 22s |
| 搜索 | 20s |
| 播放 | 30s |
| 脚本初始化（inline） | 12s |

## 如何调试

- 设置 → 片源 → 烧瓶图标：执行 `home`，返回耗时、分类数、条目数。
- 失败时优先检查：
  1. `SITE_API` 等环境变量是否配置；
  2. 站点是否只在特定网络可达；
  3. 脚本依赖是否已预装（`cheerio/axios/crypto-js/...`）；
  4. 是否依赖网盘/刮削/嗅探等降级能力。
