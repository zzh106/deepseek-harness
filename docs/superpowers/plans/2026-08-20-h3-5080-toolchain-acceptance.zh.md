# H3-5080-01 工具链验收实施计划

[English](2026-08-20-h3-5080-toolchain-acceptance.md) | 中文

> **面向 agent 工作者：** 必须使用子 skill：推荐使用 superpowers:subagent-driven-development，也可以使用 superpowers:executing-plans，逐项实施本计划。步骤使用 checkbox（`- [ ]`）语法跟踪。

**目标：** 使 H3-5080-01 上现有 DAM 和 ComfyUI 安装能够可靠生成、验证、下载并登记 8 秒及 15 秒 MiniMax H3 视频。

**架构：** 保留已知可用的 Goohai 标准工作流，在现有 DAM runner 周围增加可靠性机制：校验配置与工作流输入、为每个 prompt 建立持久 journal、支持恢复的轮询、原子下载以及 DAM 幂等回写。替换前备份每项可变远端产物，串行运行 GPU 任务，并在两条正式视频均通过后再更改计划任务。

**技术栈：** Windows 11 PowerShell、Node.js 24 内置 test runner 与 SQLite、ComfyUI HTTP API、DAM HTTP API、ffprobe、NVIDIA CLI 工具。

**规格：** `docs/superpowers/specs/2026-08-20-h3-5080-toolchain-acceptance-design.md`

## 全局约束

- 不修改 ComfyUI 或 Goohai 源码树及其现有本地补丁。
- 不安装 SageAttention、不升级节点、不启用快速工作流、不使用 Turbo LoRA、不删除计划任务，也不重启 Windows。
- 首次远端写入前备份并验证 DAM 数据。
- 不记录凭据或完整的私有提示词。
- 同一时间只运行一项 GPU 生成任务。
- 不得仅为删除而提交 prompt 作为校验手段。

---

### 任务 1：采集证据与可恢复备份

**文件：**
- 在远端创建：`D:\dam\backups\h3-acceptance-<timestamp>\inventory.txt`
- 在远端创建：`D:\dam\backups\h3-acceptance-<timestamp>\rollback.ps1`
- 在远端创建：`D:\dam\backups\h3-acceptance-<timestamp>\comfyui.xml`
- 在远端创建：`D:\dam\backups\h3-acceptance-<timestamp>\ComfyUI-H3-AutoStart.xml`
- 在远端复制：`D:\dam\scripts\comfyui-run.mjs`
- 在远端复制：`D:\dam\workflow\minimax-h3.template.json`
- 在远端复制：使用一致 SQLite 备份取得的 DAM SQLite 数据库实际路径

**接口：**
- 输入：现有 DAM、ComfyUI、计划任务与 SQLite 状态。
- 输出：带时间戳的备份目录，其中 `rollback.ps1` 能恢复后续任务使用的每项可变产物。

- [ ] **步骤 1：无变更记录当前状态**

记录活动 ComfyUI 与 DAM 进程命令行、8188 和 3456 端口的 TCP 监听器、计划任务定义与状态、ComfyUI 和 Goohai 的 Git 状态与 diff、Node 与 Python 版本、已安装包、GPU 状态、磁盘可用空间、模型文件大小，以及 DAM runner 与工作流模板的 SHA-256。

- [ ] **步骤 2：解析实时 SQLite 数据库路径与备份能力**

读取 DAM 配置和进程元数据，但不输出 `.env` 值。确定一致快照需要 Node 内置 SQLite API、已安装的 `sqlite3` 可执行文件，还是短暂停止 DAM。

- [ ] **步骤 3：创建一致的数据库快照**

支持时在 DAM 运行期间使用 SQLite `.backup` 或 `VACUUM INTO`。否则停止 DAM，复制数据库及 WAL 状态，并立即重启 DAM。WAL 写入可能仍在等待时，绝不能只复制主数据库。

- [ ] **步骤 4：验证备份完整性**

对快照运行 `PRAGMA integrity_check`，并验证其 asset 与 recipe 汇总数量和实时 `/api/stats` 响应一致。

- [ ] **步骤 5：编写并 dry-run 回滚说明**

写出停止 DAM、恢复数据库与文件、重新启用任一计划任务、恢复 runner 与模板，以及重启 DAM 和 ComfyUI 的准确命令。把副本恢复到临时验证目录，并比较它们与备份的 hash。

### 任务 2：增加 Runner 单元测试与可靠性模块

**文件：**
- 在远端创建：`D:\dam\scripts\lib\comfyui-run-state.mjs`
- 在远端创建：`D:\dam\scripts\lib\comfyui-validation.mjs`
- 在远端创建：`D:\dam\tests\comfyui-run-state.test.mjs`
- 在远端创建：`D:\dam\tests\comfyui-validation.test.mjs`
- 在远端修改：`D:\dam\scripts\comfyui-run.mjs`

**接口：**
- 输入：现有 DAM runner 行为和 API 格式工作流对象。
- 输出：`resolveRunConfig(env, args)`、`validateWorkflow(workflow, objectInfo)`、`createRunJournal(data)`、`transitionRunJournal(journal, event)`、`acquireRunLock(path)` 和 `releaseRunLock(lock)`。

- [ ] **步骤 1：把远端 runner 复制到本地临时补丁工作区**

使用 `scp` 把 runner 和相关 DAM 模块复制到 `/tmp` 下带时间戳的目录，同时保留任务 1 创建的远端备份。

- [ ] **步骤 2：编写失败的配置与工作流测试**

覆盖缺少 `COMFYUI_URL`、缺少 `COMFY_USER`、轮询与 timeout 值无效、UI 格式工作流、未解析占位符、节点类缺失、模型名称缺失以及 Turbo LoRA 引用。运行 `node --test tests/comfyui-validation.test.mjs`，在实现前验证新增用例失败。

- [ ] **步骤 3：实现经过校验的配置与工作流检查**

显式解析配置并返回有类型的普通对象。通过 `/object_info` 校验全部工作流节点类，通过 loader 选项校验模型名称，使用 `/__[A-Z0-9_]+__/` 检查未解析占位符，并检查被排除的 Turbo LoRA 文件名。

- [ ] **步骤 4：编写失败的 journal 状态转换测试**

覆盖 `submitted`、`running`、`waiting`、`output-ready`、`writeback-pending`、`complete` 和 `failed` 状态。证明达到轮询截止时间后进入 `waiting` 而非 `failed`，且开始轮询前必须已有 prompt ID。

- [ ] **步骤 5：实现持久 journal 状态转换**

先写临时文件，再原子改名为 journal。持久化 prompt ID、DAM asset ID、seed、时长、时间戳、工作流 checksum、输出目标、当前状态和最后错误，但不保存完整 prompt。

- [ ] **步骤 6：编写失败的锁测试**

覆盖活动锁、所记录进程已不存在的陈旧锁，以及锁释放。运行 focused test，并在实现前验证失败。

- [ ] **步骤 7：实现单实例锁**

在锁中保存 PID 和创建时间。拒绝第二个活动 runner，且只有所记录 PID 不存在时才回收陈旧锁。

- [ ] **步骤 8：运行 focused tests**

运行 `node --test tests/comfyui-validation.test.mjs tests/comfyui-run-state.test.mjs`，上传任何补丁文件前必须零失败。

- [ ] **步骤 9：上传补丁模块与 runner**

使用 `scp` 上传为临时远端文件，比较 SHA-256 后原子改名到正式位置。所有本地测试通过前，不得替换已备份的原文件。

### 任务 3：增加可恢复轮询、原子下载与幂等回写

**文件：**
- 在远端创建：`D:\dam\scripts\lib\comfyui-client.mjs`
- 在远端创建：`D:\dam\scripts\lib\dam-writeback.mjs`
- 在远端创建：`D:\dam\tests\comfyui-client.test.mjs`
- 在远端创建：`D:\dam\tests\dam-writeback.test.mjs`
- 在远端修改：`D:\dam\scripts\comfyui-run.mjs`

**接口：**
- 输入：任务 2 的运行配置与 journal 函数。
- 输出：`submitPrompt(workflow, config)`、`pollPrompt(promptId, config, journal)`、`resumePrompt(promptId, config)`、`downloadOutput(output, destination)` 和 `writeBackOnce(result, damClient)`。

- [ ] **步骤 1：使用本地 mock server 编写失败的 HTTP client 测试**

覆盖 prompt 提交、立即持久化 journal、节点错误、history 成功、执行错误、可恢复的轮询截止时间、不重新提交的恢复、HTTP 请求中断，以及在 videos、gifs 和 images 中查找输出。

- [ ] **步骤 2：实现提交与可恢复轮询**

在第一次 history 请求前持久化返回的 prompt ID。增加 `--resume <prompt-id>` 和 `--resume-journal <path>` 模式，且这些模式绝不调用 `/prompt`。

- [ ] **步骤 3：编写失败的原子下载测试**

证明失败的 stream 不会留下已接受输出，成功的 stream 只在完成后改名，且现有已接受文件不会被静默覆盖。

- [ ] **步骤 4：实现原子下载与 checksum 记录**

下载到 `<destination>.partial`，关闭并验证 stream，计算 SHA-256，再原子改名到最终目标。

- [ ] **步骤 5：编写失败的幂等回写测试**

使用同一 prompt ID 调用两次回写，并要求只产生一条 DAM 结果。覆盖 HTTP 回写失败时保留 pending journal，之后重试时将其移到 done。

- [ ] **步骤 6：实现 pending 与 done 回写 journal**

使用 `D:\dam\run-state\pending-writeback` 和 `D:\dam\run-state\done`。写入前按 prompt ID 查询 DAM；重试 pending 记录时不直接重新打开 SQLite。

- [ ] **步骤 7：运行 focused test 集并原子上传**

运行 4 个 runner 测试文件，上传临时远端文件，验证 hash 后原子改名到正式位置。

### 任务 4：预检实时工作站

**文件：**
- 在远端创建：`D:\dam\acceptance\<timestamp>\preflight.json`
- 在远端创建：`D:\dam\acceptance\<timestamp>\preflight.txt`

**接口：**
- 输入：已修补 runner、ComfyUI `/system_stats` 与 `/object_info`、DAM `/api/stats`、NVIDIA 状态、磁盘状态和工作流模板。
- 输出：允许或阻止提交 prompt 的机器可读 preflight 结果。

- [ ] **步骤 1：验证服务与用户选择**

要求 DAM stats、ComfyUI system stats 和 object-info 请求携带已配置的 `comfy-user` 并成功。确认新日志窗口中没有 `Unknown user` 错误。

- [ ] **步骤 2：验证工作流与时长选项**

确认模板的全部 10 个类、所需模型文件名、支持的时长值、导出后不存在未解析占位符，且不存在 Turbo LoRA。

- [ ] **步骤 3：验证容量与独占性**

要求输出文件系统至少有 20GB 可用空间、`nvidia-smi` 健康、GPU 上没有无关计算进程、8188 上只有一个 ComfyUI 监听器，并且只有一个活动 runner 锁持有者。

- [ ] **步骤 4：选择生成阶梯**

全部时长都受支持时使用 5→8→10→15 秒；否则使用 8→15 秒。在 `preflight.json` 中记录所选顺序和每次运行的 timeout。

### 任务 5：运行正式视频验收

**文件：**
- 在远端创建：`D:\dam\acceptance\<timestamp>\runs\<prompt-id>.json`
- 在远端创建：`D:\dam\acceptance\<timestamp>\media\<prompt-id>.mp4`
- 在远端创建：`D:\dam\acceptance\<timestamp>\ffprobe\<prompt-id>.json`

**接口：**
- 输入：preflight 结果与经过校验的 DAM runner。
- 输出：通过验收的 8 秒和 15 秒视频、DAM 记录、checksum 与每次运行的证据。

- [ ] **步骤 1：支持时运行探索时长**

只在支持时运行 5 秒探索任务。继续前验证 prompt 完成、输出下载、基本 ffprobe 可读性和一次 DAM 回写。

- [ ] **步骤 2：运行 8 秒正式任务**

提交一项 8 秒任务，持久化其 prompt ID，轮询或恢复直到终态，原子下载并回写一次。

- [ ] **步骤 3：验证 8 秒产物**

要求存在视频流和音频流；视频时长容差为 `max(0.5 seconds, requested duration × 0.05)`；音频与视频时长差不超过 0.5 秒；通过 `ffmpeg -v error -i <file> -f null -` 完整解码；checksum 稳定；只有一条 DAM 结果；DAM 下载与输出 checksum 一致。

- [ ] **步骤 4：支持时运行 10 秒缩放任务**

记录耗时、显存峰值、系统内存观测，以及相对 8 秒任务的缩放比。使用证据选择 15 秒 timeout，且不得低于已配置的安全下限。

- [ ] **步骤 5：运行 15 秒正式任务**

提交一项 15 秒任务，并应用相同的持久状态、下载与回写行为。诊断后允许一次由证据支持的重试；不得启动第三次尝试。

- [ ] **步骤 6：验证 15 秒产物**

应用与 8 秒产物相同的视频流、音频流、时长、解码、checksum、幂等性和 DAM 下载要求。

### 任务 6：收敛启动配置并验证恢复

**文件：**
- 在远端修改：只禁用经确认重复的计划任务 `comfyui` 或 `ComfyUI-H3-AutoStart`
- 在远端创建：`D:\dam\acceptance\<timestamp>\startup-verification.txt`

**接口：**
- 输入：两条通过验收的正式视频和任务 1 的计划任务备份。
- 输出：一个经过验证的 ComfyUI 启动路径与服务层级重启证据。

- [ ] **步骤 1：识别保留的启动路径**

对比已经验证的活动进程命令行和两个导出的任务定义，选择能复现验收启动参数的任务。

- [ ] **步骤 2：禁用但不删除重复项**

只禁用另一个计划任务，并在验收目录记录准确的重新启用命令。

- [ ] **步骤 3：验证手动启动 ComfyUI**

通过正常服务或任务机制停止当前 ComfyUI 进程，手动运行保留的命令，并要求 system-stats、object-info 健康且用户选择有效。

- [ ] **步骤 4：验证计划任务启动**

停止手动实例，运行保留的计划任务，确认 8188 上只有一个监听器且命令行完全符合预期，并重复健康检查。

- [ ] **步骤 5：重启 DAM 并运行重启后端到端验证**

在服务层级重启 DAM，验证 `/api/stats`，并使用支持的最短时长完成完整 runner、ffprobe 和 DAM 回写路径。

### 任务 7：生成验收与回滚报告

**文件：**
- 在远端创建：`D:\dam\acceptance\<timestamp>\ACCEPTANCE.md`
- 在本地创建：`docs/superpowers/reports/2026-08-20-h3-5080-toolchain-acceptance.md`

**接口：**
- 输入：备份、preflight、运行 journal、媒体 checksum、ffprobe 输出、DAM 记录和启动验证。
- 输出：简明的 go/no-go 结果和准确恢复说明。

- [ ] **步骤 1：编写远端证据索引**

记录每个 prompt ID、DAM asset 与 result ID、seed、时长、开始与结束时间、耗时、工作流 checksum、输出 checksum、ffprobe 结果、代码状态 hash、容量观测和重启结果。

- [ ] **步骤 2：如实陈述验收结果**

分别把 8 秒和 15 秒标为通过或失败。较短任务成功不能把失败的 15 秒任务转换成整体验收通过。

- [ ] **步骤 3：最终验证回滚说明**

确认每个修改过的文件和任务都有备份源以及准确的恢复或重新启用命令。验收成功后不执行回滚。

- [ ] **步骤 4：把脱敏报告复制到本地工作区**

排除凭据、私有提示词、asset 内容和本地读者无法访问的 Windows 专用绝对媒体路径。把本地报告链接到已批准的设计和 Fable 5 handoff。

- [ ] **步骤 5：运行最终本地文档检查**

对本地报告与计划运行 `git diff --check`。只有报告保留为仓库交付物时才运行仓库文档门禁。
