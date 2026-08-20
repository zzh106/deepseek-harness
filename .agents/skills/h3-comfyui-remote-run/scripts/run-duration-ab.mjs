#!/usr/bin/env node
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { assertMonitorReadyRecord, assertUniquePromptMatch, decideRetry, findRunMatches } from './core.mjs'
import { buildPayload, buildRef2vaPayload, findVideoOutput, readPromptFile } from './workflow.mjs'

const execFileAsync = promisify(execFile)
const baseUrl = process.env.COMFY_URL ?? 'http://10.5.2.22:8188'
const user = process.env.COMFY_USER ?? 'zzh106_26fdc980-6382-40af-a864-6cce9a2663fc'
const baselinePayloadPath = process.env.BASELINE_PAYLOAD
const evidenceDir = process.env.EVIDENCE_DIR
const runId = process.env.RUN_ID
const monitorReadyFile = process.env.MONITOR_READY_FILE
const promptFile = process.env.PROMPT_FILE
const profile = process.env.H3_PROFILE ?? 't2va'
const referenceImage = process.env.REF_IMAGE_INPUT
if (!baselinePayloadPath || !evidenceDir || !runId || !monitorReadyFile || !promptFile) throw new Error('BASELINE_PAYLOAD, EVIDENCE_DIR, RUN_ID, MONITOR_READY_FILE, and PROMPT_FILE are required')
if (!['t2va', 'ref2va-15s'].includes(profile)) throw new Error(`unsupported H3_PROFILE: ${profile}`)
if (profile === 'ref2va-15s' && !referenceImage) throw new Error('REF_IMAGE_INPUT is required for H3_PROFILE=ref2va-15s')
await mkdir(evidenceDir, { recursive: true })

const monitorReady = JSON.parse(await readFile(monitorReadyFile, 'utf8'))
assertMonitorReadyRecord(monitorReady, runId, Date.now())

const prompt = await readPromptFile(promptFile)
const clientId = `codex-${runId}-${randomUUID()}`
const baselinePayload = JSON.parse(await readFile(baselinePayloadPath, 'utf8'))
const payload = profile === 'ref2va-15s'
  ? buildRef2vaPayload(baselinePayload, { runId, clientId, prompt, referenceImage })
  : buildPayload(baselinePayload, { runId, clientId, prompt })
const payloadPath = join(evidenceDir, 'prompt-payload.json')
const journalPath = join(evidenceDir, 'journal.jsonl')
const eventsPath = join(evidenceDir, 'events.jsonl')
await writeFile(payloadPath, JSON.stringify(payload, null, 2))
const log = async (type, data = {}) => appendFile(journalPath, `${JSON.stringify({ timestamp: new Date().toISOString(), run_id: runId, type, ...data })}\n`)

async function getJson(path) {
  const response = await fetch(`${baseUrl}${path}`, { headers: { 'comfy-user': user }, signal: AbortSignal.timeout(30_000) })
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`)
  return response.json()
}

const initialQueue = await getJson('/queue')
if ((initialQueue.queue_running?.length ?? 0) || (initialQueue.queue_pending?.length ?? 0)) throw new Error('queue is not empty')
await log('preflight-ok')
await log('monitor-ready-verified', { monitor_ready_file: monitorReadyFile, ready_at: monitorReady.ready_at })

let promptId = null
let wsTerminal = false
const ws = new WebSocket(`${baseUrl.replace(/^http/, 'ws')}/ws?clientId=${encodeURIComponent(clientId)}`)
ws.onmessage = async (event) => {
  if (typeof event.data !== 'string') return
  const message = JSON.parse(event.data)
  if (promptId && message.data?.prompt_id && message.data.prompt_id !== promptId) return
  await appendFile(eventsPath, `${JSON.stringify({ timestamp: new Date().toISOString(), run_id: runId, prompt_id: promptId, type: message.type, data: message.data })}\n`)
  if (message.type === 'execution_error' && /out of memory/i.test(JSON.stringify(message.data))) {
    const queue = await getJson('/queue')
    if (queue.queue_running?.[0]?.[1] === promptId) await fetch(`${baseUrl}/interrupt`, { method: 'POST' })
  }
  if (['execution_success', 'execution_error', 'execution_interrupted'].includes(message.type)) wsTerminal = true
}

for (let attempt = 1; attempt <= 3 && !promptId; attempt++) {
  await log('submit-attempt', { attempt, tool: 'curl' })
  try {
    const { stdout } = await execFileAsync('curl', ['-sS', '--connect-timeout', '5', '--max-time', '30', '-X', 'POST', `${baseUrl}/prompt`, '-H', 'Content-Type: application/json', '-H', `comfy-user: ${user}`, '--data-binary', `@${payloadPath}`])
    const submission = JSON.parse(stdout)
    if (!submission.prompt_id) throw new Error(`missing prompt_id: ${stdout}`)
    promptId = submission.prompt_id
    await log('submitted', { attempt, prompt_id: promptId, node_errors: submission.node_errors })
  } catch (error) {
    await log('submit-error', { attempt, error: error.message })
    await new Promise((resolve) => setTimeout(resolve, 2000))
    const [queue, history] = await Promise.all([getJson('/queue'), getJson('/history')])
    const matches = findRunMatches(runId, queue, history)
    const decision = decideRetry({ attempt, matches })
    await log('submit-reconcile', { attempt, matches, decision })
    if (matches.length > 1) throw new Error(`duplicate run_id matches: ${JSON.stringify(matches)}`)
    if (decision.action === 'recover') promptId = decision.promptId
    if (decision.action === 'stop') throw error
  }
}
if (!promptId) throw new Error('submission ended without prompt_id')
await writeFile(join(evidenceDir, 'prompt-id.txt'), `${promptId}\n`)
await new Promise((resolve) => setTimeout(resolve, 500))
{
  const [queue, history] = await Promise.all([getJson('/queue'), getJson('/history')])
  const matches = findRunMatches(runId, queue, history)
  assertUniquePromptMatch(matches, promptId)
  await log('post-submit-unique', { prompt_id: promptId, matches })
}

const started = Date.now()
let history = null
while (Date.now() - started <= 900_000) {
  const response = await getJson(`/history/${promptId}`)
  history = response[promptId] ?? null
  if (history?.status?.completed || wsTerminal) break
  await new Promise((resolve) => setTimeout(resolve, 2000))
}
if (!history) {
  const response = await getJson(`/history/${promptId}`)
  history = response[promptId] ?? null
}
await writeFile(join(evidenceDir, 'history.json'), JSON.stringify(history, null, 2))
if (history?.status?.status_str !== 'success') throw new Error(`generation failed: ${history?.status?.status_str ?? 'timeout'}`)

const output = findVideoOutput(history)
if (!output) throw new Error('video output missing')
const query = new URLSearchParams({ filename: output.filename, subfolder: output.subfolder ?? '', type: output.type ?? 'output' })
const response = await fetch(`${baseUrl}/view?${query}`, { headers: { 'comfy-user': user } })
if (!response.ok) throw new Error(`download failed: HTTP ${response.status}`)
const bytes = Buffer.from(await response.arrayBuffer())
const mediaPath = join(evidenceDir, output.filename.replaceAll('/', '_').replaceAll('\\', '_'))
await writeFile(`${mediaPath}.partial`, bytes)
await import('node:fs/promises').then(({ rename }) => rename(`${mediaPath}.partial`, mediaPath))
const result = { runId, promptId, clientId, profile, referenceImage: referenceImage ?? null, mediaPath, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), elapsedSeconds: (Date.now() - started) / 1000, output }
await writeFile(join(evidenceDir, 'result.json'), JSON.stringify(result, null, 2))
await log('success', { prompt_id: promptId, result })
ws.close()
console.log(JSON.stringify(result))
