# 内置脚本

`movie-paradise.js` 是 [Silent1566/OmniBox-Spider](https://github.com/Silent1566/OmniBox-Spider) 中的
「电影天堂」采集脚本副本，仅作为首次启动的离线种子，避免新用户打开应用时没有任何可用片源。

- 脚本版权归原作者所有。Aurora 为「电影天堂」维护采集接口的备用地址和故障回退。
- `generated.ts` 由 `node scripts/embed-builtin.mjs` 生成，供 Docker 与 Android 打包使用。
- 运行时默认每 6 小时检查一次远端更新；也可在 Web「设置 → 片源」手动检查。
- 更新时只替换脚本缓存，保留用户配置的 `enabled / env / order`。
