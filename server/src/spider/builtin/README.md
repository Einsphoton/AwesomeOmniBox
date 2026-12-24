# 内置脚本

量子资源脚本由 Aurora 维护，其余脚本来自 [Silent1566/OmniBox-Spider](https://github.com/Silent1566/OmniBox-Spider)。通过 `index.ts` 登记并随发行包内置，启动时即可注册，无需先下载脚本。

- 脚本版权归原作者所有。Aurora 为电影天堂保留采集接口回退，并调整 girigiri爱动漫与毒舌03 的首页超时处理。
- `generated.ts` 由 `node scripts/embed-builtin.mjs` 生成，供 Docker 与 Android 打包使用。
- 有远端地址的脚本默认每 6 小时检查一次更新，也可在 Web「设置 → 片源」手动检查。量子资源脚本随 Aurora 更新。
- 更新时只替换脚本缓存，保留用户配置的 `enabled / env / order`。
