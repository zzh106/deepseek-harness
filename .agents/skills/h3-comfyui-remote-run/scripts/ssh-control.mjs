#!/usr/bin/env node
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFile, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const FALLBACK_DISABLED = [
  '-o', 'ConnectTimeout=2', '-o', 'ConnectionAttempts=1', '-o', 'PreferredAuthentications=none',
  '-o', 'PubkeyAuthentication=no', '-o', 'PasswordAuthentication=no', '-o', 'KbdInteractiveAuthentication=no',
]

export function backoffForAttempt(attempt) {
  return [5000, 15000, 30000][attempt - 1]
}

export function controlPathFor(target) {
  const key = createHash('sha256').update(target).digest('hex').slice(0, 12)
  return `/tmp/h3-ssh/${key}.sock`
}

export function buildMasterArgs({ target, controlPath }) {
  return [
    '-MNf', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=60', '-o', 'ConnectionAttempts=1',
    '-o', 'ServerAliveInterval=10', '-o', 'ServerAliveCountMax=6', '-o', 'ControlMaster=yes',
    '-o', 'ControlPersist=15m', '-o', `ControlPath=${controlPath}`, target,
  ]
}

export function buildCheckArgs({ target, controlPath }) {
  return ['-S', controlPath, '-O', 'check', target]
}

export function buildCloseArgs({ target, controlPath }) {
  return ['-S', controlPath, '-O', 'exit', target]
}

export function buildRemoteArgs({ target, controlPath, command }) {
  return ['-S', controlPath, '-o', 'BatchMode=yes', '-o', 'ControlMaster=no', ...FALLBACK_DISABLED, target, ...command]
}

export function buildScpArgs({ target, controlPath, source, destination, fromRemote = false, recursive = false }) {
  const common = ['-o', 'BatchMode=yes', '-o', 'ControlMaster=no', '-o', `ControlPath=${controlPath}`, ...FALLBACK_DISABLED]
  if (recursive) common.unshift('-r')
  return fromRemote
    ? [...common, `${target}:${source}`, destination]
    : [...common, source, `${target}:${destination}`]
}

export async function checkMaster({ target, controlPath, execFileFn = execFileAsync }) {
  await execFileFn('ssh', buildCheckArgs({ target, controlPath }))
}

export async function ensureMaster({ target, controlPath, execFileFn = execFileAsync, sleepFn = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), onEvent = () => {} }) {
  try {
    await checkMaster({ target, controlPath, execFileFn })
    onEvent({ type: 'master-reused', target, controlPath })
    return { reused: true, attempts: 0 }
  } catch {
    // A missing or dead socket is the expected entry into connection setup.
  }

  await mkdir(dirname(controlPath), { recursive: true })
  let lastError
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      onEvent({ type: 'master-attempt', attempt, target, controlPath })
      await execFileFn('ssh', buildMasterArgs({ target, controlPath }))
      await checkMaster({ target, controlPath, execFileFn })
      onEvent({ type: 'master-ready', attempt, target, controlPath })
      return { reused: false, attempts: attempt }
    } catch (error) {
      lastError = error
      onEvent({ type: 'master-error', attempt, target, controlPath, error: error.message })
      if (attempt < 3) await sleepFn(backoffForAttempt(attempt))
    }
  }
  throw new Error(`SSH master failed after three attempts: ${lastError?.message ?? 'unknown error'}`)
}

async function main() {
  const action = process.argv[2]
  const commandIndex = process.argv.indexOf('--')
  const command = commandIndex >= 0 ? process.argv.slice(commandIndex + 1) : []
  const target = process.env.SSH_TARGET ?? 'Administrator@10.5.2.22'
  const controlPath = process.env.SSH_CONTROL_PATH ?? controlPathFor(target)
  const evidenceDir = process.env.EVIDENCE_DIR
  const journalPath = evidenceDir ? join(evidenceDir, 'ssh-session.jsonl') : null
  const record = async (event) => {
    if (!journalPath) return
    await mkdir(evidenceDir, { recursive: true })
    await appendFile(journalPath, `${JSON.stringify({ timestamp: new Date().toISOString(), ...event })}\n`)
  }

  if (action === 'ensure') {
    const pending = []
    const result = await ensureMaster({ target, controlPath, onEvent: (event) => pending.push(record(event)) })
    await Promise.all(pending)
    console.log(JSON.stringify({ target, controlPath, ...result }))
    return
  }
  if (action === 'check') {
    await checkMaster({ target, controlPath })
    console.log(JSON.stringify({ target, controlPath, healthy: true }))
    return
  }
  if (action === 'close') {
    await execFileAsync('ssh', buildCloseArgs({ target, controlPath }))
    await record({ type: 'master-closed', target, controlPath })
    console.log(JSON.stringify({ target, controlPath, closed: true }))
    return
  }
  if (action === 'run') {
    if (command.length === 0) throw new Error('run requires command arguments after --')
    await checkMaster({ target, controlPath })
    const result = await execFileAsync('ssh', buildRemoteArgs({ target, controlPath, command }), { maxBuffer: 16 * 1024 * 1024 })
    process.stdout.write(result.stdout)
    process.stderr.write(result.stderr)
    return
  }
  if (action === 'copy-to' || action === 'copy-from') {
    const source = process.argv[3]
    const destination = process.argv[4]
    const recursive = process.argv.includes('--recursive')
    if (!source || !destination) throw new Error(`${action} requires source and destination`)
    await checkMaster({ target, controlPath })
    const args = action === 'copy-from'
      ? buildScpArgs({ target, controlPath, source, destination, fromRemote: true, recursive })
      : buildScpArgs({ target, controlPath, source, destination, recursive })
    await execFileAsync('scp', args, { maxBuffer: 16 * 1024 * 1024 })
    await record({ type: action, target, controlPath, source, destination, recursive })
    return
  }
  throw new Error('usage: ssh-control.mjs ensure|check|close|run|copy-to|copy-from')
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
