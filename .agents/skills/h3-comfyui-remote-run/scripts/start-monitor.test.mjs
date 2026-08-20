import test from 'node:test'
import assert from 'node:assert/strict'

let module = {}
try {
  module = await import('./start-monitor.mjs')
} catch {
  // RED starts before the import-safe implementation exists.
}

test('monitor command uses forward-slash paths and the same run id', () => {
  assert.equal(typeof module.buildMonitorCommand, 'function')
  assert.deepEqual(module.buildMonitorCommand('run-42', 0, 'user-7'), [
    'powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass',
    '-File', 'D:/dam/system-sampler.ps1', '-RunId', 'run-42',
    '-OutputDir', 'D:/dam/telemetry/run-42',
    '-ComfyUser', 'user-7',
  ])
  assert.deepEqual(module.buildMonitorCommand('run-42', 8, 'user-7').slice(-2), ['-SelfTestSeconds', '8'])
  assert.throws(() => module.buildMonitorCommand('run-42', 0, ''), /Comfy user is required/)
})
