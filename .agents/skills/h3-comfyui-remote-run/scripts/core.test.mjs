import test from 'node:test'
import assert from 'node:assert/strict'

let core = {}
try {
  core = await import('./core.mjs')
} catch {
  // RED starts before the implementation module exists.
}

function required(name) {
  assert.equal(typeof core[name], 'function', `${name} must be implemented`)
  return core[name]
}

test('findRunMatches catches a run id in both queue and history before a retry', () => {
  const queue = {
    queue_running: [[4, 'prompt-running', {}, { dsh_run_id: 'run-42' }, ['9']]],
    queue_pending: [],
  }
  const history = {
    'prompt-done': {
      prompt: [3, 'prompt-done', {}, { dsh_run_id: 'run-42' }, ['9']],
      status: { completed: true },
    },
  }

  assert.deepEqual(required('findRunMatches')('run-42', queue, history), [
    { location: 'queue_running', promptId: 'prompt-running' },
    { location: 'history', promptId: 'prompt-done' },
  ])
})

test('decideRetry refuses an ambiguous or exhausted submission', () => {
  const decideRetry = required('decideRetry')
  assert.deepEqual(decideRetry({ attempt: 1, matches: [{ promptId: 'p1' }] }), {
    action: 'recover',
    promptId: 'p1',
  })
  assert.deepEqual(decideRetry({ attempt: 3, matches: [] }), {
    action: 'stop',
    reason: 'attempt-limit',
  })
  assert.deepEqual(decideRetry({ attempt: 2, matches: [] }), {
    action: 'retry',
  })
})

test('assertUniquePromptMatch requires exactly the submitted prompt', () => {
  const assertUniquePromptMatch = required('assertUniquePromptMatch')
  assert.doesNotThrow(() => assertUniquePromptMatch([{ location: 'queue_running', promptId: 'p1' }], 'p1'))
  assert.throws(() => assertUniquePromptMatch([], 'p1'), /exactly one/)
  assert.throws(() => assertUniquePromptMatch([{ promptId: 'p1' }, { promptId: 'p2' }], 'p1'), /exactly one/)
  assert.throws(() => assertUniquePromptMatch([{ promptId: 'p2' }], 'p1'), /submitted prompt/)
})

test('assertMonitorReadyRecord requires a fresh marker for the same run', () => {
  const assertMonitorReadyRecord = required('assertMonitorReadyRecord')
  assert.doesNotThrow(() => assertMonitorReadyRecord({ run_id: 'run-1', ready_at: '2026-08-20T06:00:00.000Z' }, 'run-1', Date.parse('2026-08-20T06:00:05.000Z')))
  assert.throws(() => assertMonitorReadyRecord({ run_id: 'run-2', ready_at: '2026-08-20T06:00:00.000Z' }, 'run-1', Date.parse('2026-08-20T06:00:05.000Z')), /run_id/)
  assert.throws(() => assertMonitorReadyRecord({ run_id: 'run-1', ready_at: '2026-08-20T05:59:00.000Z' }, 'run-1', Date.parse('2026-08-20T06:00:05.000Z')), /stale/)
})

test('parseNvidiaCsv preserves the hardware fields used by stop decisions', () => {
  const line = '2026/08/20 14:20:00.000, 15555, 16303, 99, 27, 79, 342.28, 360.00, 2880, 14801, P1, 5, 16'
  assert.deepEqual(required('parseNvidiaCsv')(line), {
    sourceTimestamp: '2026/08/20 14:20:00.000',
    memoryUsedMiB: 15555,
    memoryTotalMiB: 16303,
    gpuUtilPercent: 99,
    memoryUtilPercent: 27,
    temperatureC: 79,
    powerW: 342.28,
    powerLimitW: 360,
    smClockMHz: 2880,
    memoryClockMHz: 14801,
    pstate: 'P1',
    pcieGeneration: 5,
    pcieWidth: 16,
  })
})

test('StopEvaluator requires sustained heat and catches VRAM, pagefile, timeout, and OOM', () => {
  const StopEvaluator = required('StopEvaluator')
  const heat = new StopEvaluator({ baselinePagefileMiB: 900, startedAtMs: 0 })
  assert.equal(heat.observeGpu({ timestampMs: 0, temperatureC: 86, memoryUsedMiB: 15000 }), null)
  assert.equal(heat.observeGpu({ timestampMs: 59000, temperatureC: 86, memoryUsedMiB: 15000 }), null)
  assert.equal(heat.observeGpu({ timestampMs: 60000, temperatureC: 86, memoryUsedMiB: 15000 }), 'temperature-sustained')

  const vram = new StopEvaluator({ baselinePagefileMiB: 900, startedAtMs: 0 })
  assert.equal(vram.observeGpu({ timestampMs: 1000, temperatureC: 70, memoryUsedMiB: 16001 }), null)
  assert.equal(vram.observeGpu({ timestampMs: 2000, temperatureC: 70, memoryUsedMiB: 16002 }), null)
  assert.equal(vram.observeGpu({ timestampMs: 3000, temperatureC: 70, memoryUsedMiB: 16003 }), 'vram-sustained')

  const system = new StopEvaluator({ baselinePagefileMiB: 900, startedAtMs: 0 })
  assert.equal(system.observeSystem({ pagefileCurrentMiB: 3000 }), 'pagefile-growth')
  assert.equal(system.observeClock(900001), 'execution-timeout')
  assert.equal(system.observeEvent('execution_error', { exception_message: 'CUDA out of memory' }), 'oom')
})

test('assertFrozenParameters rejects any A/B change outside the prompt', () => {
  const baseline = {
    taskType: 't2va', mainMode: 'text_keyframes', audioMode: 'native', aspect: '9:16',
    megapixels: 0.4, durationSeconds: 5, steps: 20, cfg: 4.5,
    samplerName: 'euler', scheduler: 'simple', seed: 20260820,
  }
  const assertFrozenParameters = required('assertFrozenParameters')
  assert.doesNotThrow(() => assertFrozenParameters({ ...baseline, prompt: 'new' }, baseline))
  assert.throws(() => assertFrozenParameters({ ...baseline, seed: 7, prompt: 'new' }, baseline), /seed/)
})
