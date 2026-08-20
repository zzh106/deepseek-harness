#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { appendFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildRemoteArgs, checkMaster } from './ssh-control.mjs'

export function buildMonitorCommand(runId, selfTestSeconds = 0, comfyUser) {
  if (!comfyUser) throw new Error('Comfy user is required')
  const command = [
    'powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass',
    '-File', 'D:/dam/system-sampler.ps1', '-RunId', runId,
    '-OutputDir', `D:/dam/telemetry/${runId}`,
    '-ComfyUser', comfyUser,
  ]
  if (selfTestSeconds > 0) command.push('-SelfTestSeconds', String(selfTestSeconds))
  return command
}

async function main() {
  const runId = process.env.RUN_ID
  const evidenceDir = process.env.EVIDENCE_DIR
  const host = process.env.SSH_TARGET ?? 'Administrator@10.5.2.22'
  const controlPath = process.env.SSH_CONTROL_PATH
  const comfyUser = process.env.COMFY_USER
  const selfTestSeconds = Number(process.env.MONITOR_SELF_TEST_SECONDS ?? 0)
  if (!runId || !evidenceDir || !controlPath || !comfyUser) throw new Error('RUN_ID, EVIDENCE_DIR, SSH_CONTROL_PATH, and COMFY_USER are required')
  if (!Number.isInteger(selfTestSeconds) || selfTestSeconds < 0) throw new Error('MONITOR_SELF_TEST_SECONDS must be a non-negative integer')
  await mkdir(evidenceDir, { recursive: true })
  await checkMaster({ target: host, controlPath })
  const markerPath = join(evidenceDir, 'monitor-ready.json')
  const stderrPath = join(evidenceDir, 'ssh-monitor.stderr.log')
  const remoteOutput = `D:/dam/telemetry/${runId}`
  const child = spawn('ssh', buildRemoteArgs({ target: host, controlPath, command: buildMonitorCommand(runId, selfTestSeconds, comfyUser) }), { stdio: ['ignore', 'pipe', 'pipe'] })

  let buffered = ''
  let ready = false
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', async (chunk) => {
    buffered += chunk
    let newline
    while ((newline = buffered.indexOf('\n')) >= 0) {
      const line = buffered.slice(0, newline).trim()
      buffered = buffered.slice(newline + 1)
      if (!ready && line.startsWith(`MONITOR_READY run_id=${runId} `)) {
        const marker = { run_id: runId, ready_at: new Date().toISOString(), remote_output_dir: remoteOutput, handshake: line, ssh_control_path: controlPath }
        await writeFile(markerPath, JSON.stringify(marker, null, 2))
        ready = true
        console.log(`MONITOR_READY_FILE=${markerPath}`)
      }
    }
  })
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk) => appendFile(stderrPath, chunk))

  child.on('exit', (code, signal) => {
    if (!ready) console.error('monitor exited before MONITOR_READY')
    process.exitCode = ready && code === 0 ? 0 : (code ?? (signal ? 1 : 0))
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
