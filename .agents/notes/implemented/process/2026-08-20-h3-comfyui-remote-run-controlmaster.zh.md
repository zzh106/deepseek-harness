# Agent Note: H3 远端运行使用失败关闭的 SSH 复用

Status: implemented

[English](2026-08-20-h3-comfyui-remote-run-controlmaster.md) | 中文

## 问题

H3 ComfyUI 工作站上的 Windows OpenSSH 可能在预认证期间卡住或关闭新连接。每次命令和 SCP 都建立独立 SSH 连接的生成工作流可能花费数十分钟反复连接，在 control socket 消失后静默退回新握手，或在资源监控启动前提交 GPU 任务。HTTP 提交结果不确定时直接重试也可能创建重复的 ComfyUI prompt。

## 决策

`h3-comfyui-remote-run` skill 只建立一个 SSH ControlMaster，初始握手最多尝试 3 次，并使用 5/15 秒退避。远端命令与文件复制必须使用现有 control socket；socket 不存在时失败关闭。工作流只使用 SSH 启动已上传脚本和取回证据；ComfyUI 提交与队列状态对账使用 HTTP。

监控器使用与生成任务相同的 ComfyUI 用户 ID，并且只有第一条 GPU 与系统样本都已写入后才生成同一 run 的 readiness marker。生成 runner 拒绝缺失、陈旧或 run 不匹配的 marker。每次提交都携带唯一 run ID；POST 结果不确定时，runner 等待 2 秒，再在 queue 和 history 中搜索该 ID，确认无匹配后才能重试。出现多个匹配项时停止运行。

## 验证

Node 测试覆盖 control-socket 参数构造、初始握手重试上限、socket 复用、命令与复制失败关闭、readiness-marker 校验、run-ID 状态对账、重复拒绝、监控路径和固定 A/B 参数。skill validator 检查元数据与资源布局。

## 考虑过的替代方案

**每项操作都建立新 SSH 连接。** 这会重复不可靠的预认证路径、增加启动延迟，并允许生成任务提交后，后续命令各自独立失败。

**control socket 缺失时允许 SSH 或 SCP 回退。** 隐式回退会隐藏受监控会话已经丢失的事实，并重新引入重复握手，因此命令和复制改为失败关闭。

**先提交任务，再挂载监控。** 短 H3 任务可能在遥测存在前启动，无法留下可靠资源证据，因此 readiness marker 必须阻止提前提交。

**POST 结果不确定时立即重试。** 即使客户端收到 reset 或空响应，第一次请求也可能已经到达 ComfyUI，因此任何重试前都要按 run ID 对 queue 和 history 做状态对账。

## 后果

远端运行会停止，而不会降级到无监控或存在重复风险的路径。初始 ControlMaster 失败仍属于外部工作站或网络事故，可能需要通过 Windows console 或 RDP 重启或诊断 `sshd`。工作流增加 readiness 文件、唯一 run ID 和显式连接关闭，但使重试与证据行为保持确定。
