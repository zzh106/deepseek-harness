import assert from 'node:assert/strict'

function promptRunId(entry) {
  const prompt = entry?.prompt ?? entry
  if (!Array.isArray(prompt)) return undefined
  return prompt[3]?.dsh_run_id
}

export function findRunMatches(runId, queue, history) {
  const matches = []
  for (const location of ['queue_running', 'queue_pending']) {
    for (const entry of queue?.[location] ?? []) {
      if (promptRunId(entry) === runId) {
        matches.push({ location, promptId: entry[1] })
      }
    }
  }
  for (const [promptId, entry] of Object.entries(history ?? {})) {
    if (promptRunId(entry) === runId) {
      matches.push({ location: 'history', promptId })
    }
  }
  return matches
}

export function decideRetry({ attempt, matches }) {
  if (matches.length > 0) {
    return { action: 'recover', promptId: matches[0].promptId }
  }
  if (attempt >= 3) {
    return { action: 'stop', reason: 'attempt-limit' }
  }
  return { action: 'retry' }
}

export function assertUniquePromptMatch(matches, promptId) {
  assert.equal(matches.length, 1, 'run_id must have exactly one queue/history match')
  assert.equal(matches[0].promptId, promptId, 'run_id match must be the submitted prompt')
}

export function assertMonitorReadyRecord(record, runId, nowMs, maxAgeMs = 30_000) {
  assert.equal(record?.run_id, runId, 'monitor-ready run_id must match the generation')
  const readyAtMs = Date.parse(record?.ready_at)
  assert.ok(Number.isFinite(readyAtMs), 'monitor-ready ready_at must be an ISO timestamp')
  assert.ok(nowMs - readyAtMs <= maxAgeMs && nowMs >= readyAtMs, 'monitor-ready marker is stale')
}

export function parseNvidiaCsv(line) {
  const values = line.split(',').map((value) => value.trim())
  assert.equal(values.length, 13, 'unexpected nvidia-smi CSV field count')
  const number = (index) => {
    const value = Number(values[index])
    assert.ok(Number.isFinite(value), `invalid numeric field ${index}`)
    return value
  }
  return {
    sourceTimestamp: values[0],
    memoryUsedMiB: number(1),
    memoryTotalMiB: number(2),
    gpuUtilPercent: number(3),
    memoryUtilPercent: number(4),
    temperatureC: number(5),
    powerW: number(6),
    powerLimitW: number(7),
    smClockMHz: number(8),
    memoryClockMHz: number(9),
    pstate: values[10],
    pcieGeneration: number(11),
    pcieWidth: number(12),
  }
}

export class StopEvaluator {
  constructor({ baselinePagefileMiB, startedAtMs }) {
    this.baselinePagefileMiB = baselinePagefileMiB
    this.startedAtMs = startedAtMs
    this.hotSinceMs = null
    this.highVramSamples = 0
  }

  observeGpu({ timestampMs, temperatureC, memoryUsedMiB }) {
    if (temperatureC > 85) {
      this.hotSinceMs ??= timestampMs
      if (timestampMs - this.hotSinceMs >= 60_000) return 'temperature-sustained'
    } else {
      this.hotSinceMs = null
    }

    this.highVramSamples = memoryUsedMiB > 16_000 ? this.highVramSamples + 1 : 0
    if (this.highVramSamples >= 3) return 'vram-sustained'
    return null
  }

  observeSystem({ pagefileCurrentMiB }) {
    return pagefileCurrentMiB - this.baselinePagefileMiB > 2_048
      ? 'pagefile-growth'
      : null
  }

  observeClock(timestampMs) {
    return timestampMs - this.startedAtMs > 900_000 ? 'execution-timeout' : null
  }

  observeEvent(type, payload = {}) {
    const message = JSON.stringify(payload).toLowerCase()
    return type === 'execution_error' && /out of memory|\boom\b/.test(message) ? 'oom' : null
  }
}

export function assertFrozenParameters(candidate, baseline) {
  const mutable = new Set(['prompt'])
  for (const [key, expected] of Object.entries(baseline)) {
    if (mutable.has(key)) continue
    assert.deepEqual(candidate[key], expected, `${key} must remain frozen`)
  }
}
