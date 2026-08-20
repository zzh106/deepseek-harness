import test from 'node:test'
import assert from 'node:assert/strict'

let workflowModule = {}
try {
  workflowModule = await import('./workflow.mjs')
} catch {
  // RED starts before the implementation module exists.
}

test('buildPayload changes only prompt metadata and output prefix', async () => {
  assert.equal(typeof workflowModule.buildPayload, 'function')
  const baselinePayload = {
    client_id: 'baseline-client',
    prompt: {
      '1': { inputs: { prompt: 'baseline', duration_seconds: 5 }, _meta: {} },
      '6': { inputs: { seed: 20260820, steps: 20, cfg: 4.5 } },
      '9': { inputs: { filename_prefix: 'video/baseline' } },
    },
  }
  const baseline = structuredClone(baselinePayload.prompt)
  const result = workflowModule.buildPayload(baselinePayload, {
    runId: 'h3-test-42',
    clientId: 'client-42',
    prompt: 'rigid soap prompt',
  })

  assert.equal(result.extra_data.dsh_run_id, 'h3-test-42')
  assert.equal(result.client_id, 'client-42')
  assert.equal(result.prompt['1'].inputs.prompt, 'rigid soap prompt')
  assert.match(result.prompt['9'].inputs.filename_prefix, /h3-test-42/)
  assert.equal(result.prompt['6'].inputs.seed, 20260820)
  assert.equal(result.prompt['6'].inputs.steps, 20)
  assert.equal(result.prompt['6'].inputs.cfg, 4.5)
  assert.equal(result.prompt['1'].inputs.duration_seconds, 5)
  assert.equal(baseline['1'].inputs.prompt, baselinePayload.prompt['1'].inputs.prompt)
})

test('findVideoOutput accepts the SaveVideo images response', () => {
  assert.equal(typeof workflowModule.findVideoOutput, 'function')
  const output = workflowModule.findVideoOutput({
    outputs: { '9': { images: [{ filename: 'x.mp4', subfolder: 'video', type: 'output' }] } },
  })
  assert.deepEqual(output, { filename: 'x.mp4', subfolder: 'video', type: 'output' })
})
