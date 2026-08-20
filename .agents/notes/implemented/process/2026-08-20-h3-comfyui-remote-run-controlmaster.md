# Agent Note: Fail-closed SSH reuse for H3 remote runs

Status: implemented

English | [中文](2026-08-20-h3-comfyui-remote-run-controlmaster.zh.md)

## Problem

Windows OpenSSH on the H3 ComfyUI workstation can stall or close new connections during pre-authentication. A generation workflow that opens independent SSH and SCP connections can spend tens of minutes reconnecting, silently fall back to a new handshake after a control socket disappears, or submit a GPU job before resource monitoring has started. An uncertain HTTP submission retry can also create duplicate ComfyUI prompts. Reference-image runs add input-upload, watermark-replication, mode-selection, and long-duration resource risks that a text-only baseline does not cover.

## Decision

The `h3-comfyui-remote-run` skill establishes one SSH ControlMaster with at most three initial handshakes and 5/15-second backoff. Remote commands and file copies require that existing control socket and fail closed when it is absent. The workflow uses SSH only to launch uploaded scripts and retrieve evidence; ComfyUI submission and queue reconciliation use HTTP.

Monitoring uses the same ComfyUI user ID as generation and writes a same-run readiness marker only after the first GPU and system samples exist. The sampler identifies the ComfyUI process from the owner of the 8188 listener; command-line matching can select a venv launcher whose CPU and memory counters do not represent the worker. The generation runner rejects a missing, stale, or wrong-run marker, requires a readable non-empty UTF-8 prompt file, preserves its text exactly, and derives output identity from the validated workflow duration. Every submission carries a unique run ID; after an uncertain POST result, the runner waits two seconds and searches both queue and history for that ID before retrying. More than one match stops the run.

Reference images are sanitized before upload because visual marks in the input can survive negative prompting. The uploaded ComfyUI input path, original and sanitized checksums, and actual Ref2VA fields remain with the evidence. The validated 15-second profile uses `all_reference`, `ref2va`, `<Picture 1>`, strict prompt tags, 16:9 at 0.4 MP, 10 steps, and CFG 4.5. It produces a low-resolution master for a separate upscale and finishing stage. Exact titles, subtitles, and small Japanese text are added deterministically after generation.

An interrupted execution does not resume from a checkpoint. Recovery captures evidence, closes the ControlMaster, confirms an empty queue, and starts a new run ID with a fresh monitor readiness marker. Persistent empty submission replies with no queue or history match stop at the normal retry limit and are treated as workstation recovery state.

## Verification

Node tests cover control-socket argument construction, initial-handshake retry limits, socket reuse, fail-closed commands and copies, readiness-marker validation, run-ID reconciliation, duplicate refusal, monitoring paths, prompt-file preservation and validation, duration-aware output identity, frozen A/B parameters, and the 15-second Ref2VA fields. An eight-second live sampler rehearsal verifies that the recorded ComfyUI PID equals the 8188 listener owner and produces non-zero process memory counters. Five-, eight-, and ten-second live runs verify duration-specific output labels. A 15-second Ref2VA run verifies the reference mode at 864×480/24 fps with clean full decode and recorded resource peaks. The skill validator and an independent forward scenario check its metadata, resource layout, and coworker-facing operating guidance.

## Alternatives considered

**Open a new SSH connection for every operation.** This repeats the unreliable pre-authentication path, increases startup latency, and allows later commands to fail independently after a generation has already been submitted.

**Let SSH or SCP fall back when the control socket is missing.** An implicit fallback hides loss of the monitored session and reintroduces duplicate handshakes, so commands and copies fail closed instead.

**Submit first and attach monitoring afterward.** A short H3 task can begin before telemetry exists, leaving no reliable resource evidence. The readiness marker therefore blocks submission.

**Retry an uncertain POST immediately.** The first request may have reached ComfyUI even when the client saw a reset or empty response. Queue-and-history reconciliation by run ID precedes any retry.

**Rely on negative prompting to remove a reference watermark.** The model reproduced a watermark embedded in the reference despite an explicit negative instruction, so the input is sanitized before upload.

**Ask H3 to render exact delivery text.** Large generated typography is useful as composition, but exact Japanese copy is not dependable. Deterministic post-production owns delivery text.

## Consequences

Remote runs stop instead of degrading to an unmonitored, wrong-prompt, duplicate-risk, or contaminated-reference path. A failed initial ControlMaster remains an external workstation or network incident and may require Windows console or RDP access to restart or diagnose `sshd`. The workflow adds a prompt file, readiness file, unique run ID, reference sanitization record, and explicit connection teardown, but makes prompt selection, retry, recovery, and evidence behavior deterministic.
