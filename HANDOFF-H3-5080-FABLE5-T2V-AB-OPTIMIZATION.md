ACTUAL_MODEL: claude-fable-5

REVIEWED_AT: 2026-08-20T14:00+08:00
REVIEW_SUBJECT: H3-5080-01 下一次 5 秒纯文生视频 A/B、监控与接入流程优化
REVIEWER_MODE: 独立只读审核；未修改被审文件，未连接 H3-5080-01。

VERDICT: APPROVE_WITH_CHANGES

## 执行前必须落实

1. 每轮生成分配唯一 `run_id` 并注入 ComfyUI `extra_data`。`POST /prompt` 超时或连接复位不等于未提交；重发前必须按 `run_id` 同时对账 `/queue` 和 `/history`，两处均不存在才允许重发。
2. 任务健康检查、提交、队列/history 查询和中断固定使用 HTTP API 与 curl。SSH 只启动预先落盘的监控脚本和取回证据，禁止内联复杂 PowerShell；接入八分钟仍未入队即停止复盘。
3. 入队前启动三路监控：1–2 秒 GPU JSONL、2–3 秒系统资源 JSONL、ComfyUI websocket 节点/进度事件 JSONL。动态发现 ComfyUI PID，所有记录贯穿 `run_id` 和 `prompt_id`。
4. 停止条件必须写入执行脚本：OOM 或显存持续超过 16.0 GiB、85°C 持续 60 秒、pagefile 持续增长超过 2 GiB、执行超过 15 分钟时中断且不自动重试。

## 下一条 5 秒 A/B

冻结 `t2va`、`text_keyframes`、native audio、9:16、0.4 MP、20 steps、CFG 4.5、Euler/simple 和 seed `20260820`，只修改提示词。

> 产品广告英雄镜头，现代明亮厨房台面上，一块全新的白色长方体香皂静置于深灰色石质皂托中央。香皂是坚硬的固体，边缘平直、四角清晰的矩形轮廓，表面细腻哑光、微微反光，顶面压印着浅浅的横向凹槽。香皂全程保持固定形状、固定大小、固定位置，不融化、不变形、不移动。少量细腻的白色泡沫只附着在香皂底部与皂托接触的边缘，泡沫不覆盖香皂顶面和侧面棱角。几颗晶莹的水珠缓缓从香皂侧面滑落。百叶窗透进的柔和自然光在台面上缓慢移动，勾勒出香皂锐利的棱线和高光。镜头从正面略俯视角度极缓慢地向前推近，始终对焦在香皂上，景深浅，背景虚化。原生环境音：轻柔的流水声与舒缓的广告氛围音乐。画面中没有任何文字、字幕、水印和品牌标识。

## 验收

- 接入到入队不超过五分钟，journal 和三路监控覆盖全程。
- 执行时间为 227 秒 ±15%，峰值显存低于 15.9 GiB，视频完整解码无错误，124 帧、5.167 秒、480×864、H.264 + AAC。
- 抽取首尾及均匀帧，至少 90% 抽帧保持矩形轮廓、四角可辨，无融化或软团化，无文字、水印和镜头跳变。
- 提示词 A/B 最多两轮；仍不达标时停止纯提示词路线，另行讨论首帧参考图或 i2v，不自动扩大范围。

Claude 原始完整方案保存在执行者的 Claude 计划目录；本 handoff 保留了批准实施所需的完整约束和提示词。

## 2026-08-20 execution handoff

Run `h3-20260820T063057Z` completed as prompt `4eaece62-1c81-4b31-8ec3-7ec2ca42d427` in 229.274 seconds. The downloaded 5.167-second H.264/AAC artifact has SHA-256 `218e901a319c551402f884454985755366b4d609b27d5f0e9a909136938daa92` and decodes without errors.

The soap remains recognizably rectangular throughout the 12-frame contact sheet, a material improvement over the baseline soft white mass. About 10 of 12 frames still show edge splitting, foam beyond the permitted contact edge, or both, so the clean-frame rate is about 17% and the strict geometry-quality criterion does not pass. Frames 2–4 also show an unintended continuous stream striking the soap top.

WebSocket events are complete. GPU/system JSONL collection did not start because an SSH command used backslash Windows paths that the local shell consumed. The installed skill now requires forward-slash paths and a `MONITOR_READY` handshake after the first samples. A second generation was not submitted because Windows OpenSSH repeatedly closed at key exchange before PowerShell launched.

Execution report: `docs/superpowers/reports/2026-08-20-h3-5080-5s-ab-fable5-execution.md`.

`claude-fable-5` independently reviewed the completed evidence and corrections. Final verdict: `APPROVE`, with no P0 issue. Before another generation, diagnose Windows OpenSSH and complete a monitor-only `MONITOR_READY` rehearsal. The runner now requires a fresh same-run monitor marker, waits two seconds before reconciling an uncertain POST, and verifies exactly one matching run ID after successful submission. Skill tests pass 9/9.
