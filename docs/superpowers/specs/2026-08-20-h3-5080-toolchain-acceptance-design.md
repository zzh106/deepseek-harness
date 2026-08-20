# H3-5080-01 Toolchain Acceptance Design

English | [中文](2026-08-20-h3-5080-toolchain-acceptance-design.zh.md)

## Purpose

This design defines the work required to make the existing DAM, ComfyUI, and MiniMax H3 installation on `H3-5080-01` reliably generate and register 8-second and 15-second short videos. The acceptance run preserves the installed ComfyUI and Goohai source trees, avoids optional acceleration changes, and produces recoverable evidence for each remote change.

## Scope

The work may modify `D:\dam` scripts, workflow templates, documentation, and service configuration. It may restart the DAM and ComfyUI services and disable a confirmed duplicate scheduled task after video acceptance succeeds.

The work does not install SageAttention, enable the fast workflow, upgrade Goohai or ComfyUI, use the partially converted Turbo LoRA, modify the existing ComfyUI or Goohai source patches, delete scheduled tasks, reboot Windows, add distributed generation, or implement the DeepSeek Harness provider.

## Existing System

ComfyUI 0.33.0 runs on Windows 11 with an RTX 5080 16GB, PyTorch 2.13.0+cu130, CUDA 13.0, DynamicVRAM, and low-VRAM mode. The standard Goohai H3 workflow has completed at least one task without an out-of-memory error. The installed fast workflow cannot run because its SageAttention dependency is absent.

DAM exposes an unauthenticated LAN HTTP service on port 3456. Its runner exports an API-format H3 workflow, sends it to ComfyUI with a valid `comfy-user` header, polls history, downloads output, and records the output path. The runner uses a fixed 30-minute timeout and has no durable prompt journal, recovery entry point, idempotent writeback, or single-instance protection.

## Safety and Recovery

Before the first write, the operator records the active ComfyUI process command line, listener, scheduled-task XML, service commands, package versions, model metadata, and Git status and diffs for ComfyUI and Goohai. No operation may alter the ComfyUI or Goohai working trees.

The operator creates a consistent DAM SQLite snapshot that includes committed WAL data. The snapshot must pass `PRAGMA integrity_check`, and the recovery instructions must state how to stop DAM, restore the snapshot, and restart DAM. Timestamped copies protect the DAM runner, workflow template, documentation, and service configuration. Scheduled tasks are exported before any state change and are disabled rather than deleted.

Acceptance artifacts use a timestamped directory separate from ordinary ComfyUI output. Logs must omit credentials and complete private prompts.

## Runner Behavior

The runner resolves the ComfyUI URL, ComfyUI user ID, polling interval, task timeout, and output directory from validated configuration. Missing or invalid values fail before task submission. H3 timeouts are configurable per invocation; reaching a polling deadline records a recoverable waiting state and does not mark the ComfyUI task failed or interrupt it.

Before submission, the runner rejects UI-format workflows, unresolved `__[A-Z0-9_]+__` placeholders, unavailable node classes, unavailable model names, invalid user selection, insufficient disk space, an unhealthy GPU, and references to the Turbo LoRA. A submitted task is a real task: the implementation must not rely on submitting and immediately deleting a prompt as a dry run because an idle server can start it before deletion.

Immediately after `/prompt` returns, the runner writes a durable journal containing the prompt ID, DAM asset ID, seed, requested duration, start time, workflow checksum, and output destination. A resume command continues polling by prompt ID without submitting a second task.

Downloads first write a temporary file. The runner verifies the completed file before atomically renaming it. DAM writeback is idempotent by prompt ID. A verified output whose writeback fails remains in a pending-writeback journal and can be retried without creating another DAM result.

The runner uses a process lock that rejects a second active instance and recovers a stale lock after confirming its recorded process is absent.

## Cancellation

Queued work may be deleted by prompt ID. Running work may use ComfyUI's global interrupt only after the runner confirms that the current running prompt is the prompt owned by the caller. A polling timeout never cancels a task automatically.

## Execution Sequence

The operator first performs read-only inspection and backups, then implements and tests runner reliability without changing the running ComfyUI process or scheduled tasks. Static workflow, node, model, user, disk, and GPU checks run before the first prompt.

The operator reads duration constraints from the installed Goohai node metadata. If 5-, 8-, 10-, and 15-second durations are supported, generation proceeds as 5-second exploration, 8-second formal acceptance, 10-second scaling observation, and 15-second formal acceptance. If only 8 and 15 seconds are supported, generation proceeds directly through those two formal runs. Tasks run serially on the GPU.

The 15-second run may be attempted twice. A third blind retry is prohibited. The runner preserves a failed task's prompt ID, logs, and output state for diagnosis.

Scheduled-task changes occur only after both formal videos pass. The operator identifies the task that owns the verified launch command, disables the duplicate without deleting it, verifies a manual service launch, verifies the retained scheduled-task launch, restarts DAM and ComfyUI at service level, and completes a low-cost post-restart end-to-end run. Windows remains running throughout the acceptance window.

## Acceptance

The 8-second and 15-second formal videos must each meet all of these conditions:

- `/prompt` returns no node errors and history reports successful completion.
- The output exists in the acceptance directory and exceeds a documented minimum size.
- `ffprobe` reports a video stream, an audio stream, readable resolution, frame rate, codec, and container duration.
- Video duration is within the greater of 0.5 seconds or 5 percent of the requested duration.
- Audio duration differs from video duration by no more than 0.5 seconds.
- A complete decode finishes without an error.
- DAM contains one result for the prompt ID, and retrying writeback does not create a duplicate.
- Downloading the result through DAM produces the same byte length and checksum as the accepted output.
- The report records prompt ID, DAM asset and result IDs, seed, requested duration, start and finish times, elapsed time, workflow checksum, output checksum, relevant code-state hashes, disk space, and GPU and system-memory observations.

After service restarts, health endpoints, node availability, user selection, and a low-cost end-to-end task must succeed.

## Failure Rules

If the known standard workflow cannot be reproduced, the operator stops feature work, restores the backed-up runner and template when relevant, and diagnoses the existing path. If the 15-second run fails twice, the operator preserves the successful shorter results and produces a failure report rather than starting a third long task.

If DAM data integrity, service recovery, or scheduled-task ownership cannot be established, the operator leaves the current services and tasks unchanged and reports the blocking evidence.

## Deferred Work

Authentication, network restriction, SageAttention, fast-workflow validation, Goohai upgrades, T8 nodes, distributed execution, performance tuning, Windows reboot testing, and a DeepSeek Harness ComfyUI provider remain outside this acceptance run.
