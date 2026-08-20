ACTUAL_MODEL: claude-fable-5

REVIEWED_AT: 2026-08-20T10:34+08:00
REVIEW_SUBJECT: H3-5080-01 两条样片复盘与优化方案
REVIEWER_MODE: 独立只读审核；未修改文件，未连接 H3-5080-01，未输出私有提示词。

VERDICT: APPROVE_WITH_CHANGES

USER_CONTEXT_OVERRIDE: 审核完成后，用户明确 H3-5080-01 是无隐私要求的测试工作台。metadata 追溯清理已完成，但不再作为后续性能调研的阻塞项；转生产或对外交付时再强制执行。

## Must change

1. P0 metadata 修复必须追溯 DAM output、ComfyUI output、验收目录和本地副本，不能只处理未来文件；旧文件应脱敏或从无鉴权下载路径隔离。
2. A/B 主指标应拆成初始化/装载耗时与秒/步。2 秒总耗时改善不能直接外推 8 秒，胜出配置必须复跑 8 秒验证迁移性，不能预设总耗时下降 25%。
3. 15 秒单段估算漏掉 VAE 解码显存和额外 offload/OOM 风险。提交前必须具备可恢复 timeout，并完成 10 秒第三缩放点与 VAE 解码观测。

## Important review findings

- 5/8 秒数值、帧数比、秒/步、二次外推和分镜粗算均可复算；实测与推断总体分离清楚。
- 先前 handoff 附录 A 的“8 秒不到 10 分钟”排期已经被 65 分钟实测推翻，应显式作废。
- 进程生命周期累计 pagefile 证明发生过换页，不能证明本轮每一步采样都受换页限制；第二 NVMe 和 32 GiB GPU 应等待持续遥测，96 GiB RAM 可由模型总量与静态余量先行论证。
- 分镜成本还需计入固定初始化、跨镜头一致性重试和后期工时；分镜版必须增加人物、服装、产品、色温、机位和首尾帧衔接验收。
- AIMDO buffer 8 GiB 本地补丁与 `--disable-nvml-pressure` 是所有 A/B 的固定混杂变量。
- 当前约束继续有效：不安装 SageAttention、不升级 ComfyUI/Goohai、不用 Turbo LoRA。只有稳定栈无法满足生产成本目标时，才在隔离快照和明确批准下复评高风险路径。

## Recommended order

追溯脱敏与 journal 修复 → 遥测 → 单变量 2 秒 A/B → 8 秒迁移复验与 10 秒缩放点 → steps/分辨率/时长矩阵 → 8 秒分镜试点 → 默认分镜 15 秒 → 硬件决策 → 启动项收敛。
