# H3-5080-01 五秒提示词 A/B 执行报告

[English](2026-08-20-h3-5080-5s-ab-fable5-execution.md) | 中文

## 结果

Fable 5 纯提示词 A/B 已成功完成，ComfyUI prompt 为 `4eaece62-1c81-4b31-8ec3-7ec2ca42d427`，run ID 为 `h3-20260820T063057Z`。ComfyUI 执行与输出下载耗时 229.274 秒，基线为 227.174 秒。

输出文件为 `T2V_H3_5s_AB_h3-20260820T063057Z_00001_.mp4`，大小 414,087 bytes，SHA-256 为 `218e901a319c551402f884454985755366b4d609b27d5f0e9a909136938daa92`。

`ffprobe` 报告 H.264 视频规格为 480×864、24 fps，共 124 帧、5.166667 秒，并包含 32 kHz、5.167 秒的 AAC 双声道音频。完整 `ffmpeg` 解码无错误。

## 提交与恢复

HTTP 预检发现队列为空。第一次 curl POST 返回 `Empty reply from server`；runner 通过 `extra_data.dsh_run_id` 查询 `/queue` 和 `/history`，未发现匹配项，记录决策后执行一次重试。第二次 curl POST 返回 prompt ID，且没有节点错误。没有创建重复 prompt。

从预检开始到任务进入队列耗时 18.019 秒，明显低于 5 分钟目标。该时间包含第一次 POST 失败和状态对账。

## 节点耗时

WebSocket 事件流覆盖从执行开始到 `execution_success`。节点 1 准备约耗时 6.65 秒。KSampler 节点 6 约占 207.18 秒；第一步约耗时 14.72 秒，后续每步约 10.1 秒。音频解码约耗时 0.24 秒，视频解码约耗时 13.06 秒，CreateVideo/SaveVideo 约耗时 1.56 秒。

## 画面对比

新提示词显著改善了物体一致性。基线把香皂变成圆润的白色泡沫团，而 A/B 的全部 12 张抽样帧都保留了深色石盘上可辨识的矩形香皂块。

结果未达到产品几何目标。12 张抽样帧中约 10 张存在边缘开裂、泡沫超出允许的底部接触边缘，或两者兼有；只有约 2 张画面干净。皂块仍可辨识，但干净帧比例约为 17%，远低于 90%。

第 2–4 帧显示连续水流落到香皂顶部，与要求的侧向水滴相反；这很可能在语义上驱动了后续裂纹和泡沫增长。提示词方向值得保留，但下一轮质量优化应移除所有落在产品上的水流，要求顶部干燥无痕，把可见运动转移到背景光线和镜头移动，并把托盘描述为一整块无断裂石板。任何类似字母或 logo 的顶部压印均应视为文字失败。如果再进行一轮纯提示词测试后仍出现边缘开裂，应改用首帧参考或 i2v，不再增加更多负面文字。

## 监控事故

WebSocket 事件日志完整，但预期的 GPU 与系统 JSONL 文件没有生成。最初的 SSH 命令使用 Windows 反斜杠路径；本地 shell 在发送命令前移除了这些反斜杠，因此 PowerShell 从未启动已上传的脚本。由于第一版监控器没有显式 readiness handshake，runner 仍然提交了任务。

skill 和脚本现在要求使用正斜杠 Windows 路径，并且只有写入第一批 GPU 和系统样本后才输出 `MONITOR_READY`。由于 Windows OpenSSH 在 PowerShell 启动前的密钥交换阶段反复关闭连接，因此没有提交带监控的复跑任务。保存的 `ssh-kex-failure.txt` trace 将故障定位在认证和远端命令执行之前。

该事故确认升级 PowerShell 不能解决当前故障。PowerShell 7 已安装，Windows PowerShell 5.1 也能运行采样器。工作站需要单独诊断 OpenSSH 服务，包括 `sshd` 日志和连接限制配置，之后才能再次执行带监控的生成。

## 产物

- 本地证据目录：`$EVIDENCE_DIR`
- 接触表：`$EVIDENCE_DIR/contact-sheet.jpg`
- Runner journal：`$EVIDENCE_DIR/journal.jsonl`
- WebSocket 事件：`$EVIDENCE_DIR/events.jsonl`
- SSH 密钥交换证据：`$EVIDENCE_DIR/ssh-kex-failure.txt`
- PowerShell 清单：`$EVIDENCE_DIR/powershell-version.json`
- 已安装 skill：`$CODEX_HOME/skills/h3-comfyui-remote-run/`

## 独立审核

`claude-fable-5` 完成了独立只读审核和修正复审。最终 verdict 为 `APPROVE`，没有 P0 问题。审核确认了防重复提交、PowerShell 决策、修正后的质量评估、已保存的 SSH 证据、两秒不确定 POST settle delay，以及提交后 run-ID 唯一性检查。

最终审核指出一个仍存在的纯流程弱点：runner 依赖操作者遵守 `MONITOR_READY`。已安装的 runner 现在要求存在同一 run ID 的新鲜本地 `monitor-ready.json`；只有远端采样器报告第一条 GPU 和系统记录已落盘后，`start-monitor.mjs` 才写入该 marker。脚本测试 9/9 通过。Windows OpenSSH 诊断和仅监控握手演练仍是外部前置条件；没有前置条件生成的 marker，runner 无法提交任务。

## 结论

视频生成、防重复提交、输出校验和画面改善通过。GPU/系统监控失败，因为 SSH 启动未到达 PowerShell；修正后的 readiness protocol 已安装，但仍需一次 OpenSSH 稳定情况下的验证运行。
