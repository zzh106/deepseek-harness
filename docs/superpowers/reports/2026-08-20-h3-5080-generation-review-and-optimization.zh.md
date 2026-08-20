# H3-5080-01 两条样片复盘与优化方案

[English](2026-08-20-h3-5080-generation-review-and-optimization.md) | 中文

## 结论

H3-5080-01 的 DAM → ComfyUI MiniMax H3 → 原子下载 → DAM 幂等回写链路已经完成一条 5 秒探索样片和一条 8 秒正式样片。两条文件均包含 H.264 视频与 AAC 音频，完整解码无错，DAM 下载与本地输出的 SHA-256 一致。用户叫停后，10 秒任务在 `MiniMaxH3IntegrationGH` 节点正常中断，ComfyUI 队列清空，GPU 回到空闲；15 秒任务未提交，因此原 8 秒与 15 秒整体验收未完成。

当前首要问题不是 DAM 或网络开销，而是 16 GB 显存下 H3 动态装载的主采样耗时、48 GB 系统内存余量、缺少逐阶段资源遥测，以及人工中断后 journal 仍显示 `running`。H3-5080-01 是无隐私要求的测试工作台，workflow metadata 不作为调研阻塞项；只有转生产或对外交付时才强制脱敏。在补齐 10 秒缩放点和 VAE 证据前，不建议直接重启 15 秒单段任务。

先前 [Fable 5 方案审核](../../../HANDOFF-H3-5080-FABLE5.md)附录 A 使用“8 秒不到 10 分钟”的口头基线；8 秒实测为 65 分钟，该排期估算已经失效，不得继续用于 10/15 秒预算。

## 样片结果

| 项目 | 5 秒探索样片 | 8 秒正式样片 |
|---|---:|---:|
| DAM asset | `#9` | `#4` |
| prompt ID | `782628bf-4be3-49fc-a334-205c14a3fea2` | `a8b62668-5af5-40fd-8f92-a361ec1bbbc0` |
| 请求/实际时长 | 5 秒 / 5.167 秒 | 8 秒 / 8.000 秒 |
| ComfyUI 执行 | 30 分 52 秒 | 65 分 05 秒 |
| 提交至回写完成 | 30 分 54 秒 | 65 分 07 秒 |
| 主采样 | 29 分 23 秒，约 88.2 秒/步 | 63 分 03 秒，约 189.2 秒/步 |
| 规格 | 480×864，24 fps，H.264 + AAC 32 kHz 双声道 | 480×864，24 fps，H.264 + AAC 32 kHz 双声道 |
| 文件大小 | 844,323 bytes（metadata 脱敏后） | 1,090,521 bytes（metadata 脱敏后） |
| 平均总码率 | 约 1.31 Mbps | 约 1.09 Mbps |
| 音量 | 均值 -18.5 dB，峰值 -1.8 dB | 均值 -17.7 dB，峰值 -1.8 dB |
| SHA-256 | `d91e8086af897064a647a6f7f2da0a06367dd793ddf7f88a5c0e68a8ec3f98e0` | `80ae54aafcd922e711c2551113f8b72cd194f59b279e4dd57dd81f245eecad56` |

DAM/runner 的额外耗时不足 2 秒。性能优化应集中在 H3 条件构建、主采样、模型装载与内存路径，不应优先改写 DAM HTTP 或下载逻辑。

## 生成过程

1. runner 从 DAM 读取素材与 API workflow，校验 10 个节点、模型选项、占位符和 Turbo LoRA 禁用规则。
2. `/prompt` 返回后立即写入 prompt journal，再开始轮询 `/history/<prompt-id>`。
3. Goohai 节点读取参考视频，将 5 秒转换为 124 帧、8 秒转换为 192 帧；两条任务均使用 0.4 MP、20 steps、CFG 4.5、Euler/simple、seed 102。
4. ComfyUI 使用 DynamicVRAM 和两条异步 weight-offload stream，分别 staging 约 14,956 MB 文本编码器、19,995 MB H3 主模型、4,965 MB 视频 VAE 和 576 MB 音频 VAE。
5. 5 秒任务每步约 88.2 秒；8 秒任务每步约 189.2 秒。帧数只增加 1.548 倍，每步耗时增加约 2.145 倍，接近时空注意力随序列长度超线性增长的表现。
6. SaveVideo 完成后，runner 下载到 `.partial`，计算 SHA-256，再原子改名并按 prompt ID 幂等回写 DAM。
7. 验收脚本执行 ffprobe、完整 ffmpeg 解码、两次本地 SHA-256、DAM 文件接口下载与第三次 SHA-256 对比。

10 秒任务 `0e178152-f21a-4361-bf57-545a37215cac` 在运行约 58 秒后按用户指令调用 `/interrupt`。ComfyUI history 记录 `execution_interrupted`，队列为零，GPU 利用率回到 0%；runner journal 未写入中断终态，仍为 `running`。

## 机器与软件配置

| 类别 | 当前配置 |
|---|---|
| 主机 | `H3-5080-01`，Gigabyte B850M FORCE |
| 操作系统 | Windows Enterprise 64-bit，build 26200 |
| CPU | AMD Ryzen 7 9800X3D，8 核 16 线程 |
| 内存 | 48 GiB，2×24 GiB DDR5-6000 |
| GPU | NVIDIA GeForce RTX 5080，Blackwell，16,303 MiB，84 SM，PCIe 5.0 x16 |
| GPU 软件 | 驱动 591.86，CUDA driver 13.1，PyTorch 2.13.0+cu130，CUDA runtime 13.0，cuDNN 9.2 |
| 存储 | 单块 SK hynix PC611 1 TB NVMe；C/D 为同一物理盘，D 盘空闲约 291.5 GiB |
| 虚拟内存 | C 盘 pagefile 64 GiB，观测峰值使用约 11.6 GiB |
| 电源计划 | 平衡 |
| ComfyUI | commit `aaabf342585279134b82638136fe93aeeaa2ca74`，本地 `model_management.py` 将 AIMDO buffer reservation 从 16 GiB 改为 8 GiB |
| Goohai | commit `133af6b93f8b0495d6c3408f530ab6cd539462c3`，本地 adapter 兼容补丁 |
| 启动参数 | `--disable-pinned-memory --multi-user --lowvram --disable-nvml-pressure` |
| 动态装载 | DynamicVRAM enabled，async weight offloading with 2 streams |
| 未安装 | SageAttention、xformers、triton；triton 缺失只导致 KJNodes 的 PatchTritonVAE 不可用，不能据此认定 H3 主采样受它限制 |

四个 H3 模型合计约 39.55 GiB：文本编码器 14.61 GiB、视频 VAE 4.85 GiB、音频 VAE 0.56 GiB、INT8 diffusion model 19.53 GiB。模型总量显著超过 16 GiB 显存，并接近 48 GiB 物理内存，因此 DynamicVRAM/offload 是当前运行的必要组成部分。

当前存在两个启用的 ComfyUI 启动任务：`comfyui` 运行 `restart-comfyui.bat`，使用当前低显存参数；`ComfyUI-H3-AutoStart` 使用 `--fast-disk --multi-user`，不带 `--lowvram`、`--disable-pinned-memory` 或 `--disable-nvml-pressure`。两条任务不能代表同一个可复现配置。DAM 的常驻启动入口是 `dam-web` 计划任务；从 SSH 子进程直接 `Start-Process` 会在 SSH 会话结束后退出。

## 资源占用

采样期间 GPU 利用率几乎持续为 100%，说明主路径能够喂满 GPU。5 秒任务观测显存最高约 10.7 GiB；8 秒任务观测最高约 13.2 GiB。两条任务观测最高温度均为 80°C；8 秒任务观测峰值功耗约 346 W，接近 360 W 默认功耗上限。中断后 ComfyUI 保留约 6.4 GiB 模型显存，GPU 为 0%、约 49°C、约 22 W。

ComfyUI Python 进程自启动以来的累计峰值 Working Set 约 38.4 GiB，峰值 paged memory 约 40.1 GiB；pagefile 峰值使用约 11.6 GiB。这些值覆盖机器上本轮及此前任务，证明进程生命周期内发生过明显换页，但不能证明本轮每一步采样都受换页限制。C/D 位于同一物理 NVMe；模型读取和 C 盘换页可能竞争同一设备，是否构成采样瓶颈需用 hard-fault、磁盘队列和阶段时间线确认。

本轮没有从任务开始前持续采集磁盘吞吐、RAM commit、PCIe throughput 和每步 GPU 指标，不能把换页量精确归因到某一条样片。优化前应先补齐按 prompt ID 记录的 2 秒级遥测。

## 画面与音频复盘

5 秒样片是单镜头，未检测到明显硬切。手部、木盒与皂体在大部分帧中保持稳定，但动作语义偏离参考广告，生成了类似压章并挤出层叠皂体的效果；参考视频中的营销贴纸被重新生成成装饰图标。它可以证明 Ref2VA 链路工作，不能作为 8 秒成片的视觉代理。

8 秒样片覆盖洗发、顺发和产品展示，广告叙事比 5 秒完整；在约 1.875、2.333 和 3.667 秒出现较强场景变化。人物、服装和环境跨镜头不稳定，参考视频的字幕与推荐贴纸被重绘为不可控的小字，产品上的中文也存在生成文字风险。技术文件通过验收，但不宜未经后期处理直接投放。

两条音轨均连续，无大于 0.5 秒的 -45 dB 静音段，响度接近且未削波。当前 `lock_source` 使用参考视频前 N 秒音频；如果改为多镜头分段生成，应把配音、音乐和 CTA 在后期统一，而不是依赖各分段的生成音轨自然衔接。

## 已确认缺口

### P0：状态正确性

- runner 需要 `interrupted` 或 `cancelled` 终态。轮询遇到 `execution_interrupted`、执行异常或用户取消时，journal 必须记录时间、节点和简短错误，启动时还要以 ComfyUI history 对 `submitted/running` journal 做状态对账。
- workflow 导出必须校验提示词中的时长描述与 `duration_seconds` 一致，或禁止提示词写固定秒数。本轮 5 秒探索副本沿用了“8 秒”语义，证明参数层与文本层可能冲突。

### 生产化卫生项

MP4 的 `prompt` metadata 会携带 workflow 与本地路径。2026-08-20 已对本轮 8 个远端副本执行无重编码清理并复验，manifest 位于验收目录的 `metadata-sanitization.json`。测试工作台可保留 metadata 便于调试，不需要为此阻塞性能实验；转生产时再把 `ffmpeg -map_metadata -1 -c copy`、checksum 更新和证据脱敏固化为交付步骤。

### P0：可观测性

- runner 每 2 秒采集 GPU 显存、利用率、温度、功耗，系统 RAM available/commit、pagefile、ComfyUI working set、磁盘读写与队列状态，按 prompt ID 写入独立 JSONL。
- 接入 ComfyUI websocket 的 `executing`、`progress`、`execution_success`、`execution_error` 和 `execution_interrupted` 事件，记录模型初始化、每步采样、VAE 解码、封装、下载和 DAM 回写耗时。
- 验收报告区分“实测峰值”“采样观测峰值”和“进程生命周期累计峰值”，避免把当前证据解释成精确单任务最大值。

## 优化实施方案

### 阶段 1：不改模型的 2 秒 A/B 基准

使用同一素材、seed、20 steps、0.4 MP 和 2 秒时长，每轮只改一个变量，完成后服务级重启并清空模型缓存。主指标分为初始化/装载耗时与秒/步，不能用短任务的总耗时改善直接外推长任务。顺序如下：

1. 当前参数基线。
2. 仅增加 `--fast-disk`。
3. 在第 2 项基础上移除显式 `--lowvram`，验证 DynamicVRAM 的默认策略；出现 OOM、系统 commit 超过 90% 或持续换页即停止。
4. 仅在内存扩容后测试启用 pinned memory；48 GiB 配置不直接移除 `--disable-pinned-memory`。
5. 单独比较平衡与高性能电源计划，避免把电源计划效果混入内存参数结论。

每轮记录总耗时、初始化耗时、秒/步、GPU/RAM/pagefile/磁盘峰值和同一套人工质量评分。每个配置至少运行冷启动与热缓存两次；基线遥测完成后再设改善阈值，胜出配置必须复跑一次 8 秒同 seed 任务验证迁移性。禁止同时改变启动参数、steps 和分辨率。本地 AIMDO buffer 8 GiB 补丁与 `--disable-nvml-pressure` 是固定混杂变量；出现反直觉结果时先检查它们的交互。SageAttention、Turbo LoRA、Goohai/ComfyUI 升级在当前稳定期继续排除。

### 阶段 2：工作流质量/速度矩阵

在最快且稳定的启动参数上测试以下单变量矩阵：

- steps：20、16、12；
- megapixels：0.4、0.3、0.2；
- 单镜头时长：2、3、4 秒；
- 输出统一做无损 metadata 清理，再按需要使用独立超分流程恢复交付分辨率。

以 20 steps、0.4 MP 为质量基线。候选配置必须保持产品主体、手部、人物、镜头连续性和音频可用性，生成文字不计入可交付内容；品牌字、价格、卖点、字幕和 CTA 由确定性的后期模板叠加。

### 阶段 3：按镜头生成并后期拼接

长段生成的采样成本呈超线性增长。Goohai `calculate_length()` 使用 `requested_frames = round(duration × 24)`，再补齐到节点要求的 17 帧分组，因此 5 秒为 124 帧、8 秒为 192 帧、15 秒为 362 帧。按本轮每步耗时外推，15 秒单段 20-step 主采样约为 8 秒的 3.55 倍，可能接近 3 小时 45 分钟；该数字尚未包含 VAE 解码显存越界、额外 offload 或 OOM，可能低估总风险。

生产模式应将 8 秒拆为 2×4 秒或 4×2 秒，将 15 秒拆为 4+4+4+3 秒。每个镜头使用清晰的首帧/产品参考图、明确的单一动作和固定 seed 族，完成后用 ffmpeg/剪辑模板统一转场、音轨、字幕、品牌和 CTA。按帧数二次缩放粗算，4+4+4+3 秒的采样量约为 15 秒单段的 30%；按 5/8 秒两点拟合的约 1.75 次指数估算约为 35–40%。两者都未包含每镜头固定初始化、跨镜头一致性重试和后期工时，只能作为采样成本下界。分镜验收需增加人物、服装、产品、色温、机位和首尾帧衔接评分。

参考视频应先生成“干净参考版”：裁掉推荐贴纸、字幕和水印，选择与目标镜头相同的短时间段。H3 负责人物、产品与动作画面，文字层交给后期，避免复刻源视频中的不可控生成文字。

### 阶段 4：硬件与存储

1. 优先把内存扩到 96 GiB。四个模型合计约 39.55 GiB，当前 ComfyUI 峰值 Working Set 已约 38.4 GiB且 pagefile 峰值约 11.6 GiB；96 GiB 能为模型缓存、pinned memory A/B 和系统服务提供余量。
2. 第二块 NVMe 待阶段遥测确认 hard-fault、磁盘队列或 offload I/O 构成瓶颈后再采购；若成立，把模型/动态 offload 文件与 pagefile 分离到不同物理盘，仅在 C/D 分区之间移动没有意义。
3. 如果 8/15 秒单段直出是硬要求，在遥测确认显存/offload 限制后评估 32 GiB 显存 GPU。它仍不能一次容纳全部 39.55 GiB 模型，但可能减少主模型与文本编码器的换入换出。采购前用相同 workflow 在目标 GPU 上跑 2 秒与 8 秒基准。

## 建议验收门槛

- P0 修复完成：中断 journal 有明确终态，启动状态对账测试通过。metadata 清理仅是生产交付门槛，不是测试工作台门槛。
- 2 秒 A/B 每个配置至少重复两次；第二次用于区分冷启动和热缓存。初始化耗时与秒/步分别比较，改善阈值由第一轮遥测确定。
- 选定配置必须通过 8 秒同 seed 迁移性复跑，且无 OOM、无持续 pagefile 增长、完整解码与 DAM 幂等回写保持通过。
- 8 秒生产方案先完成一次分镜拼接版本，再决定是否保留单段直出模式。
- 15 秒默认使用分镜方案。单段模式只有在 runner timeout 已实现可恢复等待、不取消，且完成 10 秒第三缩放点与 VAE 解码显存/耗时观测后才可提交；timeout 不低于 6 小时，两次失败即停。
- 启动项只保留一个经过 A/B 验证的 ComfyUI 配置；另一个任务先禁用、不删除，保留 XML 与恢复命令。

## 修订后的执行顺序

1. 修复 `interrupted/cancelled` journal 与启动对账，并迁移本轮 10 秒中断记录；本轮迁移已经完成，runner 代码仍需固化。
2. 落地按 prompt ID 的 2 秒级资源遥测与 ComfyUI websocket 阶段事件，用一条 2 秒任务验证遥测完整性。测试工作台不因 metadata 脱敏暂停实验。
3. 依次完成当前基线、`+--fast-disk`、移除显式 `--lowvram`、电源计划的单变量 A/B；pinned memory 延后到 96 GiB RAM 环境。
4. 胜出配置复跑 8 秒同 seed 任务，再跑 10 秒第三缩放点，记录 VAE 解码显存和耗时。
5. 执行 steps、megapixels 和单镜头时长的质量/速度矩阵。
6. 先做 8 秒 `2×4` 分镜与单段 8 秒对照，按采样、固定开销、重试率、后期工时和一致性评分决定 15 秒路线。
7. 15 秒默认分镜；单段只有在可恢复 timeout 和 10 秒证据具备后提交，timeout 至少 6 小时，两次失败即停。
8. 96 GiB RAM 可按模型总量与现有换页记录先行；第二块 NVMe 和 32 GiB GPU 等待遥测证据。
9. 样片通过后收敛 ComfyUI 启动项，保留已验证任务，禁用而不删除另一个任务。

运行时 timeout 的单一事实源是 `D:\dam\run-h3.ps1` 设置的 `COMFY_TIMEOUT_MS`；规格、历史 handoff 和报告只记录要求与证据，不覆盖运行配置。当前值为 3 小时，单段 15 秒获准前必须按上述前置条件调整。

## 当前状态与恢复

ComfyUI 和 DAM 均健康，8188/3456 各一个监听器，队列为空。DAM 由 `dam-web` 任务常驻；ComfyUI 仍由 `comfyui` 任务使用当前低显存参数运行。两个已完成结果及其验收证据保留在 `D:\dam\acceptance\20260820-084200`，所有远端副本已脱敏。10 秒中断 journal 已依据 ComfyUI history 从 `running` 迁移为 `interrupted`，证据为 `interrupted-journal-migration.json`；runner 状态机仍需实现该终态与启动对账，不得恢复或重新提交该 prompt。原始备份位于 `D:\dam\backups\h3-acceptance-20260820-081804`。

## 证据范围

本报告使用 runner journal、ComfyUI history、筛选后的 ComfyUI 阶段日志、ffprobe/完整解码结果、DAM 回读校验、GPU 人工采样、Windows 机器清单和输出抽帧。未持续采集的磁盘吞吐、逐步系统 RAM 和单任务精确峰值以“未知”处理，不据此给出确定的加速比例。

如果阶段 2/3 在现有稳定栈上无法达到生产成本目标，另建隔离快照并取得明确批准后，才重新评估注意力优化、节点升级或其他高风险路径；不得直接污染当前可用环境。

## Fable 5 独立审核

实际审核模型为 `claude-fable-5`，verdict 为 `APPROVE_WITH_CHANGES`。审核确认关键数据与缩放计算可复算、单变量 A/B 与分镜路线合理；要求拆分初始化与秒/步指标、补 10 秒/VAE 证据后再考虑 15 秒单段，并降低对当前换页因果和硬件收益的确定性。审核还把 metadata 追溯列为 P0；用户随后明确该机器是无隐私要求的测试工作台，因此该项降为生产化卫生项，不阻塞调研。完整审核记录见 [HANDOFF-H3-5080-FABLE5-OPTIMIZATION.md](../../../HANDOFF-H3-5080-FABLE5-OPTIMIZATION.md)。
