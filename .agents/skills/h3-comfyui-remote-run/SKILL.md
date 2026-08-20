---
name: h3-comfyui-remote-run
description: Use when submitting, monitoring, recovering, or reviewing MiniMax H3 jobs on a remote Windows ComfyUI workstation, especially after SSH delays, HTTP submission timeouts, duplicate-risk retries, or incomplete GPU evidence.
metadata:
  version: "2.3.0"
---

# H3 ComfyUI Remote Run

Run H3 generations through ComfyUI HTTP while using SSH only to start already-uploaded scripts or retrieve evidence. The run is successful only when its unique identity, media, decode result, and telemetry agree.

## Required workflow

1. Generate a unique `run_id`; use it in the evidence directory and inject it into `extra_data.dsh_run_id`.
2. Check `/queue` by HTTP with the same `comfy-user` header used for generation. Do not submit while an unrelated prompt is running or pending.
3. Build the API-format workflow locally, store the requested prompt in a non-empty UTF-8 file, and assert frozen A/B parameters before upload.
4. Run `scripts/ssh-control.mjs ensure` once. It reuses a healthy ControlMaster or makes at most three initial handshakes with 5/15-second backoff; do not open direct SSH or SCP connections afterward.
5. Upload and retrieve files through `ssh-control.mjs copy-to` and `copy-from`. Run remote commands through `ssh-control.mjs run`; all three fail closed if the master socket is unavailable.
6. Start `scripts/start-monitor.mjs` with the same `SSH_CONTROL_PATH` and wait for its local `monitor-ready.json`. Run `scripts/run-duration-ab.mjs` with `PROMPT_FILE` pointing to the requested prompt; it rejects an unreadable or blank file and requires the fresh same-run marker.
7. Submit `/prompt` with curl and `--data-binary @payload.json`. Do not use Node `fetch` for POST on this workstation.
8. If POST times out or resets, wait two seconds, then query both `/queue` and `/history`, scanning `extra_data.dsh_run_id`. Recover a matching prompt; retry only when both contain no match. Stop after the third failed attempt.
9. Record WebSocket node/progress events plus GPU samples every second and system samples every three seconds. Every record includes `run_id` and, once known, `prompt_id`.
10. After terminal state and evidence retrieval, run `ssh-control.mjs close`, then decode and inspect the media.

Use [references/runbook.md](references/runbook.md) for commands, stop conditions, and evidence requirements. Reuse the scripts in `scripts/`; run their tests before changing behavior.

Read [references/ref2va.md](references/ref2va.md) before a reference-image job. It defines image upload, the verified 15-second profile, input hygiene, typography limits, and recovery after an interrupt.

Read [references/windows-openssh.md](references/windows-openssh.md) when a handshake, pre-authentication timeout, control socket, SCP, or `sshd` diagnosis is involved.

## Hard stops

- Eight minutes from preflight without entry into the queue.
- OOM; VRAM above 16,000 MiB for three samples; temperature above 85°C for 60 seconds; pagefile growth above 2 GiB; or execution beyond 15 minutes.
- More than one queue/history match for a `run_id`.
- More than two prompt-only A/B rounds.

Before interrupting, confirm the running queue entry has the current `prompt_id`. Do not upgrade nodes, models, PowerShell, drivers, or ComfyUI during a controlled A/B run.
