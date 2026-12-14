# 交接文档 · dsh-file-provenance

> 面向接手这个插件的人（也可能是未来的我自己）。读完这份文档 + 仓库里的 `README.md`，应该能独立维护、改功能、发版。

## 0. 一页速览

| 项 | 值 |
|---|---|
| 项目 | DSH 插件：把工作区文件映射到"是哪个会话、为了哪句话写的"，侧边栏面板 + agent 工具 |
| 当前版本 | `1.0.4`（兼容 DSH 0.3：路由准入交给宿主 WebServer，见 §9-1） |
| 许可证 | MIT |
| 作者 | Yoomu-nia（npm 账号 `yoomu`） |
| 源码 | https://github.com/Yoomu-nia/dsh-file-provenance （本地：`D:\DSHworkregion\.dsh-plugins\file-provenance`） |
| npm | https://www.npmjs.com/package/dsh-file-provenance |
| 市场收录 | 已合并进 awesome-dsh-plugin（PR #21093），条目 `data/plugins/Yoomu-nia__dsh-file-provenance.yml`；条目描述里那句"HTTP 路由没有访问检查"的提示仍在，后可提 PR 删除（见 §9-1） |
| 运行要求 | DSH `>=0.2.1-rc.3 <0.4.0-0`、Node `>=22.19`，**零第三方依赖**、无构建步骤 |

四个入口：

- 面板：侧边栏「文件出处」
- agent 工具：`file_provenance`（`list` / `annotate` / `refresh` / `rebuild`）
- Host 路由：`/api/dsh-file-provenance/*`（DSH 0.3+ 由 WebServer 按 `auth: 'required'` 准入；旧版由插件调 `connection.requestRejection`，见 §6-13）
- 索引数据：`%DSH_HOME%\file-provenance\index.v1.json`

## 1. 项目定位

**解决的问题**：DSH 会话一多，工作区里就堆满各种脚本和产物，过几天没人记得"这个文件是哪次对话、为了什么写的"。

**做法**：不改文件、不读文件内容，只从**会话日志**里推导"文件 ← 会话 ← 用户请求"这条链路，做成可搜索的索引，并随着新会话实时增长。

**明确不做**：文件版本管理、代码审查、文件编辑、任何网络请求。

## 2. 账号与发布凭据

| 用途 | 位置 |
|---|---|
| GitHub 提交身份 | 仓库级 `user.name = Yoomu-nia`、`user.email = 346707143+Yoomu-nia@users.noreply.github.com`（**全局 git 身份是另一个账号，不要用全局**） |
| npm 发布 | 本机 `~/.npmrc` 里的 `//registry.npmjs.org/:_authToken`（granular token，带 Bypass 2FA）。**不要把 token 写进仓库或文档** |
| npm 2FA | 账号已开 `auth-and-writes`；没有 token 时必须 `npm publish --otp=<6 位码>` |
| 本地 registry | `~/.npmrc` 默认是 `registry.npmmirror.com`（只读镜像，不能发布）；包内 `publishConfig.registry` 已把发布固定到官方源 |

## 3. 目录结构与职责

```
index.js          122 行  Host 入口：inject 声明、注册路由/工具、挂 session/event 监听
lib/service.js    488 行  索引维护核心：回溯 sweep、实时 onEvent、聚合 payload、annotate
lib/store.js      340 行  持久化：加载/清洗、防抖原子写、按会话增删记录、标注增删、裁剪
lib/extract.js    326 行  纯函数：会话事件 → 文件记录（配对、路径归一、用途推断）
lib/routes.js     280 行  5 条 JSON 路由 + 准入守卫（宿主闸门优先，回环兜底）
lib/scan.js        98 行  工作区遍历（找未归属文件）
client.js        1044 行  浏览器半：面板（列表/搜索/筛选/分组/备注编辑/铅笔图标）
locale/zh.json     6 行  插件在"插件设置"里的标题与描述
locale/en.json     6 行  同上（英文）
cordis.patch.yml   4 行  bundle 行：插入 id=file-provenance
icon.svg          11 行  插件图标
test/extract.test.mjs  205 行  15 条单测（事件提取）
test/store.test.mjs     39 行   2 条单测（备注增删/清洗）
test/routes.test.mjs   136 行   9 条单测（准入守卫：放行/401/403/异常/不缓存/host 自查）
```

## 4. 架构与数据流

```
                      ┌─────────────── 实时 ───────────────┐
session/event ──► service.onEvent ──► tracker.apply ──► store.appendFiles
                                                    │
启动 ──► sessionQuery.listSessions ──► 逐个 readSession ──► extractSessionFiles ──► store.replaceSession
                                                    │
                              index.v1.json（唯一持久状态）
                                                    │
        ┌───────────────────────────────┬───────────┴───────────┐
   GET /index（聚合文件行）        GET /unmatched（扫盘差集）      file_provenance 工具
        └──────────────► client.js 面板 ◄──────────────┘
                     POST /annotate 写人工备注
```

关键点：

- **两条通道共用同一套判定**（`createTracker`）：一条事件一条事件地喂，历史重放与实时增量结果一致；
- 历史重放是**整段替换**该会话的记录，所以重复扫描幂等；
- 面板不自己解析日志，只读 Host 聚合后的 JSON。

## 5. 数据结构

索引文件 `index.v1.json`：

```jsonc
{
  "version": 1,
  "updatedAt": 0,          // 最后一次写入时间（毫秒）
  "sweepAt": 0,            // 最后一次全量扫描时间，用于节流
  "sessions": {
    "<sessionId>": {
      "id": "...", "title": "...", "cwd": "D:\\...",
      "parentSession": null, "origin": null, "createdAt": 0,
      "indexedSeq": 1234,  // 已处理到的最后一个事件 seq
      "indexedAt": 0, "status": "ok|error", "error": "",
      "files": [
        {
          "path": "D:\\...\\a.js", "display": "D:\\...\\a.js",
          "action": "write|edit|present|other", "tool": "write",
          "purpose": "触发它的用户请求原文", "purposeKind": "request|present|annotation",
          "at": 0, "seq": 123, "turn": 3, "insideCwd": true
        }
      ]
    }
  },
  "annotations": {
    "d:/ds hworkregion/x.js": { "purpose": "人工备注", "at": 0, "sessionId": null }
  }
}
```

- `annotations` 的 key 是**归一化路径**（小写、正斜杠、去尾斜杠），与 `files[].path` 归一后对应；
- 用途优先级：**人工备注 > `present` 交付描述 > 触发写入的用户请求 > 该会话最后一条用户消息**；
- `rebuild` 只清 `sessions`，**不清 `annotations`**；
- 删除索引文件后会在后台重扫恢复（备注会丢，备注只存在这里）。

## 6. 改代码前必须知道的约定

1. **客户端 bundle 的 `id` 必须等于包名**（`client.js` 里 `__ModuleLoader__.load({ id: 'dsh-file-provenance' })`）。改名时要同时改：`package.json#name`、`cordis.patch.yml#name`、`client.js#id`。
2. **不要新增会话事件类型**。所有状态从现有事件推导（`user/message`、`tool/call`、`tool/result`）。
3. **用途要剔除 Harness 注入消息**（`<system-reminder>`、`Current runtime context.`、`Time sampled while preparing`…），见 `lib/extract.js#INJECTED_USER_PREFIXES`。踩过坑：不过滤会污染几百条记录。
4. **失败的 `tool/result` 不记**；没有 result 的 call 一直 pending（进程内，最多 400 条）。
5. **路径先归一化再比较**：Windows 大小写不敏感、斜杠混用，一律 `normalizePath()`。
6. **备注语义**：`purpose` 为空串 = 删除；上限 200 字（`clip()`）。
7. **store 写入**：防抖 3 秒 + 临时文件 rename（原子），超过 2 万条按时间裁剪最旧，坏 JSON 备份成 `.bad-<ts>`。
8. **扫盘上限**：深度 4、返回 4000 条、访问 4 万条封顶；忽略 `node_modules`、`.git`、`.pnpm`、`.dsh-plugins` 等。
9. **扫描节流**：距上次全扫 <1 小时则跳过；创建于 24 小时内的会话每次启动都重扫；`rebuild` 忽略节流。
10. **路由的准入分版本，三选一**：`lib/routes.js#allowed`。DSH 0.3+ 由 `webServer` 自己按 `auth: 'required'`（默认值，这里也显式声明了）在派发前准入，`connection.requestRejection` 已被移除，插件只在检测到 `connection.admit` 时直接放行；DSH 0.2.1-rc.3 – 0.2.2-rc.1 仍调用 `connection.requestRejection(request)`（Host/Origin 栅栏 + 浏览器登录 cookie）；两者都没有（单测）才退回回环判定。
11. **面板样式只用 `--dsw-alias-*` 主题 token**，类名前缀 `fp-`，样式写在组件内 `<style>`，不引入任何 Harness 客户端包。
12. 文案在 `client.js` 的 `DICT` 里（zh/en 两份，键必须对齐），语言取 `ctx.locale.getLocale().active`。
13. **`connection` 必须每次请求现取**（`ctx.get('connection')`），绝不能在被 `apply` 时缓存：宿主的这个服务在浏览器鉴权初始化之后才构造，插件挂载更早，挂载时读到 `undefined` 会被永久固化，闸门会在整个进程生命周期里静默退化成"只认回环"（dshmarket #729 的教训）。源码里保留了 `connection.requestRejection(...)` 字面调用给旧版宿主用；DSH 0.3 已删除该方法，改用 `webServer` 路由的 `auth: 'required'` 声明（这是官方迁移做法，见 `docs/upgrade-guide/v0.2.2-rc.2/connection-page-peer`）。

## 7. 本地开发与发布

### 安装成开发版（link）

```powershell
# 在插件管理器里，或：
plugin_manager → install_bundle  target: D:\DSHworkregion\.dsh-plugins\file-provenance
```

**改 Host 代码**（`index.js`、`lib/*`）后需要重载插件：插件管理里关/开一次，或移除后重装。
**改 `client.js`** 后只需刷新页面（Ctrl+R）。

### 从 npm 版切换 / 切回

切换来源前，若 `node_modules\<包名>` 有残留链接会报 `EPERM rename`，先清：

```powershell
cmd /c rmdir "C:\Users\qaq\.dsh\profiles\desktop\node_modules\dsh-file-provenance"
```

### 测试

```powershell
cd D:\DSHworkregion\.dsh-plugins\file-provenance
node test/extract.test.mjs     # 15 条
node test/store.test.mjs       # 2 条
node test/routes.test.mjs      # 9 条（准入守卫）
node --check client.js         # 以及 index.js / lib/*.js
```

> 注意：不要用 `node ... | Select-Object` 这类管道跑测试——DSH 沙箱下捕获子进程 stdout 会报 `Access to the path '\\.\pipe\LOCAL\...' is denied`，直接跑即可。

### 打包自查

```powershell
$env:npm_config_cache = 'D:\DSHworkregion\.npm-cache'   # 否则沙箱会拒写 ~\AppData\Local\npm-cache
cmd /c "npm pack --dry-run"                            # 期望 14 个文件，不含 test/、*.tgz、缓存
```

### 发版

```powershell
npm version patch --no-git-tag-version   # 或 minor / major
git add -A && git commit -m "chore: release X.Y.Z"
git push
npm publish --registry=https://registry.npmjs.org/     # 有 2FA 时加 --otp
git tag vX.Y.Z && git push --tags
```

版本号发出去不能覆盖；同名版本会 409。

## 8. 验证清单

发布前至少过一遍：

1. 单测 + `node --check` 全绿；
2. `npm pack --dry-run` 文件清单正确；
3. 改过 Host 代码后重载插件（`plugin_manager set_plugin`，entryId 是 **`include:file-provenance`**，先 false 再 true；若是改过 `engines.dsh` 导致整包被跳过，先 `set_bundle` 关/开 `dsh-file-provenance` 让宿主重读 manifest），然后：
   - `GET /api/dsh-file-provenance/status` 直接 curl 返回 **401**（没带浏览器登录凭据，说明闸门生效；DSH 0.3 下这个 401 由宿主的 WebServer 认证返回，旧版由插件守卫返回）；
   - 带伪造头必须被挡：
     ```powershell
     Invoke-WebRequest "http://127.0.0.1:7298/api/dsh-file-provenance/status" -Headers @{Host='evil.example.com'} -UseBasicParsing   # 期望 403
     Invoke-WebRequest "http://127.0.0.1:7298/api/dsh-file-provenance/status" -Headers @{Origin='http://evil.example.com'} -UseBasicParsing  # 期望 403
     ```
   - 面板刷新后能看到文件列表、搜索、备注编辑（面板走的是 Desktop 的 `dsh-app://app/` 协议转发，宿主会注入登录 cookie，所以能过闸门）；
4. 已知限制：**无法用脚本截图验证面板外观**（桌面/浏览器控制权限在插件设置里是关的），面板的视觉只能人工确认。

## 9. 已知限制与技术债

| # | 事项 | 说明 / 计划 |
|---|---|---|
| 1 | ~~**路由未接入宿主准入检查**~~ **已在 1.0.3 修复；1.0.4 适配 DSH 0.3** | 1.0.3 起 5 条路由统一走宿主准入（Host/Origin 伪造实测 403）；`engines.dsh` 宽松到 `>=0.2.1-rc.3 <0.4.0-0`。DSH 0.2.2-rc.2 起移除了 `connection.requestRejection`、改为 WebServer 按路由的 `auth` 准入，1.0.4 在每条路由上显式声明 `auth: 'required'` 并保留旧版分支。**遗留动作**：awesome 条目描述里那句"HTTP 路由没有访问检查"（`description.en` 和 `description.zh` 各一句）要发 PR 删掉，两处都得删 |
| 2 | 没有 `Config` | sweep 节流、条数上限、扫描深度都是常量；要可配置需引入 schema 并测试 |
| 3 | 没有截图 | 可在仓库放 `screenshots.json` + 图片，市场卡片会有预览（不需要改 PR 条目） |
| 4 | 只认 4 类写文件动作 | `write`/`edit`/`present`/`bridge_life_artifact`；shell、脚本产出的文件只能进「未归属」 |
| 5 | 备注只存本机索引 | 索引删了备注就没了；没有导出/导入 |
| 6 | 版本记录核对 | registry 上实际有 `0.0.0-stage`（首个包的占位）、`1.0.0`、`1.0.1`、`1.0.2`、`1.0.3`、`1.0.4`。早期文档写「1.0.1 未发布」是错的：`1.0.1` 发布于 2026-12-03T11:04Z |
| 7 | 发布后 registry 有延迟 | `npm publish` 报成功后，`registry.npmjs.org` 可能几分钟内仍返回 `version not found`，`dist-tags.latest` 也可能暂时还指旧版。**等 5–15 分钟再判断成败，不要重复发布** |
| 8 | 端口会变 | GUI 端口每次启动可能不同，写脚本时不要硬编码（用运行时给的 URL） |

## 10. 常见故障排查

| 现象 | 原因 | 处理 |
|---|---|---|
| 面板列表空 / 一直"正在加载" | 路由没挂载或被拦截 | 浏览器控制台看 fetch；直接请求 `/api/dsh-file-provenance/status` |
| 路由返回 401 | 请求没带浏览器登录凭据（curl / 脚本直连就会这样），不是 bug | 面板内正常；命令行验证想拿 200 就先从浏览器登录后的页面里 fetch |
| 路由返回 403 | Host/Origin 不在宿主认可范围，或闸门自己抛异常（fail closed） | 检查请求头；看宿主控制台有没有 `[file-provenance]` 报错 |
| DSH 升级后插件整包不见（`incompatible-version`） | 插件 `engines.dsh` 的上界还是旧版本号 | 放宽 `engines.dsh`（如 `<0.4.0-0`）后，在插件管理里关/开一次该 bundle，或重装；本机是 `link:` 所以改源码即可 |
| 面板不出现 | 客户端 bundle 没加载或 id 不匹配 | 确认 `client.js#id` == 包名；刷新页面；看控制台 slot 报错 |
| 安装/切换报 `EPERM rename` | `node_modules` 里残留 junction | `cmd /c rmdir` 清掉再装 |
| `npm publish` 报 403 "2FA required" | token 没带 Bypass 2FA | 加 `--otp=` 或换带 bypass 的 granular token |
| npm 包页显示 `0.0.0-stage` | npm 对新账号/新包的 staged 审核占位 | `dist-tags.latest` 是否已指向真实版本；装一下看文件数（14 = 真包） |
| 备注写入后刷新消失 | 写到了别处 / 被旧进程覆盖 | 确认只有一个 DSH 进程；`annotations` 里看 key 是否归一化一致 |
| 历史会话没进索引 | 超过 24h 且距上次全扫 <1h | 面板点「重建索引」 |

## 11. 建议的后续优先级

1. ~~接入宿主准入检查~~ 已随 1.0.3 完成；DSH 0.3 适配见 1.0.4；**剩下的收尾**是给 awesome 条目发 PR，删掉 `description.en` / `description.zh` 里那句安全提示（见 §9-1）；
2. `screenshots.json` + 2~3 张面板截图（提升市场转化）；
3. 把节流/上限做成 `Config`（改 `cordis.patch.yml` 即可调）；
4. 备注导出/导入（或随索引一起加一个 `--export` 命令）；
5. 若 DSH 再升级到 `0.4.x`，更新 `engines.dsh` 上界并复测路由准入（0.2.2-rc.2 变更后已不再调用 `requestRejection`）。

## 12. 交接清单

- [ ] 接手人能 `git clone` 并 `plugin_manager install_bundle` 装上本地目录
- [ ] 知道两处凭据位置（git 仓库级身份、`~/.npmrc` 的 npm token），且**不把 token 写进任何文件**
- [ ] 能跑通 §7 的单测与 `npm pack --dry-run`
- [ ] 能按 §7 发一个 patch 版本
- [ ] 知道索引数据在哪、删了会重建、备注会丢
- [ ] 知道市场条目的规则（`data/plugins/<owner>__<repo>.yml`，字段只有 url/name/category/description/icon/tarball）
