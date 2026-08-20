# H3-5080-01 Toolchain Acceptance Implementation Plan

English | [中文](2026-08-20-h3-5080-toolchain-acceptance.zh.md)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the existing DAM and ComfyUI installation on H3-5080-01 reliably generate, validate, download, and register 8-second and 15-second MiniMax H3 videos.

**Architecture:** Preserve the known Goohai standard workflow and add reliability around the existing DAM runner: validated configuration and workflow inputs, durable per-prompt journals, resumable polling, atomic downloads, and idempotent DAM writeback. Back up every mutable remote artifact before replacement, run the GPU tasks serially, and defer scheduled-task changes until both formal videos pass.

**Tech Stack:** Windows 11 PowerShell, Node.js 24 built-in test runner and SQLite, ComfyUI HTTP API, DAM HTTP API, ffprobe, NVIDIA CLI tools.

**Spec:** `docs/superpowers/specs/2026-08-20-h3-5080-toolchain-acceptance-design.md`

## Global Constraints

- Do not modify the ComfyUI or Goohai source trees or their existing local patches.
- Do not install SageAttention, upgrade nodes, enable the fast workflow, use the Turbo LoRA, delete scheduled tasks, or reboot Windows.
- Back up and verify DAM data before the first remote write.
- Do not log credentials or complete private prompts.
- Run only one GPU generation task at a time.
- Do not submit a prompt solely to delete it as a validation technique.

---

### Task 1: Capture Evidence and Recoverable Backups

**Files:**
- Create remotely: `D:\dam\backups\h3-acceptance-<timestamp>\inventory.txt`
- Create remotely: `D:\dam\backups\h3-acceptance-<timestamp>\rollback.ps1`
- Create remotely: `D:\dam\backups\h3-acceptance-<timestamp>\comfyui.xml`
- Create remotely: `D:\dam\backups\h3-acceptance-<timestamp>\ComfyUI-H3-AutoStart.xml`
- Copy remotely: `D:\dam\scripts\comfyui-run.mjs`
- Copy remotely: `D:\dam\workflow\minimax-h3.template.json`
- Copy remotely: the resolved DAM SQLite database using a consistent SQLite backup

**Interfaces:**
- Consumes: Existing DAM, ComfyUI, scheduled tasks, and SQLite state.
- Produces: A timestamped backup directory whose `rollback.ps1` restores every mutable artifact used by later tasks.

- [ ] **Step 1: Record current state without mutation**

Record the active ComfyUI and DAM process command lines, TCP listeners for ports 8188 and 3456, scheduled-task definitions and states, ComfyUI and Goohai Git status and diffs, Node and Python versions, installed packages, GPU state, disk free space, model file sizes, and SHA-256 hashes of the DAM runner and workflow template.

- [ ] **Step 2: Resolve the live SQLite database path and backup capability**

Read DAM configuration and process metadata without printing `.env` values. Determine whether Node's built-in SQLite API, an installed `sqlite3` executable, or a brief DAM shutdown is required for a consistent snapshot.

- [ ] **Step 3: Create a consistent database snapshot**

Use SQLite `.backup` or `VACUUM INTO` while DAM is running when supported. Otherwise stop DAM, copy the database plus WAL state, and immediately restart DAM. Never copy only the main database while WAL writes may be pending.

- [ ] **Step 4: Verify backup integrity**

Run `PRAGMA integrity_check` against the snapshot and verify that its aggregate asset and recipe counts match the live `/api/stats` response.

- [ ] **Step 5: Write and dry-run rollback instructions**

Write exact commands for stopping DAM, restoring its database and files, re-enabling either scheduled task, restoring the runner and template, and restarting DAM and ComfyUI. Restore copies into a temporary verification directory and compare their hashes with the backups.

### Task 2: Add Runner Unit Tests and Reliability Modules

**Files:**
- Create remotely: `D:\dam\scripts\lib\comfyui-run-state.mjs`
- Create remotely: `D:\dam\scripts\lib\comfyui-validation.mjs`
- Create remotely: `D:\dam\tests\comfyui-run-state.test.mjs`
- Create remotely: `D:\dam\tests\comfyui-validation.test.mjs`
- Modify remotely: `D:\dam\scripts\comfyui-run.mjs`

**Interfaces:**
- Consumes: Existing DAM runner behavior and the API-format workflow object.
- Produces: `resolveRunConfig(env, args)`, `validateWorkflow(workflow, objectInfo)`, `createRunJournal(data)`, `transitionRunJournal(journal, event)`, `acquireRunLock(path)`, and `releaseRunLock(lock)`.

- [ ] **Step 1: Copy the remote runner into a local temporary patch workspace**

Use `scp` to copy the runner and relevant DAM modules to a timestamped directory under `/tmp`, preserving the remote backup from Task 1.

- [ ] **Step 2: Write failing configuration and workflow tests**

Cover missing `COMFYUI_URL`, missing `COMFY_USER`, invalid polling and timeout values, UI-format workflows, unresolved placeholders, missing node classes, missing model names, and Turbo LoRA references. Run `node --test tests/comfyui-validation.test.mjs` and verify the new cases fail before implementation.

- [ ] **Step 3: Implement validated configuration and workflow checks**

Make configuration resolution explicit and return typed plain objects. Validate all workflow node classes against `/object_info`, model names against loader options, unresolved placeholders with `/__[A-Z0-9_]+__/`, and the excluded Turbo LoRA filename.

- [ ] **Step 4: Write failing journal transition tests**

Cover `submitted`, `running`, `waiting`, `output-ready`, `writeback-pending`, `complete`, and `failed` states. Prove that a polling deadline produces `waiting`, not `failed`, and that a prompt ID is required before polling begins.

- [ ] **Step 5: Implement durable journal transitions**

Write journals through a temporary file followed by atomic rename. Persist prompt ID, DAM asset ID, seed, duration, timestamps, workflow checksum, output destination, current state, and last error without storing the full prompt.

- [ ] **Step 6: Write failing lock tests**

Cover an active lock, a stale lock whose process is absent, and lock release. Run the focused test and verify failure before implementation.

- [ ] **Step 7: Implement single-instance locking**

Store PID and creation time in the lock. Reject a second active runner and reclaim only a lock whose recorded PID is absent.

- [ ] **Step 8: Run focused tests**

Run `node --test tests/comfyui-validation.test.mjs tests/comfyui-run-state.test.mjs` and require zero failures before uploading any patched file.

- [ ] **Step 9: Upload the patched modules and runner**

Use `scp` to upload to temporary remote names, compare SHA-256 hashes, then atomically rename them into place. Do not replace the backed-up originals until all local tests pass.

### Task 3: Add Resumable Polling, Atomic Download, and Idempotent Writeback

**Files:**
- Create remotely: `D:\dam\scripts\lib\comfyui-client.mjs`
- Create remotely: `D:\dam\scripts\lib\dam-writeback.mjs`
- Create remotely: `D:\dam\tests\comfyui-client.test.mjs`
- Create remotely: `D:\dam\tests\dam-writeback.test.mjs`
- Modify remotely: `D:\dam\scripts\comfyui-run.mjs`

**Interfaces:**
- Consumes: Run configuration and journal functions from Task 2.
- Produces: `submitPrompt(workflow, config)`, `pollPrompt(promptId, config, journal)`, `resumePrompt(promptId, config)`, `downloadOutput(output, destination)`, and `writeBackOnce(result, damClient)`.

- [ ] **Step 1: Write failing HTTP-client tests with a local mock server**

Cover prompt submission, immediate journal persistence, node errors, history success, execution errors, a recoverable polling deadline, resume without resubmission, interrupted HTTP requests, and output discovery across videos, gifs, and images.

- [ ] **Step 2: Implement submission and resumable polling**

Persist the returned prompt ID before the first history request. Add `--resume <prompt-id>` and `--resume-journal <path>` modes that never call `/prompt`.

- [ ] **Step 3: Write failing atomic-download tests**

Prove that a failed stream leaves no accepted output, a successful stream is renamed only after completion, and an existing accepted file is not silently overwritten.

- [ ] **Step 4: Implement atomic download and checksum recording**

Download to `<destination>.partial`, close and verify the stream, compute SHA-256, then atomically rename to the final destination.

- [ ] **Step 5: Write failing idempotent-writeback tests**

Call writeback twice with the same prompt ID and require one DAM result. Cover a failed HTTP write leaving a pending journal and a later retry moving it to done.

- [ ] **Step 6: Implement pending and done writeback journals**

Use `D:\dam\run-state\pending-writeback` and `D:\dam\run-state\done`. Query DAM by prompt ID before writing; retry pending records without reopening SQLite directly.

- [ ] **Step 7: Run the focused test set and upload atomically**

Run the four runner test files, upload temporary remote files, verify hashes, and rename them into place.

### Task 4: Preflight the Live Workstation

**Files:**
- Create remotely: `D:\dam\acceptance\<timestamp>\preflight.json`
- Create remotely: `D:\dam\acceptance\<timestamp>\preflight.txt`

**Interfaces:**
- Consumes: Patched runner, ComfyUI `/system_stats` and `/object_info`, DAM `/api/stats`, NVIDIA state, disk state, and workflow template.
- Produces: A machine-readable preflight result that authorizes or blocks prompt submission.

- [ ] **Step 1: Validate services and user selection**

Require successful DAM stats, ComfyUI system stats, and object-info requests with the configured `comfy-user`. Confirm that no `Unknown user` error appears in the new log window.

- [ ] **Step 2: Validate workflow and duration options**

Confirm all ten template classes, required model filenames, supported duration values, absence of unresolved placeholders after export, and absence of the Turbo LoRA.

- [ ] **Step 3: Validate capacity and exclusivity**

Require at least 20GB free in the output filesystem, a healthy `nvidia-smi`, no unrelated compute process on the GPU, one ComfyUI listener on 8188, and one active runner lock owner.

- [ ] **Step 4: Choose the generation ladder**

Use 5→8→10→15 seconds when all values are supported; otherwise use 8→15 seconds. Record the chosen sequence and per-run timeout in `preflight.json`.

### Task 5: Run Formal Video Acceptance

**Files:**
- Create remotely: `D:\dam\acceptance\<timestamp>\runs\<prompt-id>.json`
- Create remotely: `D:\dam\acceptance\<timestamp>\media\<prompt-id>.mp4`
- Create remotely: `D:\dam\acceptance\<timestamp>\ffprobe\<prompt-id>.json`

**Interfaces:**
- Consumes: Preflight result and the validated DAM runner.
- Produces: Accepted 8-second and 15-second videos, DAM records, checksums, and per-run evidence.

- [ ] **Step 1: Run the exploratory duration when supported**

Run the 5-second exploratory task only when supported. Verify prompt completion, output download, basic ffprobe readability, and one DAM writeback before proceeding.

- [ ] **Step 2: Run the 8-second formal task**

Submit one 8-second task, persist its prompt ID, poll or resume until terminal state, download atomically, and write back once.

- [ ] **Step 3: Verify the 8-second artifact**

Require video and audio streams, video duration tolerance of `max(0.5 seconds, requested duration × 0.05)`, audio/video duration difference no greater than 0.5 seconds, a complete decode with `ffmpeg -v error -i <file> -f null -`, a stable checksum, one DAM result, and a checksum-identical DAM download.

- [ ] **Step 4: Run the 10-second scaling task when supported**

Record elapsed time, peak VRAM, system-memory observations, and the scaling ratio from the 8-second task. Use the evidence to choose the 15-second timeout without lowering it below the configured safety floor.

- [ ] **Step 5: Run the 15-second formal task**

Submit one 15-second task and apply the same durable state, download, and writeback behavior. Permit one evidence-driven retry after diagnosis; do not start a third attempt.

- [ ] **Step 6: Verify the 15-second artifact**

Apply the same stream, duration, decode, checksum, idempotency, and DAM-download requirements as the 8-second artifact.

### Task 6: Consolidate Startup and Verify Recovery

**Files:**
- Modify remotely: Scheduled tasks `comfyui` and `ComfyUI-H3-AutoStart` by disabling only the confirmed duplicate
- Create remotely: `D:\dam\acceptance\<timestamp>\startup-verification.txt`

**Interfaces:**
- Consumes: Two accepted formal videos and the Task 1 scheduled-task backups.
- Produces: One verified ComfyUI startup path and service-level restart evidence.

- [ ] **Step 1: Identify the retained startup path**

Compare the proven active process command line with both exported task definitions. Select the task that reproduces the accepted launch flags.

- [ ] **Step 2: Disable the duplicate without deleting it**

Disable only the other scheduled task and record the exact re-enable command in the acceptance directory.

- [ ] **Step 3: Verify manual ComfyUI launch**

Stop the current ComfyUI process through its normal service or task mechanism, launch the retained command manually, and require healthy system-stats, object-info, and valid user selection.

- [ ] **Step 4: Verify scheduled launch**

Stop the manual instance, run the retained scheduled task, confirm one listener on 8188 and the exact expected command line, and repeat health checks.

- [ ] **Step 5: Restart DAM and run post-restart end-to-end validation**

Restart DAM at service level, verify `/api/stats`, and run the lowest supported duration through the complete runner, ffprobe, and DAM writeback path.

### Task 7: Produce the Acceptance and Rollback Report

**Files:**
- Create remotely: `D:\dam\acceptance\<timestamp>\ACCEPTANCE.md`
- Create locally: `docs/superpowers/reports/2026-08-20-h3-5080-toolchain-acceptance.md`

**Interfaces:**
- Consumes: Backups, preflight, run journals, media checksums, ffprobe output, DAM records, and startup verification.
- Produces: A concise go/no-go result and exact recovery instructions.

- [ ] **Step 1: Write the remote evidence index**

Record each prompt ID, DAM asset and result ID, seed, duration, start and finish times, elapsed time, workflow checksum, output checksum, ffprobe result, code-state hashes, capacity observations, and restart result.

- [ ] **Step 2: State acceptance without weakening failures**

Mark 8 seconds and 15 seconds independently as pass or fail. A successful shorter task does not convert a failed 15-second task into overall acceptance.

- [ ] **Step 3: Verify rollback instructions one final time**

Confirm that every modified file and task has a backed-up source and an exact restore or re-enable command. Do not perform rollback after successful acceptance.

- [ ] **Step 4: Copy the sanitized report into the local workspace**

Exclude credentials, private prompts, asset contents, and Windows-only absolute media paths that the local reader cannot access. Link the local report to the approved design and Fable 5 handoff.

- [ ] **Step 5: Run final local documentation checks**

Run `git diff --check` for the local report and plan. Run repository documentation gates only if the report is retained as a repository deliverable.
