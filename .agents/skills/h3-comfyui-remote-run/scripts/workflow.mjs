import { readFile } from 'node:fs/promises'

/**
 * Reads a prompt without normalizing its Unicode, whitespace, or line endings.
 *
 * @param {string} promptPath Absolute or working-directory-relative prompt file path.
 * @returns {Promise<string>} Complete UTF-8 prompt text.
 */
export async function readPromptFile(promptPath) {
  let prompt
  try {
    prompt = await readFile(promptPath, 'utf8')
  } catch (error) {
    throw new Error(`cannot read prompt file: ${promptPath}`, { cause: error })
  }
  if (!prompt.trim()) throw new Error(`prompt file is empty: ${promptPath}`)
  return prompt
}

export function buildPayload(baselinePayload, { runId, clientId, prompt }) {
  const payload = structuredClone(baselinePayload)
  payload.client_id = clientId
  payload.extra_data = { ...(payload.extra_data ?? {}), dsh_run_id: runId }
  payload.prompt['1'].inputs.prompt = prompt
  const durationSeconds = payload.prompt['1'].inputs.duration_seconds
  payload.prompt['1']._meta = { ...(payload.prompt['1']._meta ?? {}), title: `H3 ${durationSeconds}s A/B ${runId}` }
  payload.prompt['9'].inputs.filename_prefix = `video/T2V_H3_${durationSeconds}s_AB_${runId}`
  return payload
}

/**
 * Builds the verified 15-second H3-5080-01 reference-video profile.
 *
 * @param {object} baselinePayload API-format ComfyUI workflow payload.
 * @param {{ runId: string, clientId: string, prompt: string, referenceImage: string }} options Run identity and uploaded ComfyUI input path.
 * @returns {object} Independent payload configured for the validated Ref2VA profile.
 */
export function buildRef2vaPayload(baselinePayload, { runId, clientId, prompt, referenceImage }) {
  if (!prompt.includes('<Picture 1>')) throw new Error('Ref2VA prompt must include <Picture 1>')
  if (
    typeof referenceImage !== 'string'
    || !referenceImage.trim()
    || referenceImage.startsWith('/')
    || referenceImage.includes('\\')
    || referenceImage.split('/').includes('..')
  ) {
    throw new Error('referenceImage must be a relative ComfyUI input path')
  }

  const payload = buildPayload(baselinePayload, { runId, clientId, prompt })
  const h3Inputs = payload.prompt['1'].inputs
  h3Inputs.main_mode = 'all_reference'
  h3Inputs.task_type = 'ref2va'
  h3Inputs.ref_image_1 = referenceImage
  h3Inputs.strict_prompt_tags = true
  h3Inputs.duration_seconds = 15
  h3Inputs.aspect_ratio = '16:9'
  h3Inputs.megapixels = 0.4
  payload.prompt['6'].inputs.steps = 10
  payload.prompt['6'].inputs.cfg = 4.5
  payload.prompt['1']._meta = { ...(payload.prompt['1']._meta ?? {}), title: `H3 15s Ref2VA ${runId}` }
  payload.prompt['9'].inputs.filename_prefix = `video/Ref2VA_H3_15s_${runId}`
  return payload
}

export function findVideoOutput(history) {
  for (const output of Object.values(history?.outputs ?? {})) {
    for (const candidate of [...(output.videos ?? []), ...(output.images ?? []), ...(output.gifs ?? [])]) {
      if (/\.(mp4|mov|webm|mkv)$/i.test(candidate.filename ?? '')) return candidate
    }
  }
  return null
}
