# H3-5080-01 five-second prompt A/B execution report

English | [中文](2026-08-20-h3-5080-5s-ab-fable5-execution.zh.md)

## Result

The Fable 5 prompt-only A/B completed successfully as ComfyUI prompt `4eaece62-1c81-4b31-8ec3-7ec2ca42d427` under run ID `h3-20260820T063057Z`. ComfyUI execution and output download took 229.274 seconds, compared with the 227.174-second baseline.

The output file is `T2V_H3_5s_AB_h3-20260820T063057Z_00001_.mp4`, 414,087 bytes, with SHA-256 `218e901a319c551402f884454985755366b4d609b27d5f0e9a909136938daa92`.

`ffprobe` reports H.264 video at 480×864 and 24 fps with 124 frames over 5.166667 seconds, plus stereo AAC audio at 32 kHz over 5.167 seconds. A full `ffmpeg` decode produced no errors.

## Submission and recovery

HTTP preflight found an empty queue. The first curl POST returned `Empty reply from server`; the runner queried both `/queue` and `/history` by `extra_data.dsh_run_id`, found no match, recorded the decision, and performed one retry. The second curl POST returned the prompt ID and no node errors. No duplicate prompt was created.

The run entered the queue 18.019 seconds after preflight started, comfortably below the five-minute target. This includes the failed first POST and reconciliation.

## Node timing

The WebSocket event stream covers execution start through `execution_success`. Node 1 preparation took about 6.65 seconds. KSampler node 6 occupied about 207.18 seconds; the first step took about 14.72 seconds and subsequent steps were approximately 10.1 seconds each. Audio decode took about 0.24 seconds, video decode about 13.06 seconds, and CreateVideo/SaveVideo about 1.56 seconds.

## Visual comparison

The new prompt materially improves object identity. The baseline turns the soap into a rounded white foam mass, while all 12 A/B sample frames retain a recognizable rectangular soap block on a dark stone dish.

The result does not meet the product-geometry target. About 10 of 12 sampled frames show an edge split, foam beyond the permitted bottom contact edge, or both; only about 2 of 12 frames are clean. The block remains recognizable, but the clean-frame rate is about 17%, far below 90%.

Frames 2–4 show a continuous stream falling onto the soap top, contrary to the requested side droplets; this is a likely semantic driver for the later cracks and foam growth. The prompt-only direction is worth retaining, but the next quality step should remove all water falling onto the product, require a dry unmarked upper surface, move visible motion to background light and camera movement, and describe the dish as one unbroken slab. Treat any letter-like or logo-like top embossing as text failure. If one more prompt-only round still produces edge splitting, switch to a first-frame reference or i2v instead of adding more negative text.

## Monitoring incident

The WebSocket event log is complete, but the intended GPU and system JSONL files were not produced. The initial SSH command used Windows backslash paths; the local shell removed those backslashes before sending the command, so PowerShell never launched the uploaded script. The runner still submitted because the first monitor version lacked an explicit readiness handshake.

The skill and script now require forward-slash Windows paths and emit `MONITOR_READY` only after the first GPU and system samples are written. A monitored rerun was not submitted because Windows OpenSSH repeatedly closed connections during key exchange before PowerShell started. The saved `ssh-kex-failure.txt` trace places the failure before authentication and remote command execution.

This incident confirms that upgrading PowerShell does not address the active failure. PowerShell 7 is already installed, and Windows PowerShell 5.1 can run the sampler. The workstation needs separate OpenSSH service diagnosis, including `sshd` logs and connection-limit configuration, before another monitored generation.

## Artifacts

- Local evidence directory: `$EVIDENCE_DIR`
- Contact sheet: `$EVIDENCE_DIR/contact-sheet.jpg`
- Runner journal: `$EVIDENCE_DIR/journal.jsonl`
- WebSocket events: `$EVIDENCE_DIR/events.jsonl`
- SSH key-exchange evidence: `$EVIDENCE_DIR/ssh-kex-failure.txt`
- PowerShell inventory: `$EVIDENCE_DIR/powershell-version.json`
- Installed skill: `$CODEX_HOME/skills/h3-comfyui-remote-run/`

## Independent review

`claude-fable-5` completed an independent read-only review and a correction review. The final verdict is `APPROVE` with no P0 issue. It confirmed duplicate-safe submission, the PowerShell decision, the corrected quality assessment, the saved SSH evidence, the two-second uncertain-POST settle delay, and the post-submit run-ID uniqueness check.

The final review identified one remaining process-only weakness: the runner depended on an operator to honor `MONITOR_READY`. The installed runner now requires a fresh local `monitor-ready.json` for the same run ID, and `start-monitor.mjs` writes that marker only after the remote sampler reports that its first GPU and system records are on disk. The script tests pass 9/9. Windows OpenSSH diagnosis and a monitor-only handshake rehearsal remain external prerequisites; the runner cannot submit without their resulting marker.

## Verdict

Video generation, duplicate-safe submission, output validation, and visual improvement pass. GPU/system monitoring fails because its SSH launch did not reach PowerShell; the corrected readiness protocol is installed but awaits an OpenSSH-stable validation run.
