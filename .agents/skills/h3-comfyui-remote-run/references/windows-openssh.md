# Windows OpenSSH interaction

## Observed failure

H3-5080-01 records `ssh_dispatch_run_fatal: Connection ... timed out [preauth]`. Client traces can stop while waiting for `SSH2_MSG_KEX_ECDH_REPLY`, before authentication or PowerShell starts. Effective server settings retain `MaxStartups 10:30:100`; the log contains timeouts rather than MaxStartups drop messages. Twenty ordinary pings and 1200/1400-byte don't-fragment probes completed without packet loss, so basic reachability and MTU are not the active explanation.

One ControlMaster connection supported repeated commands without another key exchange. Treat the unstable initial handshake as a bounded external failure: retry only master creation, then reuse it for every command and transfer.

Forcing `curve25519-sha256` produced the same disconnect while waiting for `SSH2_MSG_KEX_ECDH_REPLY`, so changing the client KEX algorithm does not resolve the failure. The first v2 live check exhausted all three permitted master attempts and stopped without opening a monitor or submitting a prompt.

## Client rules

- Use `ssh-control.mjs ensure` once per work period.
- Initial master attempts are limited to three. Preserve `ssh-session.jsonl`; do not add unbounded retries.
- Remote commands and SCP disable standalone authentication. A missing control socket therefore fails instead of silently opening a fresh connection.
- Do not run SSH operations in parallel. The monitor owns the remote channel until it exits; retrieve telemetry afterward.
- Close the master explicitly after evidence retrieval. `ControlPersist=15m` is a crash fallback, not the normal shutdown path.

## Server maintenance boundary

Do not change `MaxStartups`, `LoginGraceTime`, ciphers, KEX algorithms, PowerShell, or the sshd service during a controlled generation. If the client-side master cannot be established in three attempts, collect the OpenSSH Operational log and full `ssh -vv` output, then diagnose the network path or sshd separately. Configuration changes require a backup, `sshd.exe -t`, a rollback command, and an out-of-band recovery path before restarting the service.

When every fresh handshake fails after a previously healthy master closes, restart `sshd` only from the Windows console, RDP, or another recovery channel. Confirm port 22 is listening and complete the monitor-only rehearsal before returning to generation work.
