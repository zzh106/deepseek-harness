# H3 Ref2VA on H3-5080-01

Use this procedure for a reference-image video. It supplements the shared queue, monitoring, submission reconciliation, and evidence rules in the main runbook.

## Prepare and upload the reference

Do not submit an uncropped player screenshot. Crop or mask player controls, platform logos, creator marks, timestamps, and watermarks before upload. Negative prompting does not reliably suppress marks present in the reference: the verified witch run reproduced `Hailuo AI × MINIMAX` at the end.

Keep both the original and sanitized image in the evidence directory and record each SHA-256. Inspect the sanitized image at full size, confirm its intended aspect ratio, and reject it if UI or watermark pixels remain.

Upload the sanitized file to ComfyUI input storage:

```sh
curl -sS --connect-timeout 5 --max-time 60 \
  -X POST http://10.5.2.22:8188/upload/image \
  -H "comfy-user: $COMFY_USER" \
  -F "image=@$REFERENCE_IMAGE" \
  -F "subfolder=dsh-h3" \
  -F "type=input" \
  -F "overwrite=true"
```

Require a JSON response whose `type` is `input`; join its `subfolder` and `name` with `/` and use that relative value for `ref_image_1`. Never pass a local path or a Windows absolute path in the workflow.

## Verified 15-second profile

Run `scripts/run-duration-ab.mjs` with `H3_PROFILE=ref2va-15s` and `REF_IMAGE_INPUT=<uploaded relative input path>`. It calls `buildRef2vaPayload()` and asserts these values before submission:

| Field | Value |
|---|---|
| H3 node | `prompt["1"].inputs` |
| `main_mode` | `all_reference` |
| `task_type` | `ref2va` |
| `ref_image_1` | uploaded relative input path |
| `strict_prompt_tags` | `true` |
| Prompt reference | literal `<Picture 1>` |
| `duration_seconds` | `15` |
| `aspect_ratio` | `16:9` |
| `megapixels` | `0.4` |
| Sampler node | `prompt["6"].inputs` |
| `steps` | `10` |
| `cfg` | `4.5` |

This profile produced 864×480, 24 fps, 362 frames, and 15.083 seconds in 742.25 seconds. Peak VRAM was 15,279 MiB, active GPU use averaged 98.2%, peak temperature was 78°C, and full decode succeeded. Treat a requested 4K delivery as a separate upscale and finishing stage; this is not native 4K generation.

Do not increase the verified profile during a controlled run. Start a separate A/B round when changing steps, megapixels, duration, or aspect ratio.

## Typography and finishing

H3 can approximate large title composition, but small Japanese text, subtitles, legal copy, and exact title spelling are not reliable. Use the generated typography only as visual texture. Add exact text, logos, and delivery-resolution upscaling deterministically in AE, ffmpeg, or the finishing application, then perform an OCR or frame-by-frame visual check.

## Interrupt recovery

Submission reconciliation and execution recovery are different:

- For an uncertain `/prompt` response, follow the main skill's run-ID queue/history reconciliation. Do not assume an empty response means no submission.
- Before `/interrupt`, read `/queue` and confirm the running entry has the current `prompt_id`.
- After an interrupt, preserve queue, history, events, telemetry, and the reason; retrieve evidence and close the ControlMaster.
- Confirm both running and pending queues are empty before another run. There is no checkpoint resume: create a new `run_id`, a fresh evidence directory, and a fresh monitor readiness marker.
- The sanitized uploaded image may be reused only when its stored checksum still matches the intended input. Record its ComfyUI relative path again in the new evidence.
- Persistent empty `/prompt` replies with no matching run in queue or history indicate workstation recovery state, not permission to retry indefinitely. Stop after the normal three attempts, verify HTTP health and queue state, allow recovery time, and do not submit another job until responses are stable.

Record the actual mode, task type, reference filename, reference checksum, duration, aspect ratio, megapixels, steps, seed, CFG, prompt ID, output checksum, media probe, and resource peaks in the final evidence summary.
