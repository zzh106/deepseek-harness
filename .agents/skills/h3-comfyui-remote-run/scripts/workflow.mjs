export function buildPayload(baselinePayload, { runId, clientId, prompt }) {
  const payload = structuredClone(baselinePayload)
  payload.client_id = clientId
  payload.extra_data = { ...(payload.extra_data ?? {}), dsh_run_id: runId }
  payload.prompt['1'].inputs.prompt = prompt
  payload.prompt['1']._meta = { ...(payload.prompt['1']._meta ?? {}), title: `H3 5s A/B ${runId}` }
  payload.prompt['9'].inputs.filename_prefix = `video/T2V_H3_5s_AB_${runId}`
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
