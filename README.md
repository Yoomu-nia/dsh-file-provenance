# 文件出处 · File Provenance

DSH 常驻插件。侧边栏多一个图标，点开是一页「文件出处」：

- **范围选择**：「当前会话」（默认，正在看的那个会话写入 / 交付的文件）、**「所有会话」**（全部会话的文件归属），或直接挑某一个会话。
- **搜索**：支持按**文件名**搜索，同时匹配完整路径、用途文案和会话标题；命中的文件名会高亮。
- **筛选与分组**：全部文件 / 仅工作区内 / 仅未归属；按文件或按会话聚合。
- **未归属文件**：磁盘上存在但没有会话记录的文件（命令行重定向、脚本产物等），点「扫描工作区」实时列出来。
- 展开任意文件可看到是哪个会话、什么时候、因为哪句请求写下的，点会话名直接跳回该会话。

数据来自会话日志本身（`tool/call` + `tool/result`），所以历史会话一次性回溯、以后的新文件实时进入索引。

## 目录结构

```
.dsh-plugins/file-provenance/
  package.json          # bundle 行 + 客户端 bundle 声明
  cordis.patch.yml      # 插入一行 file-provenance
  index.js              # Host 入口：装载 store / 事件监听 / 路由 / agent 工具
  lib/extract.js        # 纯函数：会话事件 → 文件记录
  lib/store.js          # 持久化 JSON（防抖 + 原子写 + 容量裁剪）
  lib/scan.js           # 工作区目录扫描（深度 / 数量上限）
  lib/service.js        # 索引维护、聚合、查询
  lib/routes.js         # 回环限定的只读 JSON 路由
  client.js             # 双栏面板 + 侧边栏图标
  locale/{zh,en}.json   # 插件标题 / 描述
  icon.svg              # 图标
  test/extract.test.mjs # 单测
```

## 数据与存储

- 索引文件：`%DSH_HOME%\file-provenance\index.v1.json`（默认 `C:\Users\<你>\.dsh\file-provenance\index.v1.json`）。
- 删除该文件后，插件会在后台重新扫描会话日志恢复全部记录。
- 会话日志是唯一事实来源；索引只是派生缓存。

记录一条 = `{ path, action(write|edit|present|other), tool, purpose, purposeKind, at, seq, turn, insideCwd }`。
「用途」的优先级：人工标注 > `present` 的交付描述 > 触发该写入的用户请求原文。

## Host 路由（仅本机回环可读）

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/api/dsh-file-provenance/index?sessionId=&offset=&limit=` | 聚合后的会话列表 + 文件归属 |
| GET | `/api/dsh-file-provenance/status` | 后台扫描进度 |
| GET | `/api/dsh-file-provenance/unmatched?root=&maxDepth=&limit=` | 未归属文件 |
| POST | `/api/dsh-file-provenance/refresh` `{mode:'sweep'|'rebuild'}` | 触发扫描 |

## Agent 工具 `file_provenance`

- `action=list`（可选 `query` / `sessionId` / `includeUnmatched` / `limit`）查询归属；
- `action=annotate` 传 `path` + `purpose` 写一句人工用途，优先级最高；
- `action=refresh` / `rebuild` 触发扫描（rebuild 会清空索引重扫）。

## 行为与限制

- 启动时后台扫描：新会话、最近 24 小时创建的会话会被重新回放；距上次全扫不足 1 小时则跳过。可在面板点「重建索引」强制全量。
- 实时：`session/event` 监听把新提交的写入立刻记入索引（无需重启）。刚重启插件时，本会话若还没有新的用户发言，新记录会沿用该会话上一条请求作为用途。
- 只识别这些写文件动作：`write`、`edit`、`present`、以及 `bridge_life_artifact`（见 `lib/extract.js` 的 `DEFAULT_EXTRA_PATH_ARGS`，可扩展）。用 shell 脚本或其它工具生成的文件不会自动归属，会出现在「未归属文件」里。
- 扫描忽略 `node_modules`、`.git`、`.pnpm`、`dist`、`.dsh-plugins` 等目录；深度默认 4、条目上限 4000。
- 「人工标注」优先级最高，可用 agent 工具 `file_provenance` 的 `annotate` 动作写入。

## 隐私与安全

- **完全本地**：插件不发起任何网络请求，不采集遥测。索引写到 `%DSH_HOME%\file-provenance\index.v1.json`，只在本机。
- 它读取本机会话日志（与 DSH 自己渲染对话用的是同一份数据），因此能看到你在所有会话里写过的文件路径和请求原文——这是功能本身，不是副作用。
- 面板读数据走一个 HTTP 路由，仅接受回环地址（127.0.0.1 / ::1）的请求；没有额外的请求鉴权，本机其它进程可以读到这份清单。若你的机器上跑着不可信的本地程序，请注意这一点。
- 索引里没有文件内容，只有路径、动作、时间、用途文本（用途最多 200 字）。

## 许可证

MIT，见 `LICENSE`。

## 验证记录（2026-11-30）

- 索引回溯：20 个会话、349 个文件、944 条记录，与旧的 `文件出处索引.md` 抽查一致。
- 路由：`/index`、`/status`、`/unmatched`、`/refresh` 均返回 200；`/unmatched` 扫描 2307 个条目，列出 18 个无归属文件。
- 实时链路：插件重启后新提交的 `edit` 在数秒内进入索引。

## 停用 / 卸载

在「插件」设置里关闭 `文件出处` 一行即可停用；数据文件保留。要彻底清理，删除 `.dsh/file-provenance/` 与插件目录。
