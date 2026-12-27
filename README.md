# B站桥 · dsh-bili-account-bridge

> 一份登录态，两边各有边界。

DeepSeek Harness（DSH）插件：在**养鱼**（`dsh-bili-whale`）和**大肥鱼**（`dsh-dafeiyu-life`）之间对齐同一份 B站登录态，并提供统一的分选规则、共用状态与本地处理记录。

> **边界**：桥只读写两侧的登录凭据和桥自己的数据，不替代宿主发评论或私信，也不会绕过宿主自己的待审草稿、冻结、换号确认等安全闸。养鱼 1.1.0 与大肥鱼 2.8.6 当前没有接入桥的旧三方契约；桥内分选结果不代表宿主会执行。

## 能做什么

| | |
| --- | --- |
| **登录态对齐** | 每 10 秒检查一次并监听两侧凭据；同 uid 取较新一侧，uid 不同只记冲突、两边都不写。 |
| **统一分选** | 规则和关键词住在同一份词库：规则按优先级先匹配，未命中再比两侧关键词命中数，最后走默认目标。 |
| **共用状态** | 原子写入、互斥锁、递增 `revision`；暂停幂等，旧状态和 UI 里都不会残留 cookie。 |
| **宿主安全闸** | 只读检查养鱼 / 大肥鱼的状态；读不到或解析失败时保守拦截；`force` 也不能绕过。 |
| **原生 UI** | 状态、安全闸与统一词库合并在同一个分选策略区，共用底部一次试判；添加规则直接写进词库，之后都在词库里修改。跟随 DSH 主题，页面不放拨动开关。 |
| **本地记录** | 分选、试句、同步和人工接管写入按天归档的本地文件，含用户原文，可设目录和保留天数。 |

## 安装

需要 DSH **>=0.3.0-rc.4**、Node.js `>=20`（已在 DSH 0.4.0-rc.1 上验证）；养鱼和大肥鱼是可选 peer，只装一边也能运行。

```powershell
dsh plugin add dsh-bili-account-bridge
# 或从仓库安装
dsh plugin add github:Vesna-Strivozha-cn/dsh-bili-account-bridge
```

装好后重载 DSH 或刷新页面。入口在**设置 → B站桥**、**侧栏面板**和**插件页 tab**（默认前两处开启、插件页关闭）；由 `config.json` 的 `showInSettings` / `showInSidebar` / `showInPluginsTab` 控制，至少留一个。

## 分选

入口：界面「试判」、`POST /dsh-bili-bridge/api/route`、`POST .../api/lexicon/test`、工具 `bili_bridge_route`。

规则和关键词都在 `$DSH_HOME/gate-lexicon.json` 的 `entries` 里，规则就是 `kind:"rule"` 的条目。

1. **规则优先**：按 `priority` 降序匹配（同分按录入顺序）。`when.prefix` 看开头，`when.contains` 要求全部包含，`when.excludes` 有一项就排除，`when.channels` / `when.sender` 限定渠道和发送者；`caseInsensitive` 默认开启。`prefix` / `contains` / `channels` / `sender` 至少写一个，只写排除词无效。命中后给目标 `whale`（养鱼）/ `dafeiyu`（大肥鱼）/ `none`。
2. **词库兜底**：没命中规则时，只用 `kind:"word"` 的普通词条比较两侧。词条至少 2 个字、只属于一侧；同侧最长词优先且不重叠，同一词每出现一次记 1，英文按小写比较。**命中词数多的一侧胜**；一样多就回默认目标。规则条目不计分。
3. 默认 `enabled:true`、`defaultTarget:'dafeiyu'`、`caseInsensitive:true`。返回 `route` / `silent` / `disabled` / `blocked`。词库启动时统一整理为 v4：每个普通词都有 `id` 与 `kind:"word"`，规则去掉旧的 `mode`；旧权重、阈值与开关字段不再读取。
4. **只有一个编辑入口**：界面里预存词和新加词使用同一套可编辑行，可以直接改词、改归属、按 Enter 或失焦保存，也可删除；添加、修改、删除都会写回 `gate-lexicon.json`。`POST /api/config` 只改默认去向、大小写和分选开关；写 `selection.rules` / `defaultMode` / `useLexicon` 会返回 400，规则和词条统一从 `/api/lexicon` 或界面维护。

## 同步与安全闸

- 状态保存在 `$DSH_HOME/bili-account-bridge/state.json`，每轮在锁内读取最新文件再递增 `revision` 写回。`sync.paused` 只属于这里，由 `POST /api/sync` 或工具修改；重复暂停不增加 revision，恢复后补一轮同步。校验过程中被暂停，旧结果也不会写出去。
- 换号用 `adopt`，必须显式 `confirm:true`，且只能用有效侧覆盖另一边；否则只生成 `conflict.json`。
- **养鱼 1.1.0**：待审草稿、损坏的草稿或状态文件会拦；空的待审清单不拦。最新版凭据可能没有 `dedeuserid`，桥会先核验 uid 再镜像。
- **大肥鱼 2.8.6**：账本、角色身份、凭据和迁移指针要自洽；冻结、未绑定、待确认换号、角色身份损坏会拦，只有暂停提示不拦；全新安装允许初始化。
- `bili_bridge_heal` 不传 `confirm:true` 时只读预检。账号元数据会写入状态，cookie 永不写入状态、事件、日志或界面。

## 数据与接口

| 内容 | 位置（`$DSH_HOME` 默认 `~/.dsh`） |
| --- | --- |
| 配置、状态、启动日志、事件、历史、冲突 | `bili-account-bridge/` |
| 统一词库（规则 + 关键词） | `$DSH_HOME/gate-lexicon.json` |
| 本地处理记录（默认） | `bili-account-bridge/cache/decisions-YYYY-MM-DD.jsonl` |

`storage.dir` 可改缓存目录；`storage.retentionDays` 默认 7（0–3650，0 表示不按时长删除），只清理本插件写的 `decisions-*.jsonl`。本地记录不上传。

HTTP 路由前缀为 `/dsh-bili-bridge/api/`：`GET status|hosts`、`GET/POST config`、`POST sync|heal|adopt|route`、`GET/POST lexicon`、`POST lexicon/test`、`GET/POST storage`、`POST storage/sweep`、`GET/POST claims`。只信任回环 Host 与 DSH 连接层，不要用公网反向代理暴露。

工具：`bili_bridge_status`、`bili_bridge_route`、`bili_bridge_config`、`bili_bridge_heal`、`bili_bridge_adopt`、`bili_bridge_hosts`、`bili_gate_lexicon`、`bili_bridge_storage`、`bili_bridge_claim`。

## 测试

```powershell
# Node 20+；DSH Desktop 可设 ELECTRON_RUN_AS_NODE=1 后直接用 DSH 的 Node
$env:ELECTRON_RUN_AS_NODE = '1'
& 'D:\大肥鱼\DeepSeek Harness.exe' --test test\*.test.mjs
```

当前 **40/40 通过**，覆盖分选、统一词库与启动迁移、共用状态、宿主安全闸、同步对齐、客户端、DSH 0.4 兼容守卫与完整插件加载。另可运行 `node test/cache-selftest.mjs`（20 项）与 `node test/params-schema.mjs`。

## 许可与上传

代码采用 PolyForm Noncommercial 1.0.0，见 [LICENSE](LICENSE)；养鱼和大肥鱼遵循各自的许可。0.2.0 不包含上传或导出 token；以后若接入，会另行征得同意，并使用整合包工坊已有的授权，不会默认上传。

## 更新记录

- **0.2.0**：重写分选（规则 → 词库按命中词数 → 默认目标）与共用状态（互斥原子写、revision、暂停幂等）；规则和关键词统一存入 `gate-lexicon.json`，界面添加规则即写入词库；词库整体升到 v4，预存词和新加词共用同一套编辑、自动保存与校验；移除没有宿主插件依据的「行为处理 / 正常回复 / 两者都」选项及旧 rules 写入口；适配养鱼 1.1.0 / 大肥鱼 2.8.6 的凭据、迁移与安全闸，补上 profile 启用检测；重做原生 UI，移除多余按钮与全部拨动开关；补充 DSH 0.4.0-rc.1 兼容守卫（`engines.dsh` 无上界、`ctx.get` 服务回退、webServer/tools 缺失时各自降级、`ctx.effect` 缺失回退）；测试覆盖 40 项。
- **0.1+**：0.1.0–0.1.6 累计的账号对齐、旧词库/规则/闸门分流、抢单、本地日志与宿主安全闸。
