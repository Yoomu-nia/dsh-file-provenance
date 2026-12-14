# 文件出处 · File Provenance

DSH 常驻插件。侧边栏增加「文件出处」功能：

- **主要功能**: 显示工作区的文件分别是出自哪一会话，是什么功能，防止大肥鱼乱写文件找不到出处
- **搜索**：支持按**文件名**搜索，同时显示路径、用途文案（上下文）和会话标题。
- **筛选**：可按：会话，文件是否有归属  进行筛选
- **未归属文件**：磁盘上存在但没有会话记录的文件（命令行重定向、脚本产物等）。
- **手动备注**：展开任意文件（含未归属文件）可以写一句备注，留空保存即删除；备注优先级最高，重建索引也不会丢。
- 展开任意文件可看到是哪个会话、什么时候、因为哪句请求写下的，点会话名直接跳回该会话。

数据来自会话日志本身（`tool/call` + `tool/result`），所以历史会话一次性回溯、以后的新文件实时进入索引。

## 安装

环境要求：DeepSeek Harness `>= 0.2.1-rc.3` 且 `< 0.4.0-0`（含 0.2.x 与 0.3.x）、Node.js `>= 22.19.0`（见 `package.json` 的 `engines`）。插件没有第三方依赖，也不需要构建。
### 方式一：npm（推荐）

```powershell
dsh plugin --profile desktop add dsh-file-provenance
```

把 `desktop` 换成你实际使用的 profile 名。也可以在 DSH 的「设置 → 插件」里安装，或者让 agent 用 `plugin_manager` 以 `dsh-file-provenance` 为目标安装。

装完重启 DSH（或刷新页面）后：侧边栏会出现「文件出处」图标，agent 侧会多出 `file_provenance` 工具。

### 方式二：GitHub 源码

```powershell
dsh plugin --profile desktop add github:Yoomu-nia/dsh-file-provenance
```

### 方式三：本地开发

```powershell
git clone https://github.com/Yoomu-nia/dsh-file-provenance.git
dsh plugin --profile desktop add .\dsh-file-provenance
```

改源码后重启 DSH 生效；客户端（`client.js`）改动还需要刷新页面。

### 确认装好了

```powershell
dsh --profile desktop --dump-config | Select-String file-provenance
```

能查到 `file-provenance` 那一行，说明已进入组合。宿主接口可用（端口以 DSH 实际监听的为准，见界面上的地址）：

```powershell
Invoke-WebRequest http://127.0.0.1:<端口>/api/dsh-file-provenance/status -UseBasicParsing
```

> 命令行直连会返回 **401**（缺浏览器登录凭据）——这正说明访问检查在工作；带上 `-Headers @{Host='evil.example.com'}` 则返回 **403**。面板自己有凭据，不受影响。

首次打开面板时会在后台回溯历史会话（面板顶部有进度条），完成后即可搜索全部记录。

## 卸载

```powershell
dsh plugin --profile desktop remove dsh-file-provenance
```

只想临时停用，就在「插件」设置里关闭「文件出处」这一行，数据文件会保留。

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
  lib/routes.js         # JSON 路由 + 宿主准入守卫
  client.js             # 面板 + 侧边栏图标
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

## Host 路由（需通过宿主的访问检查）

每个请求都要通过宿主的访问检查。**DSH 0.2.2-rc.2 起（含 0.3）**由 `webServer` 在处理函数之前完成：路由声明 `auth: 'required'`，Host/Origin 栅栏与浏览器登录凭据交给宿主的认证插件，未通过时直接返回 401/403。**DSH 0.2.1-rc.3 – 0.2.2-rc.1** 由插件调用 `connection.requestRejection` 完成同样的检查；只有在没有 connection 服务的宿主（例如单测）才退回「仅本机回环」判定。

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/api/dsh-file-provenance/index?sessionId=&offset=&limit=` | 聚合后的会话列表 + 文件归属 |
| GET | `/api/dsh-file-provenance/status` | 后台扫描进度 |
| GET | `/api/dsh-file-provenance/unmatched?root=&maxDepth=&limit=` | 未归属文件 |
| POST | `/api/dsh-file-provenance/refresh` `{mode:'sweep'|'rebuild'}` | 触发扫描 |
| POST | `/api/dsh-file-provenance/annotate` `{path, purpose}` | 写一句人工备注；`purpose` 为空表示删除 |

## Agent 工具 `file_provenance`

- `action=list`（可选 `query` / `sessionId` / `includeUnmatched` / `limit`）查询归属；
- `action=annotate` 传 `path` + `purpose` 写一句人工用途，优先级最高；
- `action=refresh` / `rebuild` 触发扫描（rebuild 会清空索引重扫）。

## 行为与限制

- 启动时后台扫描：新会话、最近 24 小时创建的会话会被重新回放；距上次全扫不足 1 小时则跳过。可在面板点「重建索引」强制全量。
- 实时：`session/event` 监听把新提交的写入立刻记入索引（无需重启）。刚重启插件时，本会话若还没有新的用户发言，新记录会沿用该会话上一条请求作为用途。
- 只识别这些写文件动作：`write`、`edit`、`present`、以及 `bridge_life_artifact`（见 `lib/extract.js` 的 `DEFAULT_EXTRA_PATH_ARGS`，可扩展）。用 shell 脚本或其它工具生成的文件不会自动归属，会出现在「未归属文件」里。
- 扫描忽略 `node_modules`、`.git`、`.pnpm`、`dist`、`.dsh-plugins` 等目录；深度默认 4、条目上限 4000。
- 「人工标注」优先级最高，可用 agent 工具 `file_provenance` 的 `annotate` 动作写入，也可以在面板里展开文件后直接写；留空保存等于删除，重建索引不会清掉备注。

## 隐私与安全

- **完全本地**：插件不发起任何网络请求，不采集遥测。索引写到 `%DSH_HOME%\file-provenance\index.v1.json`，只在本机。
- 它读取本机会话日志（与 DSH 自己渲染对话用的是同一份数据），因此能看到你在所有会话里写过的文件路径和请求原文——这是功能本身，不是副作用。
- 面板读数据走 HTTP 路由，但每个请求都要过宿主的访问检查（DSH 0.3 由 WebServer 按 `auth: 'required'` 准入；旧版由插件调用 `connection.requestRejection`）。伪造 Host/Origin 会得到 403，没有登录凭据（例如用 curl 直连）会得到 401——这是预期行为，面板本身正常工作。
- 索引里没有文件内容，只有路径、动作、时间、用途文本（用途最多 200 字）。

## 开发与交接

开发流程、本地安装方式、单测、发版步骤、已知技术债与故障排查，见 [HANDOVER.md](https://github.com/Yoomu-nia/dsh-file-provenance/blob/main/HANDOVER.md)。

## 许可证

MIT，见 `LICENSE`。
