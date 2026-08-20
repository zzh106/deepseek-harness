# Agent Note: Fail-closed SSH reuse for H3 remote runs

Status: implemented

English | [中文](2026-08-20-h3-comfyui-remote-run-controlmaster.zh.md)

## Problem

Windows OpenSSH on the H3 ComfyUI workstation can stall or close new connections during pre-authentication. A generation workflow that opens independent SSH and SCP connections can spend tens of minutes reconnecting, silently fall back to a new handshake after a control socket disappears, or submit a GPU job before resource monitoring has started. An uncertain HTTP submission retry can also create duplicate ComfyUI prompts.

## Decision

The `h3-comfyui-remote-run` skill establishes one SSH ControlMaster with at most three initial handshakes and 5/15-second backoff. Remote commands and file copies require that existing control socket and fail closed when it is absent. The workflow uses SSH only to launch uploaded scripts and retrieve evidence; ComfyUI submission and queue reconciliation use HTTP.

Monitoring uses the same ComfyUI user ID as generation and writes a same-run readiness marker only after the first GPU and system samples exist. The generation runner rejects a missing, stale, or wrong-run marker. Every submission carries a unique run ID; after an uncertain POST result, the runner waits two seconds and searches both queue and history for that ID before retrying. More than one match stops the run.

## Verification

Node tests cover control-socket argument construction, initial-handshake retry limits, socket reuse, fail-closed commands and copies, readiness-marker validation, run-ID reconciliation, duplicate refusal, monitoring paths, and frozen A/B parameters. The skill validator checks its metadata and resource layout.

## Alternatives considered

**Open a new SSH connection for every operation.** This repeats the unreliable pre-authentication path, increases startup latency, and allows later commands to fail independently after a generation has already been submitted.

**Let SSH or SCP fall back when the control socket is missing.** An implicit fallback hides loss of the monitored session and reintroduces duplicate handshakes, so commands and copies fail closed instead.

**Submit first and attach monitoring afterward.** A short H3 task can begin before telemetry exists, leaving no reliable resource evidence. The readiness marker therefore blocks submission.

**Retry an uncertain POST immediately.** The first request may have reached ComfyUI even when the client saw a reset or empty response. Queue-and-history reconciliation by run ID precedes any retry.

## Consequences

Remote runs stop instead of degrading to an unmonitored or duplicate-risk path. A failed initial ControlMaster remains an external workstation or network incident and may require Windows console or RDP access to restart or diagnose `sshd`. The workflow adds a readiness file, a unique run ID, and explicit connection teardown, but makes retry and evidence behavior deterministic.
