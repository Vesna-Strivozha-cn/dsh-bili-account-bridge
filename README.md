# dsh-bili-account-bridge（B站桥）· 0.1.6

> 已对 **养鱼 0.4.6** 与 **大肥鱼 2.8.0** 实测对齐（见下一节「0.1.6 与最新宿主」）。

**一份 B站 登录态，两个插件共用；一句话进来，先判归谁，再判能不能动。**

养鱼（`dsh-bili-whale`）和大肥鱼（`dsh-dafeiyu-life`）各自都是完整的 B站 助手。单独跑都正常，凑在一台机器上就开始互相顶号、抢同一句回复、回一堆不该回的话。这层桥只解决这三件事，而且只在本地动文件：登录态对齐成一份、动作交给闸门开关、同一句只回一次。

> 它不是「第三个 B站 插件」，是那两个插件之间的一层。装它不会让你多一个 B站 账号，也不会多一个会说话的角色。

| 你遇到的现象 | 桥怎么处理 |
|---|---|
| 一边重新扫码，另一边就失效，看上去像「账号被顶替」 | 账号对齐：同 uid 以较新的那份为准原子覆盖，覆盖前备份；不同 uid 一个字节都不写，只报冲突等你定夺 |
| 什么消息都往会话里灌，回了一堆废话 | 判定词库：先给这句话打分定归属（偏养鱼还是偏大肥鱼），分数只决定「谁更像」，不决定拦不拦 |
| 同一条消息两边都想回 | 桥内抢单：按 rpid / 归一文本占位，谁先抢到谁做，另一方拿到持有人就跳过（宿主是否来抢，见「0.1.6 与最新宿主」） |
| 想查「刚才那句话为什么这么分」 | 本地判定日志：每次判定写一行，保留 1 天 / 7 天 / 自定义，启动时自动清理 |
| 某一侧这会儿该安静 | 插件闸门：总开关 + 两侧各两个开关（行为处理 / 正常回复），关了就真的不动 |

串起来才是完整的一道闸：**词库判归属 → 闸门判放行 → 抢单判谁来做**。前两步只在桥自己的判定里生效（最新版宿主没有接线，见下一节）；抢单是桥提供的一个本地接口，宿主哪天接上就能用。任何一处都没有「硬拦陌生人」的逻辑，评论区照常回，不按词库把人挡在外面。

## 0.1.6 与最新宿主（实测，不虚构联动）

这一版先去看宿主插件的源码，再决定桥能做什么。两个结论：

1. **较新版养鱼（0.4.6）与大肥鱼（2.8.0）的源码里，已经搜不到 gate-lexicon / bili-account-bridge / dsh-bili-bridge 任何一处**。也就是说：桥的词库与闸门**只在桥自己的判定、试句与状态里生效**，宿主插件不会来读。0.1.5 的 README 写「两个插件共用同一份词库、gateIncoming 同一套判定」，在最新版上是不成立的；0.1.6 改成如实探测，不再这样写。
2. 两侧各自都加了**自己的安全闸**，桥覆盖写之前必须先看它，**命中就不写**（force 也不绕过）：

| 宿主 | 安全闸 | 桥的处理 |
|---|---|---|
| 养鱼 0.4.6 | ~/.bili-ai/pending-replies.json 里还有待审草稿时，它换登录态会拒绝写 | 桥也不覆盖养鱼凭据，状态页显示「养鱼还有 N 条待审草稿」 |
| 大肥鱼 2.8.0 | restore-freeze.json 冷恢复冻结（reviewRequired:true） | 桥不写大肥鱼凭据，等你在它那边核验 |
| 大肥鱼 2.8.0 | account-login-pending.json 有一次待确认的换号 | 这一轮不写，让它自己收尾 |
| 大肥鱼 2.8.0 | 账本 account-binding.json 的 activeUid 与 bili_credential.json 的 dedeuserid 不一致 | 只提示：它下次启动会要求确认换号（这是它的设计，不是桥失败） |

怎么自己看一眼：设置 → B站桥 → **宿主联动**（只读），或工具 bili_bridge_hosts，或 GET /dsh-bili-bridge/api/hosts。会给出两侧的包名、版本、安装目录、**源码里有没有桥的契约字符串**（「已接入 / 未接入」），以及上面这些闸的当前状态。

另外一件事：0.1.5 覆盖写凭据只做 chmod 0600 —— 在 Windows 上这碰不到 NTFS ACL，等于没收权，还把宿主设好的 ACL 冲回继承权限。0.1.6 改成与宿主同一套 icacls /inheritance:r /grant:r *SID:(F)，失败只降级记录，不影响写文件本身。

## 三十秒上手

```bash
# npm（带版本号；插件市场的目录也只认这条路径）
dsh plugin add dsh-bili-account-bridge

# 或者直接装 GitHub 源码，等价
dsh plugin add github:Vesna-Strivozha-cn/dsh-bili-account-bridge
```

1. 装完重启 DSH，左侧栏会出现「**B站桥**」；点开第一屏就是登录态现状。
2. 两份 cookie 属于同一个 uid → 什么都不用做，它已经对齐了；不同 uid → 会显示冲突，用 `bili_bridge_adopt` 定一个。
3. 想让某一侧暂停：设置 → B站桥 → 插件闸门，关掉对应开关即可，另一侧照常。
4. 想让它认得主人的说话习惯：在「判定词库」里加词（至少两个字），加一个词就是按 1 计分。

被桥接的两个插件都是**可选**的：只装一个也能跑，只是没有另一侧可对齐、可抢单。

> **制作通告 / Made with DSH**：本插件的代码在 **DeepSeek Harness（DSH）** 会话中由 AI 助手与作者 Vesna-Strivozha-cn 协作产出，源文件头部带同一句声明；**PolyForm Noncommercial 1.0.0** 许可——自用、学习、改、分享都行，公网发布也允许，但**商业用途要另外授权**；按现状提供、不附担保。
> This plugin's code was produced in a **DeepSeek Harness（DSH）** session by an AI assistant working with the author; the same notice sits at the top of the source files.

## 它管四件事

| # | 问题 | 机制 | 落在哪 |
|---|---|---|---|
| 1 | 两边各扫各的码，登录态互相顶替 | 账号对齐 | `account.json` |
| 2 | 什么消息都往会话里灌，回一堆废话 | 判定词库打分（回复判定） | `gate-lexicon.json` |
| 3 | 同一条消息两个插件都想回 | 桥内抢单 | `缓存目录/claims.json` |
| 4 | 某一侧该静默时还在动 | 插件闸门 + 文本分流 | `config.json` |

## 一、账号对齐（不再互相顶替）

两个插件各读各的凭据文件：

| 插件 | 文件 | 字段 |
|---|---|---|
| 养鱼 | `%USERPROFILE%\.bili-ai\credentials.json` | sessdata / bili_jct / buvid3 |
| 大肥鱼 | `$DSH_HOME/bili-duty/bili_credential.json` | sessdata / bili_jct / buvid3 / dedeuserid |

两份文件互不通气。一边重新扫码 → 另一边那份就成了失效 cookie → 它下次启动自己再扫 → 登录态在两套 cookie（甚至两个账号）之间来回横跳，看上去就是"账号被顶替"。

桥的做法：

1. `fs.watch` 盯住两个文件，外加 10 秒兜底轮询；
2. 有变化就验一次 `/x/web-interface/nav`（只读，同一份 cookie 5 分钟内复用结果）；
3. **同一个 uid** 的两套 cookie → 以文件较新的那份为准，原子覆盖另一边（覆盖前备份到 `history/`）；
4. **不同 uid** → 一个字节都不写，写 `conflict.json`，等主人决定（`bili_bridge_adopt`）。

只认本机账本（`$DSH_HOME/bili-duty/account-binding.json` 的 `activeUid`，或桥自己的 `account.json`）里绑定的那个 uid，绝不静默换号。

---

## 二、插件闸门（谁能动）

设置 → **B站桥 → 插件闸门**，总开关 + 两侧各两个开关：

| 开关 | 含义 |
|---|---|
| 行为处理 | 允许该插件执行动作（评论、私信、分享等） |
| 正常回复 | 允许该插件做日常自动回复 |

关掉「行为处理」只挡动作，日常回复照旧；两个都关 = 这一侧静默。
总开关关掉时桥只做账号对齐，不再对任何消息做事（闸门只报告，不产生副作用）。

这一页和下一节的词库是**连着的**：词库判出这句话属于哪一侧，就看那一侧的开关——「行为处理」关掉，那一侧即使被判成指令也不会进会话；「正常回复」关掉，日常口吻也不回。总开关关掉时只报告、不拦。

---

## 三、判定词库（这句话要不要回）

这是「这句话归谁」的判据：**收到的文本先在插件内部截出来打分，分数只决定归属，不决定拦不拦**——偏养鱼的走养鱼，其余全部走大肥鱼；拦不拦只看那一侧的闸门。

- 文件：`$DSH_HOME/gate-lexicon.json`。**0.1.6 实测：最新版养鱼 0.4.6 / 大肥鱼 2.8.0 都不读这个文件**，它只影响桥自己的判定与试句；宿主是否接入，用「宿主联动」或 `bili_bridge_hosts` 查，页面会如实显示「已接入 / 未接入」。
- 默认 **9 个词**，全归养鱼：下一个、安装、装一下、关闭、整一个、立刻进行、跑一次、下载（权重 1、阈值 0.5）。前 7 个是 2026-11-14 主人在面板里定下的；「装一下」是 0.1.6 补的口语变体（此前「帮我装一下」会漏到大肥鱼）。线上文件 `gate-lexicon.json` 不被覆盖，只在文件缺失时用这份种子。不够用就在面板里加，别指望种子覆盖所有说法。
- 结构：

```json
{ "version": 2, "threshold": 0.5, "entries": [ { "id": "d1", "word": "安装", "side": "whale", "weight": 1 } ] }
```

- **词至少两个字**（2026-11-14 定）：单字太容易误判——「发」「给」「看」在「我发了个视频」里也会命中。不足两字的词读入时直接丢弃，面板加词也会拦下来。
- **side 预设**：明显指令口气的词归 `whale`（养鱼：安装 / 装一下 / 关闭 / 下一个 / 跑一次…）；其余口吻才归 `dafeiyu`（大肥鱼：看看 / 说说 / 在吗）。`both`（两边）仍可选，但基础词库不用。默认这 9 个全是 `whale`。
- 打分：命中的词按**最长匹配**去重叠（「安装这个插件」里的「安装」只算一次）→ 分数 = `min(1, Σweight)` → `≥ threshold` 判给养鱼；其余一律归大肥鱼。没有第三档，也没有「谁都不回」。
- 守卫：动词后紧跟「了 / 着 / 过」不计分；整句是叙述（"今天看了个视频"）且没有满分词命中时清零；纯社交（在吗 / 早安 / 晚安）不计分。
- 面板只暴露 **词**、**side**、**阈值** 三样：加一个词就是按 1 计分，不让主人填数字。`weight` 仍在数据里：指令词 1，日常词 0.4（两个才够线），寒暄词 0（只列出、不计分）。
- **和闸门联动**：分数 → 归 `whale` 或 `dafeiyu` → 查那一侧的 `action` / `reply` 开关 → 开着才放行，关着就拦下（理由 `gate-closed:whale.action` 这种）。这套结论在桥的 `/api/route` 与面板「试一句」里一致；**宿主插件是否会来问桥，取决于它自己的版本**——最新版不会（见上一节），所以别把这里当成能拦住宿主插件的开关。
- 词库只分归属：它不决定回不回，只决定这句话更像谁的口吻。要不要动，是闸门的事。
- **公开评论是例外**：`not-owner` 与 `other-side` 只作用于私信与主人会话；视频评论、楼中楼、回复通知只看那一侧的「正常回复」闸门，不按归属拦人。
- 面板：设置页与独立主页里都有「判定词库」一块，可增删词、改 side、改阈值、试判一句。
- 结果会记一行到缓存目录的 `decisions-YYYY-MM-DD.jsonl`（`allow` / `reason` / `score` / 原文截断），排查时直接看这个文件；目录和保留时长在设置页「本地缓存与判定日志」里改。

试判示例（词库为默认种子）：

| 文本 | 得分 | 结果 |
|---|---|---|
| 测试文本，今日天气如何 | 0 | 走大肥鱼 |
| 在吗 / 今天天气不错 / 😂😂😂 | 0 | 走大肥鱼 |
| 安装这个插件 | 1 | 放行（养鱼·行为处理） |
| 下一个 / 关闭那个窗口 | 1 | 放行 |
| 立刻进行同步 | 1 | 放行 |
| 跑一次大肥鱼插件 | 1 | 放行 |
| 下载好了吗 | 1（含「下载」） | 放行（养鱼） |
| 看看说说 | 0 | 走大肥鱼（默认词库里没有这三个词；面板里加了才计分） |
| 养成鱼闸门关掉后再发「安装这个插件」 | 1 但闸门关 | 拦下，理由 `gate-closed:whale.action` |

覆盖范围（**设计预期**，需要宿主插件调用桥的闸门；最新版宿主没有这条接线，实际只在桥内生效）：养鱼（私信 + 评论监听）、大肥鱼（私信自动回复、主人私信 Agent）。**公开评论**（视频下的评论、楼中楼、回复通知）不按归属硬拦：词库只给倾向，评论区本来就是回陌生人的地方，这里只查大肥鱼这一侧的「正常回复」闸门；两边都想回同一条时按 rpid 抢单，谁先抢到谁回。

（2026-11-15 修：此前公开评论也走同一道拦截，非主人评论被判 `not-owner`、带养鱼动词的被判 `other-side`，大肥鱼的正常评论回复被整片卡住。）

### 两块插件各自的闸门（判定对照 · 历史接线）

> ⚠️ 0.1.6 实测：下表描述的是**桥与宿主插件约定过的接线**（`gateIncoming` / 抢单）。养鱼 0.4.6 与大肥鱼 2.8.0 的源码里已经没有这些调用，因此下表**在新版上只是设计对照**，不要据此以为闸门在宿主里生效。等宿主哪天重新接上（`bili_bridge_hosts` 会显示「已接入」），这张表才重新成立。

| 场景 | 养鱼（dsh-bili-whale） | 大肥鱼（dsh-dafeiyu-life） |
|---|---|---|
| 私信 | `gateIncoming`：not-owner → 词库归属 → `gates.whale.action` | `gateIncoming`：not-owner → 词库归属 → `gates.dafeiyu.reply` |
| 主人评论 / 回复通知 | 同一套 `gateIncoming`（`listen.ownerOnly` 只盯主人） | 公开评论专用闸：只看 `gates.dafeiyu.reply` + 分流规则，不按「是不是主人」「判给谁」拦 |
| 观众评论 | 不在监听范围（ownerOnly），轮不到闸门 | 照常回；只有闸门关才 `gate-closed:dafeiyu.reply` |
| 判给对面那一侧 | 让路：`other-side:<side>` | 只有**命中分流规则且 target 不是大肥鱼**才让路：`routed:whale`；其余照常，谁先抢到谁回 |
| 同一条两边都想回 | `claim()` 按 rpid 抢单 | 同左 |

对照结论（2026-11-15）：

- 养鱼的 `not-owner` 是**监听范围**（只服务主人），不是词库硬拦，和「词库只给倾向」不冲突；
- 大肥鱼的公开评论不套 `not-owner` / `other-side`——评论区本来就是回陌生人的地方，套上去会把正常观众全挡掉（就是这次的故障）；
- 分流规则是主人显式指定的走向，对两侧都生效：规则指名养鱼时大肥鱼不抢，指名大肥鱼时养鱼让路。

---

## 四、文本分流（这条消息给谁）

同一页的 **文本分流**。分流默认关闭；打开后按「前置文本条件」把消息分给养鱼或大肥鱼：

- 每条规则：启用 / 前缀 / 包含 / 交给谁（养鱼、大肥鱼）/ 模式（行为处理、正常回复、两者）/ 备注；
- 命中顺序 = 列表顺序，第一条命中的规则生效；前缀从头匹配，包含任意位置匹配；
- 大小写默认不敏感，可关；
- 没命中任何规则 → 交给词库判定（判给谁、分够不够），不是无条件回复；
- 规则命中但目标那一侧的闸门关着 → 拦下（blocked），并说明是哪一侧关的；
- 规则优先于词库：一句话同时符合规则和词库时，按规则指定的那一侧走，再受该侧闸门约束。

条件只认文本（前缀 / 包含），不做正则、不看图片。页面底部有「试一句」，输入一句话就能看到会分给谁、命中哪条规则。

---

## 五、桥内抢单与判定日志

**抢单**：`缓存目录/claims.json` 记「这条消息谁在处理」，默认 10 分钟过期。键可以是评论 rpid、私信 id，也可以是一整段文本（超过 64 字符或含特殊字符自动取 sha256 前 32 位）。先到先得：`POST /api/claims {key, side}` 或工具 `bili_bridge_claim` 拿到 `claimed:true` 的一侧做，另一侧拿到 `claimed:false` + 持有人就跳过；同一侧再抢算续期，`release:true` 可主动释放。

说清楚一件事：**抢单接口在桥这一侧，养鱼 0.4.6 / 大肥鱼 2.8.0 还没有调用它**（这两版的源码里没有桥的任何契约字符串，见下一节）。所以现在的抢单是「给宿主准备好的互斥能力」，桥内自测可用；不要以为装上桥就自动让两个插件互斥了。宿主哪天接上，`bili_bridge_hosts` 会显示「已接入」。

**判定日志**：每次 `/api/route`、`/api/lexicon/test`、工具 `bili_bridge_route` 都会往 `缓存目录/decisions-YYYY-MM-DD.jsonl` 追加一行（时间、来源、原文前 200 字、side、mode、allow、reason、score），单文件超过 2MB 只留最近 500 行。

**缓存目录与保留时长**（设置页「本地缓存与判定日志」，或 `bili_bridge_storage` / `/api/storage`）：

- 目录默认 `$DSH_HOME/bili-account-bridge/cache`，可以填绝对路径，也可以填相对桥数据目录的路径；留空回到默认。
- 保留时长：1 天 / 7 天 / 自定义（0–3650 天，0 = 不按时长删），默认 7 天。
- 自动清理**只在插件启动时跑一次**，以启动时刻为基准（用户 2026-11-25 的要求）；设置页也有「立即清理」按钮。只删本插件自己写的 `decisions-*.jsonl`，目录里别的东西不碰；总体积超过 24MB 时从最旧的判定文件开始删，保留时长设 0 也仍然生效。

---

## 界面：独立主页 + 设置页

- **独立主页**：左侧导航的「B站桥」（图标是两端一线）。点它切到顶层页面，不占会话，一屏从上到下：登录态现状 → 宿主联动 → 插件闸门 → 文本分流 → 判定词库 → 本地缓存与判定日志。
- **设置页**：设置里的「B站桥」与主页同源同组件，只有一页，适合不离开会话时随手改。
- 两处读写同一份状态，改哪边都一样。

## 工具

| 工具 | 用途 |
|---|---|
| `bili_bridge_status` | 两侧各是谁、是否有效、有没有冲突（只读） |
| `bili_bridge_heal` | 立即对齐；`confirm:true` 才真的写 |
| `bili_bridge_adopt` | 冲突后定夺：把某个 uid 定为这台机器的账号并铺到另一侧（`confirm:true`） |
| `bili_bridge_config` | 读 / 改闸门与分流（不给 patch 即读） |
| `bili_bridge_route` | 只读预判：一段文本该交给谁、闸门是否放行 |
| `bili_gate_lexicon` | 读词库；给 `text` 试判；给 `lexicon` 整份替换（只影响桥内判定） |
| `bili_bridge_hosts` | 只读：宿主插件版本、是否接入桥的契约、两侧安全闸现状（0.1.6 新增） |
| `bili_bridge_storage` | 读 / 改缓存目录与保留天数，可立即清理（0.1.6 新增） |
| `bili_bridge_claim` | 桥内抢单：占位 / 续期 / 释放 / 列出当前抢单（0.1.6 新增） |

## 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/dsh-bili-bridge/api/status` | 登录态体检（含 `version` / `hosts` / `guards`） |
| GET | `/dsh-bili-bridge/api/hosts` | 宿主插件探测 + 安全闸（`?force=1` 跳过 60 秒缓存） |
| POST | `/dsh-bili-bridge/api/heal` | 对齐两侧（带 confirm 才写） |
| POST | `/dsh-bili-bridge/api/adopt` | 冲突后换绑 |
| GET | `/dsh-bili-bridge/api/config` | 读配置 + 暂停状态 |
| POST | `/dsh-bili-bridge/api/config` | 写配置：`{paused?, patch?}` |
| POST | `/dsh-bili-bridge/api/route` | 只读预判：`{text}` → `{decision, allow, side, mode, reason, rule, gate, scores}` |
| GET | `/dsh-bili-bridge/api/lexicon` | 读判定词库 |
| POST | `/dsh-bili-bridge/api/lexicon` | 整份替换词库：`{lexicon}` |
| POST | `/dsh-bili-bridge/api/lexicon/test` | 只读试判：`{text, side}` → `{score, threshold, directive, hits, decision}` |
| GET | `/dsh-bili-bridge/api/storage` | 缓存目录、占用、保留天数、上次清理、最近判定 |
| POST | `/dsh-bili-bridge/api/storage` | 改目录 / 保留天数：`{dir?, retentionDays?}` |
| POST | `/dsh-bili-bridge/api/storage/sweep` | 立刻清理一次 |
| GET | `/dsh-bili-bridge/api/claims` | 列出当前未过期的抢单 |
| POST | `/dsh-bili-bridge/api/claims` | 抢单：`{key, side, ttlMs?, release?}` |

配置存放：`$DSH_HOME/bili-account-bridge/config.json`（原子写）。

## 数据文件

| 文件 | 内容 |
|---|---|
| `$DSH_HOME/bili-account-bridge/account.json` | 权威登录态（Windows 用 icacls 只留给当前用户；其它平台 0600） |
| `$DSH_HOME/bili-account-bridge/events.jsonl` | 最近动作（镜像 / 冲突 / 暂停） |
| `$DSH_HOME/bili-account-bridge/conflict.json` | 当前未解决的冲突（解决后自动删除） |
| `$DSH_HOME/bili-account-bridge/history/` | 每次覆盖前的备份 |
| `$DSH_HOME/bili-account-bridge/config.json` | 闸门与分流配置 |
| `$DSH_HOME/bili-account-bridge/boot.log` | 启动/挂载诊断标记 |
| `$DSH_HOME/gate-lexicon.json` | 判定词库（桥内判定使用；最新版宿主不读，见「0.1.6 与最新宿主」） |
| `缓存目录/decisions-YYYY-MM-DD.jsonl` | 每次判定的记录（来源 / 放行 / 理由 / 分数 / 原文截断），按天分文件 |
| `缓存目录/claims.json` | 桥内抢单（谁在处理哪一句，默认 10 分钟过期） |
| `缓存目录/sweep.json` | 最近一次清理的时间、原因、删了哪些文件 |

## 为什么它没挂上（boot.log）

插件每次 `apply` 都会往 `$DSH_HOME/bili-account-bridge/boot.log` 追加一行标记：
`apply:enter` / `apply:routes <n>` / `storage:sweep <reason> dir=… removed=n` / `apply:tools ok` / `tool:throw <name> :: <stack>` / `apply:throw :: <stack>`。

排查顺序：路由 404 但 `boot.log` 里有 `apply:routes 11` → 说明挂上了又被回收，看后面有没有 `tool:throw`；整个文件没有今天的行 → 宿主没装到这份代码（看 profile 的 bundles 与 node_modules 副本）。
已知坑：同一进程里插件被挂载两次时，第二次 `ctx.tools.register` 会因工具名重复抛错，把整条 fiber（含已注册的路由）一起带走——现在重复注册只记一行 `tool:throw` 并跳过，不再拖垮插件。

## 边界

- 只写本地凭据文件，不改账号身份、不上传任何 cookie。
- 唯一的外网请求是 `/x/web-interface/nav` 登录态校验（同一份 cookie 5 分钟内复用），不抓页面、不轮询内容接口。
- 覆盖前一定备份；不同 uid 一律不写，等主人定夺。
- 这是本地桌面工具，不对外提供网络服务，不涉及 ICP 备案；所有动作都在 B站 正常接口与频率范围内，不做高频请求、不绕过风控。

## 许可

本插件按 **PolyForm Noncommercial License 1.0.0** 发布（SPDX：`PolyForm-Noncommercial-1.0.0`），全文见仓库根目录的 [LICENSE](LICENSE)。

| 用途 | 允许？ |
|---|---|
| 自己装来用、学习、研究、改代码、给朋友用 | ✅ 随便 |
| 把改过的版本发到论坛 / 自己的仓 / 插件目录（非商业） | ✅ 可以，保留版权声明与许可文本 |
| 卖钱、付费代配置、企业内当作生产工具对外经营、拿它做带广告或订阅的产品 | ❌ 需要单独的商业授权 |
| 二次打包后闭源收费分发 | ❌ 不允许 |

商业授权联系作者：https://github.com/Vesna-Strivozha-cn 。

> 说明：这不是 OSI 认可的开源许可，属于「源码可见、非商业可用」（source-available）。代码照样公开、照样能改，只是不能拿去赚钱。
> 许可只约束代码的使用方式，不代表 B站 的接口授权；使用本插件时仍须遵守 B站 的用户协议与社区规则。
