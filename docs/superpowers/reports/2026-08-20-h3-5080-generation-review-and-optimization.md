# H3-5080-01 two-sample review and optimization plan

English | [中文](2026-08-20-h3-5080-generation-review-and-optimization.zh.md)

## Conclusion

The H3-5080-01 DAM → ComfyUI MiniMax H3 → atomic download → idempotent DAM writeback path completed one five-second exploratory sample and one eight-second formal sample. Both files contain H.264 video and AAC audio, decode completely without errors, and have matching SHA-256 values for the DAM download and local output. After the user stopped further generation, the ten-second task interrupted normally at the `MiniMaxH3IntegrationGH` node, the ComfyUI queue emptied, and the GPU returned to idle. The 15-second task was not submitted, so the original combined eight- and 15-second acceptance remains incomplete.

The primary problems are not DAM or network overhead. They are main-sampling time under H3 dynamic loading with 16 GB VRAM, limited headroom in 48 GB system memory, missing per-stage resource telemetry, and a journal that still showed `running` after manual interruption. H3-5080-01 is a test workstation with no privacy requirements, so workflow metadata does not block investigation; sanitization becomes mandatory only for production or external delivery. A direct restart of the single-segment 15-second task is not recommended until a ten-second scaling point and VAE evidence are available.

Appendix A of the earlier [Fable 5 plan review](../../../HANDOFF-H3-5080-FABLE5.md) used a verbal baseline of “under ten minutes for eight seconds.” The measured eight-second run took 65 minutes, so that schedule estimate is invalid and must not be used for ten- or 15-second budgeting.

## Sample results

| Item | Five-second exploratory sample | Eight-second formal sample |
|---|---:|---:|
| DAM asset | `#9` | `#4` |
| prompt ID | `782628bf-4be3-49fc-a334-205c14a3fea2` | `a8b62668-5af5-40fd-8f92-a361ec1bbbc0` |
| requested/actual duration | 5 seconds / 5.167 seconds | 8 seconds / 8.000 seconds |
| ComfyUI execution | 30 minutes 52 seconds | 65 minutes 05 seconds |
| submission through writeback | 30 minutes 54 seconds | 65 minutes 07 seconds |
| main sampling | 29 minutes 23 seconds, about 88.2 seconds/step | 63 minutes 03 seconds, about 189.2 seconds/step |
| format | 480×864, 24 fps, H.264 + stereo AAC at 32 kHz | 480×864, 24 fps, H.264 + stereo AAC at 32 kHz |
| file size | 844,323 bytes after metadata sanitization | 1,090,521 bytes after metadata sanitization |
| average total bitrate | about 1.31 Mbps | about 1.09 Mbps |
| volume | -18.5 dB average, -1.8 dB peak | -17.7 dB average, -1.8 dB peak |
| SHA-256 | `d91e8086af897064a647a6f7f2da0a06367dd793ddf7f88a5c0e68a8ec3f98e0` | `80ae54aafcd922e711c2551113f8b72cd194f59b279e4dd57dd81f245eecad56` |

DAM and runner overhead was under two seconds. Performance optimization should focus on H3 condition construction, main sampling, model loading, and memory movement rather than rewriting DAM HTTP or download logic first.

## Generation process

1. The runner reads the source asset and API workflow from DAM and validates ten nodes, model options, placeholders, and the Turbo LoRA prohibition.
2. It writes the prompt journal immediately after `/prompt` returns, then starts polling `/history/<prompt-id>`.
3. The Goohai node reads the reference video and converts five seconds to 124 frames and eight seconds to 192 frames. Both tasks use 0.4 MP, 20 steps, CFG 4.5, Euler/simple, and seed 102.
4. ComfyUI uses DynamicVRAM and two asynchronous weight-offload streams, staging about 14,956 MB for the text encoder, 19,995 MB for the H3 main model, 4,965 MB for the video VAE, and 576 MB for the audio VAE.
5. The five-second task takes about 88.2 seconds per step and the eight-second task about 189.2 seconds per step. Frame count increases by only 1.548 times while step time increases by about 2.145 times, consistent with spatiotemporal attention growing superlinearly with sequence length.
6. After SaveVideo completes, the runner downloads to `.partial`, calculates SHA-256, atomically renames the file, and performs idempotent DAM writeback by prompt ID.
7. The acceptance script runs ffprobe, a complete ffmpeg decode, two local SHA-256 calculations, a DAM file-interface download, and a third SHA-256 comparison.

The ten-second task `0e178152-f21a-4361-bf57-545a37215cac` called `/interrupt` at the user's direction after about 58 seconds of execution. ComfyUI history records `execution_interrupted`, the queue is empty, and GPU utilization returned to 0%. The runner journal did not record an interrupted terminal state and remained `running`.

## Workstation and software configuration

| Category | Current configuration |
|---|---|
| host | `H3-5080-01`, Gigabyte B850M FORCE |
| operating system | Windows Enterprise 64-bit, build 26200 |
| CPU | AMD Ryzen 7 9800X3D, 8 cores and 16 threads |
| memory | 48 GiB, 2×24 GiB DDR5-6000 |
| GPU | NVIDIA GeForce RTX 5080, Blackwell, 16,303 MiB, 84 SM, PCIe 5.0 x16 |
| GPU software | driver 591.86, CUDA driver 13.1, PyTorch 2.13.0+cu130, CUDA runtime 13.0, cuDNN 9.2 |
| storage | one SK hynix PC611 1 TB NVMe; C and D share the same physical drive, with about 291.5 GiB free on D |
| virtual memory | 64 GiB pagefile on C, with about 11.6 GiB observed peak use |
| power plan | balanced |
| ComfyUI | commit `aaabf342585279134b82638136fe93aeeaa2ca74`; local `model_management.py` changes AIMDO buffer reservation from 16 GiB to 8 GiB |
| Goohai | commit `133af6b93f8b0495d6c3408f530ab6cd539462c3`; local adapter compatibility patch |
| launch flags | `--disable-pinned-memory --multi-user --lowvram --disable-nvml-pressure` |
| dynamic loading | DynamicVRAM enabled, async weight offloading with 2 streams |
| not installed | SageAttention, xformers, and triton; missing triton only makes KJNodes PatchTritonVAE unavailable and does not prove that it limits H3 main sampling |

The four H3 models total about 39.55 GiB: 14.61 GiB for the text encoder, 4.85 GiB for the video VAE, 0.56 GiB for the audio VAE, and 19.53 GiB for the INT8 diffusion model. This total substantially exceeds 16 GiB VRAM and approaches 48 GiB physical memory, so DynamicVRAM and offload are necessary parts of the current execution path.

Two ComfyUI launch tasks are enabled. `comfyui` runs `restart-comfyui.bat` with the current low-VRAM flags. `ComfyUI-H3-AutoStart` uses `--fast-disk --multi-user` without `--lowvram`, `--disable-pinned-memory`, or `--disable-nvml-pressure`. These tasks do not represent one reproducible configuration. DAM stays resident through the `dam-web` scheduled task; calling `Start-Process` directly from an SSH subprocess exits when the SSH session ends.

## Resource use

GPU utilization remained near 100% during sampling, showing that the main path can keep the GPU busy. Observed VRAM peaked at about 10.7 GiB for the five-second task and about 13.2 GiB for the eight-second task. Both tasks reached an observed maximum temperature of 80°C. The eight-second task peaked at about 346 W, close to the default 360 W power limit. After interruption, ComfyUI retained about 6.4 GiB of model VRAM while the GPU was at 0%, about 49°C, and about 22 W.

Since process start, the ComfyUI Python process has accumulated a peak working set of about 38.4 GiB and peak paged memory of about 40.1 GiB; pagefile use peaked at about 11.6 GiB. These values include this round and earlier tasks on the workstation. They prove substantial paging during the process lifetime but do not prove that paging limited every sampling step in this round. C and D share one physical NVMe drive, so model reads and paging on C may compete for the same device. Hard-fault, disk-queue, and stage-timeline evidence is required to determine whether this is a sampling bottleneck.

This round did not continuously collect disk throughput, RAM commit, PCIe throughput, and per-step GPU metrics from before task start. Paging cannot be attributed precisely to either sample. Optimization should begin by adding two-second telemetry keyed by prompt ID.

## Visual and audio review

The five-second sample is a single shot with no detected hard cut. The hand, wooden box, and soap remain stable in most frames, but the action semantics diverge from the reference advertisement and produce an effect resembling a stamp that extrudes layered soap. Marketing stickers in the reference video regenerate as decorative icons. The sample proves that the Ref2VA path works but cannot serve as a visual proxy for the eight-second result.

The eight-second sample covers shampooing, hair smoothing, and product display, giving it a more complete advertising narrative than the five-second sample. Strong scene changes occur around 1.875, 2.333, and 3.667 seconds. The person, clothing, and environment are inconsistent across shots. Subtitles and recommendation stickers in the reference become uncontrolled small text, and Chinese text on the product also carries generated-text risk. The technical file passes acceptance but should not be published without post-production.

Both audio tracks are continuous, contain no -45 dB silent segment longer than 0.5 seconds, have similar loudness, and do not clip. The current `lock_source` uses the first N seconds of audio from the reference video. If production changes to segmented multi-shot generation, voice-over, music, and the CTA should be unified in post-production instead of relying on independently generated tracks to connect naturally.

## Confirmed gaps

### P0: state correctness

- The runner needs an `interrupted` or `cancelled` terminal state. When polling encounters `execution_interrupted`, an execution exception, or user cancellation, the journal must record time, node, and a concise error. At startup it must also reconcile `submitted/running` journals against ComfyUI history.
- Workflow export must verify that duration wording in the prompt agrees with `duration_seconds`, or prohibit fixed durations in prompt text. The five-second exploratory copy retained “eight-second” semantics, proving that parameter and text layers can conflict.

### Production hygiene

MP4 `prompt` metadata can contain the workflow and local paths. On 2026-08-20, all eight remote copies from this round were sanitized without re-encoding and revalidated; the manifest is `metadata-sanitization.json` in the acceptance directory. The test workstation may retain metadata for debugging and should not block performance experiments on this point. Production delivery should make `ffmpeg -map_metadata -1 -c copy`, checksum updates, and evidence sanitization standard delivery steps.

### P0: observability

- Every two seconds, the runner should collect GPU VRAM, utilization, temperature, and power; system RAM available/commit; pagefile use; ComfyUI working set; disk reads, writes, and queue state; and write them to a separate JSONL file keyed by prompt ID.
- Integrate ComfyUI WebSocket events for `executing`, `progress`, `execution_success`, `execution_error`, and `execution_interrupted` to record model initialization, per-step sampling, VAE decode, packaging, download, and DAM writeback time.
- Acceptance reports should distinguish measured peaks, sampled peaks, and process-lifetime cumulative peaks so current evidence is not interpreted as an exact single-task maximum.

## Optimization implementation plan

### Stage 1: two-second A/B baseline without model changes

Use the same input, seed, 20 steps, 0.4 MP, and two-second duration, changing one variable per run. Restart at service level and clear the model cache after every run. Separate the primary metrics into initialization/loading time and seconds per step; do not extrapolate a short task's total-time improvement directly to a long task. Run in this order:

1. Baseline with current flags.
2. Add only `--fast-disk`.
3. Starting from item 2, remove explicit `--lowvram` to test the default DynamicVRAM policy. Stop on OOM, system commit above 90%, or sustained paging.
4. Test pinned memory only after increasing RAM. Do not directly remove `--disable-pinned-memory` on the 48 GiB configuration.
5. Compare balanced and high-performance power plans separately so power-plan effects do not contaminate conclusions about memory flags.

Record total time, initialization time, seconds per step, GPU/RAM/pagefile/disk peaks, and the same manual quality score for every run. Run each configuration at least twice, once cold and once with a warm cache. Set improvement thresholds only after baseline telemetry is complete. The winning configuration must rerun one eight-second task with the same seed to verify transferability. Do not change launch flags, steps, and resolution simultaneously. The local 8 GiB AIMDO buffer patch and `--disable-nvml-pressure` are fixed confounders; check their interaction first if results are counterintuitive. Continue to exclude SageAttention, Turbo LoRA, and Goohai/ComfyUI upgrades during the current stabilization period.

### Stage 2: workflow quality/speed matrix

Test this single-variable matrix with the fastest stable launch flags:

- steps: 20, 16, and 12;
- megapixels: 0.4, 0.3, and 0.2;
- single-shot duration: 2, 3, and 4 seconds;
- remove metadata losslessly from every output, then use a separate upscaling process when the delivery resolution requires it.

Use 20 steps at 0.4 MP as the quality baseline. Candidate configurations must preserve the product subject, hands, people, shot continuity, and usable audio. Generated text is not deliverable content; deterministic post-production templates add brand text, price, selling points, subtitles, and the CTA.

### Stage 3: shot-based generation and post-production assembly

Sampling cost grows superlinearly for longer segments. Goohai `calculate_length()` uses `requested_frames = round(duration × 24)` and then pads to the node's required 17-frame groups, producing 124 frames for five seconds, 192 frames for eight seconds, and 362 frames for 15 seconds. Extrapolating from this round's per-step time, one 15-second, 20-step segment requires about 3.55 times the main-sampling cost of the eight-second segment and may approach three hours 45 minutes. That estimate excludes possible VAE decode VRAM overflow, additional offload, or OOM and may understate total risk.

Production should split eight seconds into 2×4-second or 4×2-second shots and 15 seconds into 4+4+4+3-second shots. Each shot should use a clean first-frame or product reference, one explicit action, and a fixed seed family. After generation, use ffmpeg or an editing template to unify transitions, audio, subtitles, branding, and CTA. A rough quadratic frame-count estimate places 4+4+4+3-second sampling at about 30% of one 15-second segment; an exponent of about 1.75 fitted to the five- and eight-second points estimates about 35–40%. Neither estimate includes fixed initialization per shot, cross-shot consistency retries, or post-production labor, so they are only lower bounds for sampling cost. Shot acceptance must also score continuity of people, clothing, product, color temperature, camera position, and first/last frames.

First create a clean reference-video version by cropping recommendation stickers, subtitles, and watermarks and selecting a short interval that matches the target shot. H3 should generate people, product, and action imagery while post-production owns the text layer, avoiding uncontrolled regeneration of text from the source video.

### Stage 4: hardware and storage

1. Increase memory to 96 GiB first. The four models total about 39.55 GiB, while the current ComfyUI peak working set is about 38.4 GiB and peak pagefile use about 11.6 GiB. 96 GiB provides headroom for model caching, pinned-memory A/B, and system services.
2. Purchase a second NVMe drive only after stage telemetry confirms that hard faults, disk queues, or offload I/O are bottlenecks. If confirmed, separate model and dynamic-offload files from the pagefile onto different physical drives; moving data only between C and D partitions has no value.
3. If single-segment eight- and 15-second direct output is a hard requirement, evaluate a GPU with 32 GiB VRAM after telemetry confirms VRAM or offload limits. It still cannot hold all 39.55 GiB of models at once but may reduce swapping of the main model and text encoder. Before purchase, run identical two- and eight-second workflow benchmarks on the target GPU.

## Recommended acceptance thresholds

- Complete the P0 fixes: interrupted journals have an explicit terminal state and startup reconciliation tests pass. Metadata sanitization is a production-delivery threshold, not a test-workstation threshold.
- Repeat every two-second A/B configuration at least twice; the second run distinguishes cold start from warm cache. Compare initialization time and seconds per step separately, with improvement thresholds determined from the first telemetry round.
- The selected configuration must pass an eight-second transferability rerun with the same seed, with no OOM, no sustained pagefile growth, successful complete decode, and successful idempotent DAM writeback.
- Complete one shot-assembled eight-second production version before deciding whether to retain single-segment direct output.
- Default to the shot-based plan for 15 seconds. Submit single-segment mode only after runner timeout supports recoverable waiting without cancellation and the third ten-second scaling point plus VAE decode VRAM/time observations are complete. Use a timeout of at least six hours and stop after two failures.
- Retain only one ComfyUI startup configuration validated by A/B. Disable rather than delete the other task, preserving its XML and recovery command.

## Revised execution sequence

1. Fix `interrupted/cancelled` journal handling and startup reconciliation, then migrate this round's interrupted ten-second record. The record migration is complete, but the runner code still needs to make this behavior permanent.
2. Implement two-second resource telemetry keyed by prompt ID and ComfyUI WebSocket stage events, then verify telemetry completeness with one two-second task. Metadata sanitization does not pause experiments on this test workstation.
3. Run single-variable A/B tests for the current baseline, `+--fast-disk`, removal of explicit `--lowvram`, and the power plan. Defer pinned-memory testing until the workstation has 96 GiB RAM.
4. Rerun an eight-second same-seed task with the winning configuration, then run the third ten-second scaling point and record VAE decode VRAM and time.
5. Run the quality/speed matrix for steps, megapixels, and single-shot duration.
6. Compare an eight-second `2×4` shot assembly with one eight-second segment, then choose the 15-second route using sampling cost, fixed overhead, retry rate, post-production labor, and consistency scores.
7. Default to shots for 15 seconds. Submit one segment only with recoverable timeout behavior and ten-second evidence, using at least a six-hour timeout and stopping after two failures.
8. The total model size and existing paging records justify proceeding with 96 GiB RAM. Wait for telemetry evidence before adding a second NVMe or a 32 GiB GPU.
9. After samples pass, consolidate ComfyUI startup to the verified task and disable rather than delete the other task.

The single source of truth for runtime timeout is `COMFY_TIMEOUT_MS` in `D:\dam\run-h3.ps1`. Specifications, historical handoffs, and reports record requirements and evidence but do not override the running configuration. The current value is three hours and must be adjusted under the prerequisites above before approving a single-segment 15-second run.

## Current state and recovery

ComfyUI and DAM are healthy, with one listener each on 8188 and 3456 and an empty queue. The `dam-web` task keeps DAM resident. The `comfyui` task still runs ComfyUI with the current low-VRAM flags. The two completed results and their acceptance evidence remain in `D:\dam\acceptance\20260820-084200`, and all remote copies are sanitized. The interrupted ten-second journal was migrated from `running` to `interrupted` using ComfyUI history, with evidence in `interrupted-journal-migration.json`. The runner state machine still needs to implement this terminal state and startup reconciliation; the prompt must not be resumed or resubmitted. The original backup is in `D:\dam\backups\h3-acceptance-20260820-081804`.

## Evidence scope

This report uses runner journals, ComfyUI history, filtered ComfyUI stage logs, ffprobe and complete-decode results, DAM readback verification, manual GPU samples, the Windows workstation inventory, and sampled output frames. Disk throughput, per-step system RAM, and exact single-task peaks were not collected continuously and are treated as unknown; they do not support a definite acceleration estimate.

If stages 2 and 3 cannot meet production cost targets on the current stable stack, create an isolated snapshot and obtain explicit approval before reevaluating attention optimization, node upgrades, or other high-risk paths. Do not contaminate the currently usable environment directly.

## Fable 5 independent review

The actual review model was `claude-fable-5`, with verdict `APPROVE_WITH_CHANGES`. The review confirmed that the key data and scaling calculations are reproducible and that the single-variable A/B and shot-based routes are reasonable. It required separating initialization and seconds-per-step metrics, adding ten-second and VAE evidence before considering a single 15-second segment, and reducing certainty about current paging causality and hardware benefits. The review also classified metadata traceability as P0; the user subsequently confirmed that the workstation is a no-privacy test bench, so that item became production hygiene and does not block investigation. The complete review record is in [HANDOFF-H3-5080-FABLE5-OPTIMIZATION.md](../../../HANDOFF-H3-5080-FABLE5-OPTIMIZATION.md).
