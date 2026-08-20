# H3-5080-01 runbook

Target: `Administrator@10.5.2.22`; ComfyUI: `http://10.5.2.22:8188`; DAM: `http://10.5.2.22:3456`.

## Five-minute entry path

1. Set `COMFY_USER` to the validated ComfyUI user ID, then run `curl -sS --connect-timeout 5 --max-time 10 -H "comfy-user: $COMFY_USER" http://10.5.2.22:8188/queue`.
2. Create `run_id=h3-<UTC timestamp>-<short random>` and local evidence directory.
3. Set `SSH_CONTROL_PATH=/tmp/h3-ssh/<target-hash>.sock`, then run `ssh-control.mjs ensure`. Keep the returned socket for the whole run.
4. Upload `system-sampler.ps1` through `ssh-control.mjs copy-to`, then run `start-monitor.mjs` with `RUN_ID`, `EVIDENCE_DIR`, `SSH_CONTROL_PATH`, and the same `COMFY_USER` used for generation. It waits for `MONITOR_READY` and writes `<evidence>/monitor-ready.json`.
5. Save the requested prompt as a non-empty UTF-8 file, then run `run-duration-ab.mjs` with `RUN_ID`, `EVIDENCE_DIR`, `BASELINE_PAYLOAD=<validated API workflow payload>`, `PROMPT_FILE=<requested prompt file>`, `MONITOR_READY_FILE=<evidence>/monitor-ready.json`, and `COMFY_USER`. It preserves the prompt text exactly, derives the evidence title and filename from `duration_seconds`, and rejects a missing baseline, unreadable or blank prompt file, or missing, stale, or wrong-run marker. For the verified reference profile, also set `H3_PROFILE=ref2va-15s` and `REF_IMAGE_INPUT=<uploaded relative input path>`; unsupported profiles and a missing reference path fail before submission.
6. Confirm the returned `prompt_id` occurs exactly once in `/queue` or `/history`.
7. Retrieve telemetry through `ssh-control.mjs copy-from`, then run `ssh-control.mjs close`.

Do not call plain `ssh` or `scp` after the master is established. Do not pass `$variables`, JSON, pipelines, or multiline PowerShell through the remote command line. Upload a `.ps1` or `.mjs` file and call it by path.

## Monitor-only rehearsal

Set `MONITOR_SELF_TEST_SECONDS=8` when running `start-monitor.mjs`. Success requires `monitor-ready.json`, remote `gpu.jsonl` and `system.jsonl`, a clean monitor exit, telemetry retrieval through the same master, and an explicit master close. This rehearsal never submits a ComfyUI prompt.

## Evidence

- `prompt-payload.json`, `journal.jsonl`, `prompt-id.txt`, `events.jsonl`, `history.json`, `result.json`
- Remote `gpu.jsonl`, `system.jsonl`, `monitor-state.json`
- Downloaded media, `ffprobe.json`, full-decode log, extracted frames/contact sheet, checksum

The monitor must dynamically rediscover the ComfyUI PID from the process that owns the 8188 listener. Command-line matching can select a venv launcher instead of the worker process and produces invalid CPU and memory evidence. Its interrupt path must verify the current running queue entry is the target prompt.

## PowerShell

PowerShell 7 is already installed, but Windows PowerShell 5.1 remains sufficient for the monitor. Upgrade only as a separate maintenance change with its own verification; it does not fix SSH connection churn, shell quoting, or a partially transmitted HTTP request body.

## Known baseline

Use 20 steps at 0.4 MP for the verified five-, eight-, and ten-second T2VA profiles. The 2026-08-20 five-second baseline completed in 227.174 seconds at 480×864/24 fps with 124 frames and AAC audio. Peak VRAM was 15,555/16,303 MiB, average GPU use 92.2%, peak temperature was 79°C, and SHA-256 was `9a880c53abbe1075d74e7f62fcbc93212dd98a21c5f7cc4b8a52563e107173bf`. The main visual defect was the rectangular soap becoming a soft white mass.

The ten-second T2VA scaling run completed in 679.618 seconds at 480×864/24 fps with 243 frames and AAC audio. Peak VRAM was 15,596 MiB, active GPU use averaged 97.1%, peak temperature was 78°C, and SHA-256 was `7e96ef5eabc3c01ce8604fe65d636cc361b267307b72d0ba738c095d9ad49c1b`. Product geometry degraded into segmented, softened edges and later produced a text-like top mark.

For a 15-second reference-image run, use the separate profile in [ref2va.md](ref2va.md); do not extend the 20-step T2VA baseline mechanically.
