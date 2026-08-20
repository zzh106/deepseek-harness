import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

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

test('buildPayload labels a ten-second baseline as ten seconds', () => {
  const result = workflowModule.buildPayload({
    prompt: {
      '1': { inputs: { prompt: 'baseline', duration_seconds: 10 }, _meta: {} },
      '9': { inputs: { filename_prefix: 'video/baseline' } },
    },
  }, {
    runId: 'h3-ten-second-test',
    clientId: 'client-ten-second-test',
    prompt: 'test prompt',
  })

  assert.equal(result.prompt['1']._meta.title, 'H3 10s A/B h3-ten-second-test')
  assert.equal(result.prompt['9'].inputs.filename_prefix, 'video/T2V_H3_10s_AB_h3-ten-second-test')
})

test('buildRef2vaPayload freezes the verified fifteen-second reference profile', () => {
  assert.equal(typeof workflowModule.buildRef2vaPayload, 'function')
  const baselinePayload = {
    prompt: {
      '1': {
        inputs: {
          prompt: 'baseline',
          duration_seconds: 5,
          aspect_ratio: '9:16',
          megapixels: 0.4,
          main_mode: 'text_to_video',
          task_type: 't2va',
          strict_prompt_tags: false,
          ref_image_1: '',
        },
        _meta: {},
      },
      '6': { inputs: { seed: 1, steps: 20, cfg: 4.5 } },
      '9': { inputs: { filename_prefix: 'video/baseline' } },
    },
  }

  const result = workflowModule.buildRef2vaPayload(baselinePayload, {
    runId: 'h3-ref2va-test',
    clientId: 'client-ref2va-test',
    prompt: '<Picture 1> 白发盲眼魔女。',
    referenceImage: 'dsh-h3/reference.png',
  })

  assert.equal(result.prompt['1'].inputs.main_mode, 'all_reference')
  assert.equal(result.prompt['1'].inputs.task_type, 'ref2va')
  assert.equal(result.prompt['1'].inputs.ref_image_1, 'dsh-h3/reference.png')
  assert.equal(result.prompt['1'].inputs.strict_prompt_tags, true)
  assert.equal(result.prompt['1'].inputs.duration_seconds, 15)
  assert.equal(result.prompt['1'].inputs.aspect_ratio, '16:9')
  assert.equal(result.prompt['1'].inputs.megapixels, 0.4)
  assert.equal(result.prompt['6'].inputs.steps, 10)
  assert.equal(result.prompt['6'].inputs.cfg, 4.5)
  assert.equal(result.prompt['1']._meta.title, 'H3 15s Ref2VA h3-ref2va-test')
  assert.equal(result.prompt['9'].inputs.filename_prefix, 'video/Ref2VA_H3_15s_h3-ref2va-test')
})

test('buildRef2vaPayload rejects a prompt without the reference tag', () => {
  assert.equal(typeof workflowModule.buildRef2vaPayload, 'function')
  const baselinePayload = {
    prompt: {
      '1': { inputs: {}, _meta: {} },
      '6': { inputs: {} },
      '9': { inputs: {} },
    },
  }

  assert.throws(() => workflowModule.buildRef2vaPayload(baselinePayload, {
    runId: 'h3-ref2va-test',
    clientId: 'client-ref2va-test',
    prompt: '白发盲眼魔女。',
    referenceImage: 'dsh-h3/reference.png',
  }), /<Picture 1>/)
})

test('buildRef2vaPayload rejects a non-input reference path', () => {
  assert.equal(typeof workflowModule.buildRef2vaPayload, 'function')
  const baselinePayload = {
    prompt: {
      '1': { inputs: {}, _meta: {} },
      '6': { inputs: {} },
      '9': { inputs: {} },
    },
  }

  assert.throws(() => workflowModule.buildRef2vaPayload(baselinePayload, {
    runId: 'h3-ref2va-test',
    clientId: 'client-ref2va-test',
    prompt: '<Picture 1> 白发盲眼魔女。',
    referenceImage: '/tmp/reference.png',
  }), /ComfyUI input path/)
})

test('readPromptFile preserves the complete UTF-8 prompt', async () => {
  assert.equal(typeof workflowModule.readPromptFile, 'function')
  const directory = await mkdtemp(join(tmpdir(), 'h3-prompt-test-'))
  const promptPath = join(directory, 'prompt.txt')
  const prompt = '高饱和原创二维动画\n第二行保留。\n'
  try {
    await writeFile(promptPath, prompt, 'utf8')
    assert.equal(await workflowModule.readPromptFile(promptPath), prompt)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('readPromptFile rejects a blank prompt before submission', async () => {
  assert.equal(typeof workflowModule.readPromptFile, 'function')
  const directory = await mkdtemp(join(tmpdir(), 'h3-prompt-test-'))
  const promptPath = join(directory, 'prompt.txt')
  try {
    await writeFile(promptPath, ' \n\t', 'utf8')
    await assert.rejects(workflowModule.readPromptFile(promptPath), /prompt file is empty/i)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('readPromptFile reports an unreadable prompt path', async () => {
  assert.equal(typeof workflowModule.readPromptFile, 'function')
  await assert.rejects(workflowModule.readPromptFile('/definitely-missing/h3-prompt.txt'), /cannot read prompt file/i)
})
