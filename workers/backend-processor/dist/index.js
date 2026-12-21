import os from 'node:os';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { createWriteStream, existsSync, promises as fs } from 'node:fs';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import ffmpeg, { stopVideoTools } from './video-tooling.js';
import { getEmbeddedSubtitleTracks, } from './subtitles.js';
import { MOBILE_COMPATIBILITY_ENCODING, getCanonicalMp4Strategy, getCompatibilityStreamStrategy, needsFaststartStream, needsCompatibilityStream, } from './compatibility-stream.js';
import { getMp4MetadataPlacement } from './mp4-faststart.js';
import { uploadStreamDerivative } from './multipart-upload.js';
import { ProcessorLifecycle } from './lifecycle.js';
import { getFfmpegProgressPercent, } from './progress.js';
const BACKEND_ORCHESTRATOR_BASE_URL = process.env.MEDIA_PANEL_BASE_URL?.trim()
    ? `${process.env.MEDIA_PANEL_BASE_URL.trim().replace(/\/+$/, '')}/api/v1/processor`
    : process.env.BACKEND_ORCHESTRATOR_BASE_URL ?? '';
const BACKEND_PROCESSOR_SHARED_SECRET = process.env.BACKEND_PROCESSOR_SHARED_SECRET ?? '';
let POLL_INTERVAL_MS = 15_000;
let IDLE_INTERVAL_MS = 30_000;
let CLAIM_LIMIT = 1;
let PROCESSOR_REGISTRATION_ENABLED = false;
let lastRuntimeConfigLoadedAt = 0;
const RUN_ONCE = process.env.RUN_ONCE === '1';
const MANAGED = process.env.NILEFRAME_MANAGED_PROCESSOR === '1';
const lifecycle = MANAGED ? new ProcessorLifecycle(Number(process.env.PROCESSOR_MAX_MINUTES ?? 345) * 60_000, Number(process.env.PROCESSOR_IDLE_SECONDS ?? 60) * 1000) : undefined;
let managedStop = false;
let registrationBusy = false;
let HEARTBEAT_INTERVAL_MS = 5_000;
const BACKEND_PROCESSOR_ID = process.env.BACKEND_PROCESSOR_ID ||
    `${os.hostname()}-${process.pid}-${randomUUID().slice(0, 8)}`;
const DOWNLOAD_IDLE_TIMEOUT_MS = 60_000;
const DOWNLOAD_ATTEMPTS = 3;
const PREVIEW_DURATION_SECONDS = 10;
const PREVIEW_MAX_DURATION_RATIO = 0.3;
const PREVIEW_MAX_WIDTH = 720;
const log = (event, details) => {
    const timestamp = new Date().toISOString();
    if (!details || Object.keys(details).length === 0) {
        console.log(`[${timestamp}] ${event}`);
        return;
    }
    console.log(`[${timestamp}] ${event}`, details);
};
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const normalizeBaseUrl = (value) => {
    const trimmed = value.trim();
    if (!trimmed) {
        throw new Error('Missing BACKEND_ORCHESTRATOR_BASE_URL in backend processor env');
    }
    try {
        const url = new URL(trimmed);
        url.pathname = url.pathname.replace(/\/+$/, '');
        url.search = '';
        url.hash = '';
        return url.toString().replace(/\/+$/, '');
    }
    catch {
        throw new Error(`Invalid BACKEND_ORCHESTRATOR_BASE_URL: "${trimmed}". ` +
            'Expected a full URL like https://your-worker.workers.dev');
    }
};
const BACKEND_ORCHESTRATOR_BASE_URL_NORMALIZED = normalizeBaseUrl(BACKEND_ORCHESTRATOR_BASE_URL);
const toArrayBuffer = (buffer) => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
const orchestratorRequest = async (pathname, init) => {
    const response = await fetch(`${BACKEND_ORCHESTRATOR_BASE_URL_NORMALIZED}${pathname}`, {
        ...init,
        signal: init?.signal ?? AbortSignal.timeout(pathname.includes('/storage/') ? 20 * 60_000 : 120_000),
        headers: {
            Authorization: `Bearer ${BACKEND_PROCESSOR_SHARED_SECRET}`,
            ...(activeJobForShutdown && { 'X-Processor-Job': activeJobForShutdown.photoId }),
            ...(init?.headers ?? {}),
        },
    });
    if (!response.ok) {
        if (response.status === 401 && MANAGED)
            await handleProcessorShutdown('authorization revoked');
        if (response.status === 401 && process.env.NILEFRAME_DESKTOP_PROCESSOR === '1')
            process.exit(75);
        const text = await response.text();
        throw new Error(text || `Orchestrator request failed: ${pathname}`);
    }
    return response;
};
const claimJobs = async () => orchestratorRequest(`/jobs/claim?limit=${CLAIM_LIMIT}`)
    .then(res => res.json())
    .then(data => data.jobs ?? []);
const runRegistrationJob = async () => {
    if (MANAGED && (managedStop || !lifecycle?.canClaim()))
        return { registered: 0 };
    const response = await orchestratorRequest('/registration/jobs/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
    }).then(res => res.json());
    if (response.claimed || response.registered)
        lifecycle?.activity();
    return response;
};
const pullRegistrationJobs = async () => {
    if (!PROCESSOR_REGISTRATION_ENABLED) {
        return 0;
    }
    // Each request claims at most one row. Parallel requests are safe because
    // the worker uses SELECT ... FOR UPDATE SKIP LOCKED; no claimed-but-unstarted
    // list can strand files as `registering` when this process stops.
    // CLAIM_LIMIT is read from the panel-backed processorClaimLimit setting;
    // the Worker endpoint still atomically fences every individual claim.
    const concurrency = Math.max(1, CLAIM_LIMIT);
    const results = await Promise.allSettled(Array.from({ length: concurrency }, () => runRegistrationJob()));
    let registered = 0;
    results.forEach(result => {
        if (result.status === 'fulfilled') {
            registered += Number(result.value.registered || 0);
            return;
        }
        log('registration:request-error', {
            error: result.reason instanceof Error
                ? result.reason.message
                : String(result.reason),
        });
    });
    if (registered > 0) {
        log('registration:completed', { registered, concurrency });
    }
    return registered;
};
const loadRuntimeConfig = async () => {
    try {
        const config = await orchestratorRequest('/jobs/config')
            .then(response => response.json());
        if (MANAGED)
            managedStop = config.managedStop === true;
        const number = (key, fallback) => {
            const parsed = Number(config[key]);
            return Number.isFinite(parsed) ? Math.round(parsed) : fallback;
        };
        POLL_INTERVAL_MS = number('pollIntervalMs', POLL_INTERVAL_MS);
        IDLE_INTERVAL_MS = number('idleIntervalMs', IDLE_INTERVAL_MS);
        HEARTBEAT_INTERVAL_MS = number('heartbeatIntervalMs', HEARTBEAT_INTERVAL_MS);
        CLAIM_LIMIT = number('claimLimit', CLAIM_LIMIT);
        PROCESSOR_REGISTRATION_ENABLED = config.processorRegistrationEnabled === true ||
            config.processorRegistrationEnabled === 'true' ||
            config.processorRegistrationEnabled === 1 ||
            config.processorRegistrationEnabled === '1';
        lastRuntimeConfigLoadedAt = Date.now();
        return true;
    }
    catch (error) {
        log('config:fallback', {
            error: error instanceof Error ? error.message : String(error),
        });
        return false;
    }
};
const refreshRuntimeConfigIfDue = async () => {
    const refreshIntervalMs = Math.max(POLL_INTERVAL_MS, IDLE_INTERVAL_MS, HEARTBEAT_INTERVAL_MS);
    if (Date.now() - lastRuntimeConfigLoadedAt < refreshIntervalMs) {
        return;
    }
    await loadRuntimeConfig();
};
const sendProcessorPresence = () => orchestratorRequest('/processors/heartbeat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
        processorId: BACKEND_PROCESSOR_ID,
        platform: `${process.platform}/${process.arch}`,
        state: activeJobForShutdown ? 'processing' : 'idle',
    }),
}).then(() => undefined);
const getPreviewWindow = (durationSeconds) => {
    const safeDuration = (typeof durationSeconds === 'number' &&
        Number.isFinite(durationSeconds) &&
        durationSeconds > 0) ? durationSeconds : 0;
    const desiredStart = 60;
    const desiredEnd = 300;
    const windowStart = safeDuration >= desiredStart
        ? desiredStart
        : Math.max(safeDuration * 0.5, 0);
    const windowEnd = safeDuration >= desiredEnd
        ? desiredEnd
        : Math.max(windowStart, safeDuration);
    const midpoint = Math.max(windowStart + (windowEnd - windowStart) / 2, 0);
    const previewDuration = safeDuration > 0
        ? Math.min(PREVIEW_DURATION_SECONDS, Math.max(1, safeDuration * PREVIEW_MAX_DURATION_RATIO))
        : PREVIEW_DURATION_SECONDS;
    const previewSeek = Math.min(Math.max(midpoint - previewDuration / 2, 0), Math.max(safeDuration - previewDuration, 0));
    return {
        midpoint,
        previewSeek,
        previewDuration,
    };
};
const probeVideo = async (inputPath) => new Promise((resolve, reject) => {
    ffmpeg(inputPath).ffprobe((error, data) => {
        if (error) {
            reject(error);
            return;
        }
        const videoStream = data.streams?.find(stream => stream.codec_type === 'video');
        const audioStream = data.streams?.find(stream => stream.codec_type === 'audio');
        const parseMaybeNumber = (v) => {
            if (typeof v === 'number') {
                return Number.isFinite(v) ? v : undefined;
            }
            if (typeof v === 'string') {
                const n = parseFloat(v);
                return Number.isFinite(n) ? n : undefined;
            }
            return undefined;
        };
        const durationSeconds = parseMaybeNumber(videoStream?.duration) ??
            parseMaybeNumber(data?.format?.duration);
        const frameRateRaw = videoStream?.avg_frame_rate;
        let frameRate;
        if (frameRateRaw && frameRateRaw !== '0/0') {
            const [numerator, denominator] = frameRateRaw.split('/');
            const numeratorNumber = Number(numerator);
            const denominatorNumber = Number(denominator);
            frameRate = denominatorNumber !== 0
                ? numeratorNumber / denominatorNumber
                : undefined;
        }
        resolve({
            metadata: {
                durationSeconds,
                frameRate,
                mediaWidth: videoStream?.width,
                mediaHeight: videoStream?.height,
                videoCodec: videoStream?.codec_name,
                audioCodec: audioStream?.codec_name,
            },
            subtitleTracks: getEmbeddedSubtitleTracks(data.streams),
        });
    });
});
const generateDerivatives = async (inputPath, fileNameBase, durationSeconds, onPreviewProgress) => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'processor-'));
    const posterPath = path.join(tempDir, `${fileNameBase}-poster.jpg`);
    const inlinePosterPath = path.join(tempDir, `${fileNameBase}-poster-inline.webp`);
    const previewPath = path.join(tempDir, `${fileNameBase}-preview.mp4`);
    const { midpoint, previewSeek, previewDuration, } = getPreviewWindow(durationSeconds);
    await new Promise((resolve, reject) => {
        ffmpeg(inputPath)
            .seekInput(midpoint)
            .frames(1)
            .outputOptions(['-qscale:v 2'])
            .output(posterPath)
            .on('end', () => resolve())
            .on('error', reject)
            .run();
    });
    let posterBlurData;
    try {
        await new Promise((resolve, reject) => {
            ffmpeg(posterPath)
                .frames(1)
                .outputOptions([
                '-vf', 'scale=640:-2:flags=lanczos',
                '-c:v', 'libwebp', '-quality', '55', '-preset', 'picture',
            ])
                .output(inlinePosterPath)
                .on('end', () => resolve())
                .on('error', reject)
                .run();
        });
        let inlinePoster = await fs.readFile(inlinePosterPath);
        if (inlinePoster.length > 35_980) {
            const smallerPosterPath = path.join(tempDir, `${fileNameBase}-poster-inline-small.webp`);
            await new Promise((resolve, reject) => {
                ffmpeg(posterPath)
                    .frames(1)
                    .outputOptions([
                    '-vf', 'scale=480:-2:flags=lanczos',
                    '-c:v', 'libwebp', '-quality', '45', '-preset', 'picture',
                ])
                    .output(smallerPosterPath)
                    .on('end', () => resolve())
                    .on('error', reject)
                    .run();
            });
            inlinePoster = await fs.readFile(smallerPosterPath);
        }
        if (inlinePoster.length > 35_980) {
            const smallestPosterPath = path.join(tempDir, `${fileNameBase}-poster-inline-smallest.webp`);
            await new Promise((resolve, reject) => {
                ffmpeg(posterPath)
                    .frames(1)
                    .outputOptions([
                    '-vf', 'scale=320:-2:flags=lanczos',
                    '-c:v', 'libwebp', '-quality', '40', '-preset', 'picture',
                ])
                    .output(smallestPosterPath)
                    .on('end', () => resolve())
                    .on('error', reject)
                    .run();
            });
            inlinePoster = await fs.readFile(smallestPosterPath);
        }
        if (inlinePoster.length > 35_980) {
            throw new Error('Inline video poster exceeds the accepted size');
        }
        posterBlurData = `data:image/webp;base64,${inlinePoster.toString('base64')}`;
    }
    catch (error) {
        log('job:poster-placeholder-failed', {
            error: error instanceof Error ? error.message : String(error),
        });
    }
    await new Promise((resolve, reject) => {
        ffmpeg(inputPath)
            .seekInput(previewSeek)
            .duration(previewDuration)
            .videoCodec('libx264')
            .noAudio()
            .outputOptions([
            '-movflags', 'faststart',
            '-preset', 'veryfast',
            '-pix_fmt', 'yuv420p',
            '-vf',
            `scale='min(${PREVIEW_MAX_WIDTH},iw)':-2`,
        ])
            .output(previewPath)
            .on('progress', progress => onPreviewProgress?.(progress))
            .on('end', () => resolve())
            .on('error', reject)
            .run();
    });
    const [posterBuffer, previewBuffer] = await Promise.all([
        fs.readFile(posterPath),
        fs.readFile(previewPath),
    ]);
    await fs.rm(tempDir, { recursive: true, force: true });
    return { posterBuffer, previewBuffer, posterBlurData };
};
const generateCompatibilityStream = async (inputPath, outputPath, metadata, onProgress) => {
    const strategy = getCompatibilityStreamStrategy(metadata);
    return new Promise((resolve, reject) => {
        const command = ffmpeg(inputPath)
            .videoCodec(strategy === 'remux' ? 'copy' : 'libx264')
            .audioCodec(strategy === 'remux' ? 'copy' : 'aac');
        const commonOptions = [
            '-map', '0:v:0',
            '-map', '0:a:0?',
            '-sn',
            '-movflags', '+faststart',
            '-max_muxing_queue_size', '1024',
        ];
        const codecOptions = strategy === 'remux'
            ? [
                '-tag:v', metadata.videoCodec?.toLowerCase() === 'hevc'
                    ? 'hvc1'
                    : 'avc1',
            ]
            : [
                '-preset', MOBILE_COMPATIBILITY_ENCODING.preset,
                '-crf', MOBILE_COMPATIBILITY_ENCODING.crf,
                '-pix_fmt', 'yuv420p',
                '-profile:v', 'high',
                '-tag:v', 'avc1',
                '-profile:a', 'aac_low',
                '-b:a', MOBILE_COMPATIBILITY_ENCODING.audioBitrate,
            ];
        command
            .outputOptions([...commonOptions, ...codecOptions])
            .output(outputPath)
            .on('progress', progress => onProgress?.(progress))
            .on('end', () => resolve())
            .on('error', reject)
            .run();
    });
};
const generateCanonicalMp4 = async (inputPath, outputPath, metadata, onProgress) => new Promise((resolve, reject) => {
    const strategy = getCanonicalMp4Strategy(metadata);
    const command = ffmpeg(inputPath);
    if (strategy === 'remux') {
        command.videoCodec('copy').audioCodec('copy').outputOptions([
            '-map', '0:v:0',
            '-map', '0:a:0?',
            '-sn',
            '-movflags', '+faststart',
            '-tag:v', metadata.videoCodec?.toLowerCase() === 'hevc' ? 'hvc1' : 'avc1',
        ]);
    }
    else {
        command.videoCodec('libx264').audioCodec('alac').outputOptions([
            '-map', '0:v:0',
            '-map', '0:a:0?',
            '-sn',
            '-movflags', '+faststart',
            '-qp', '0',
            '-preset', 'veryfast',
        ]);
    }
    command
        .output(outputPath)
        .on('progress', progress => onProgress?.(progress))
        .on('end', () => resolve())
        .on('error', reject)
        .run();
});
const streamDerivativeExists = async (key) => orchestratorRequest(`/jobs/storage/status?key=${encodeURIComponent(key)}`)
    .then(response => response.json())
    .then(data => Boolean(data.exists));
const extractEmbeddedSubtitles = async (inputPath, fileNameBase, tracks) => {
    if (tracks.length === 0) {
        return [];
    }
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'processor-subs-'));
    const extracted = [];
    try {
        for (const track of tracks) {
            const fileName = `${fileNameBase}-subtitles.${track.token}.vtt`;
            const outputPath = path.join(tempDir, fileName);
            try {
                await new Promise((resolve, reject) => {
                    ffmpeg(inputPath)
                        .outputOptions([
                        '-map', `0:${track.streamIndex}`,
                        '-c:s', 'webvtt',
                        '-f', 'webvtt',
                    ])
                        .output(outputPath)
                        .on('end', () => resolve())
                        .on('error', reject)
                        .run();
                });
                extracted.push({
                    ...track,
                    fileName,
                    buffer: await fs.readFile(outputPath),
                });
            }
            catch (error) {
                log('job:subtitle-skipped', {
                    streamIndex: track.streamIndex,
                    codecName: track.codecName,
                    error: error instanceof Error ? error.message : String(error),
                });
            }
        }
        return extracted;
    }
    finally {
        await fs.rm(tempDir, { recursive: true, force: true });
    }
};
const completeJob = async (job, metadata, posterBuffer, posterBlurData, previewBuffer, subtitleFiles) => {
    const formData = new FormData();
    formData.set('photoId', job.photoId);
    formData.set('fileNameBase', job.fileNameBase);
    formData.set('metadata', JSON.stringify(metadata));
    if (posterBlurData) {
        formData.set('blurData', posterBlurData);
    }
    formData.set('poster', new File([toArrayBuffer(posterBuffer)], `${job.fileNameBase}-poster.jpg`, {
        type: 'image/jpeg',
    }));
    formData.set('subtitleTracks', JSON.stringify(subtitleFiles.map(track => ({
        fileName: track.fileName,
        lang: track.language,
        label: track.label,
    }))));
    subtitleFiles.forEach(track => {
        formData.append('subtitles', new File([toArrayBuffer(track.buffer)], track.fileName, {
            type: 'text/vtt',
        }));
    });
    formData.set('preview', new File([toArrayBuffer(previewBuffer)], `${job.fileNameBase}-preview.mp4`, {
        type: 'video/mp4',
    }));
    await orchestratorRequest('/jobs/complete', {
        method: 'POST',
        body: formData,
    });
};
const failJob = async (job, error) => {
    await orchestratorRequest('/jobs/fail', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            photoId: job.photoId,
            transcodeError: error instanceof Error ? error.message : 'Processing failed',
        }),
    }).catch(() => undefined);
};
let activeJobForShutdown;
let shutdownStarted = false;
const handleProcessorShutdown = async (signal) => {
    if (shutdownStarted) {
        return;
    }
    shutdownStarted = true;
    stopVideoTools();
    log('processor:interrupted', {
        signal,
        photoId: activeJobForShutdown?.photoId,
    });
    if (activeJobForShutdown) {
        if (MANAGED)
            await orchestratorRequest('/jobs/release', { method: 'POST', signal: AbortSignal.timeout(15_000),
                headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ photoId: activeJobForShutdown.photoId }) })
                .catch(() => undefined);
        else
            await failJob(activeJobForShutdown, new Error(`Processor interrupted by ${signal}`));
    }
    process.exit(0);
};
process.once('SIGINT', () => { void handleProcessorShutdown('SIGINT'); });
process.once('SIGTERM', () => { void handleProcessorShutdown('SIGTERM'); });
if (process.send) {
    process.once('disconnect', () => { void handleProcessorShutdown('desktop disconnected'); });
    process.on('message', message => {
        if (message === 'shutdown')
            void handleProcessorShutdown('desktop disabled');
    });
}
const heartbeatJob = async (job, note) => orchestratorRequest('/jobs/heartbeat', {
    method: 'POST',
    headers: {
        'Content-Type': 'application/json',
    },
    body: JSON.stringify({
        photoId: job.photoId,
        note,
    }),
}).catch(() => undefined);
const createFfmpegProgressReporter = ({ job, stage, durationSeconds, updateHeartbeat, }) => {
    let lastPercent = -1;
    let lastUpdateAt = 0;
    return progress => {
        const rawPercent = getFfmpegProgressPercent(progress, durationSeconds);
        if (rawPercent === undefined) {
            return;
        }
        const percent = Math.min(99, Math.max(0, Math.floor(rawPercent)));
        const now = Date.now();
        if (percent === lastPercent || (percent < lastPercent + 2 && now - lastUpdateAt < 5_000)) {
            return;
        }
        lastPercent = percent;
        lastUpdateAt = now;
        const note = `${stage}: ${percent}%`;
        log('job:progress', { photoId: job.photoId, stage, percent });
        void updateHeartbeat(note).catch(() => log('job:heartbeat-retry', { photoId: job.photoId }));
    };
};
const processJob = async (job) => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'video-job-'));
    const inputPath = path.join(tempDir, `${job.fileNameBase}.${job.extension || 'mp4'}`);
    let heartbeat;
    let heartbeatNote = 'Starting video processing';
    const updateHeartbeat = (note) => {
        heartbeatNote = note;
        return heartbeatJob(job, note);
    };
    try {
        activeJobForShutdown = job;
        log('job:start', {
            photoId: job.photoId,
            fileNameBase: job.fileNameBase,
        });
        await updateHeartbeat('Downloading source video: 0%');
        heartbeat = setInterval(() => {
            void heartbeatJob(job, heartbeatNote).catch(() => log('job:heartbeat-retry', { photoId: job.photoId }));
        }, HEARTBEAT_INTERVAL_MS);
        for (let attempt = 1; attempt <= DOWNLOAD_ATTEMPTS; attempt += 1) {
            const controller = new AbortController();
            let idleTimer;
            const resetIdleTimer = () => {
                if (idleTimer) {
                    clearTimeout(idleTimer);
                }
                idleTimer = setTimeout(() => controller.abort(), DOWNLOAD_IDLE_TIMEOUT_MS);
            };
            try {
                const response = await fetch(job.sourceUrl, { signal: controller.signal });
                if (!response.ok) {
                    throw new Error(`Failed to download source video (${response.status})`);
                }
                if (!response.body) {
                    throw new Error('Source video download returned no response body');
                }
                const contentLength = Number(response.headers.get('content-length'));
                let downloadedBytes = 0;
                let lastDownloadPercent = -1;
                log('job:download-started', {
                    photoId: job.photoId,
                    attempt,
                    contentLength: Number.isFinite(contentLength) ? contentLength : undefined,
                });
                resetIdleTimer();
                const progress = new Transform({
                    transform(chunk, _encoding, callback) {
                        resetIdleTimer();
                        downloadedBytes += chunk.length;
                        if (Number.isFinite(contentLength) && contentLength > 0) {
                            const percent = Math.min(99, Math.floor(downloadedBytes / contentLength * 100));
                            if (percent >= lastDownloadPercent + 5) {
                                lastDownloadPercent = percent;
                                log('job:progress', {
                                    photoId: job.photoId,
                                    stage: 'Downloading source video',
                                    percent,
                                });
                                void updateHeartbeat(`Downloading source video: ${percent}%`).catch(() => log('job:heartbeat-retry', { photoId: job.photoId }));
                            }
                        }
                        callback(null, chunk);
                    },
                });
                await pipeline(Readable.fromWeb(response.body), progress, createWriteStream(inputPath));
                break;
            }
            catch (error) {
                if (attempt >= DOWNLOAD_ATTEMPTS) {
                    if (controller.signal.aborted) {
                        throw new Error('Source download stalled with no byte progress');
                    }
                    throw error;
                }
                log('job:download-retry', {
                    photoId: job.photoId,
                    attempt,
                    error: error instanceof Error ? error.message : String(error),
                });
            }
            finally {
                if (idleTimer) {
                    clearTimeout(idleTimer);
                }
            }
        }
        log('job:downloaded', {
            photoId: job.photoId,
            inputPath,
        });
        await updateHeartbeat('Probing source video');
        const { metadata, subtitleTracks } = await probeVideo(inputPath);
        log('job:metadata', {
            photoId: job.photoId,
            ...metadata,
        });
        if (job.canonicalOutputKey) {
            await updateHeartbeat('Creating canonical MP4: 0%');
            const canonicalPath = path.join(tempDir, `${job.fileNameBase}.mp4`);
            await generateCanonicalMp4(inputPath, canonicalPath, metadata, createFfmpegProgressReporter({
                job,
                stage: 'Creating canonical MP4',
                durationSeconds: metadata.durationSeconds,
                updateHeartbeat,
            }));
            const canonicalSize = (await fs.stat(canonicalPath)).size;
            await updateHeartbeat('Uploading canonical MP4: 0%');
            let lastCanonicalUploadPercent = -1;
            await uploadStreamDerivative({
                request: orchestratorRequest,
                filePath: canonicalPath,
                key: job.canonicalOutputKey,
                photoId: job.photoId,
                contentType: 'video/mp4',
                onProgress: (completed, total) => {
                    const percent = total > 0
                        ? Math.floor(completed / total * 10) * 10
                        : 100;
                    if (percent !== lastCanonicalUploadPercent) {
                        lastCanonicalUploadPercent = percent;
                        log('job:progress', {
                            photoId: job.photoId,
                            stage: 'Uploading canonical MP4',
                            percent,
                        });
                        void updateHeartbeat(`Uploading canonical MP4: ${percent}%`).catch(() => log('job:heartbeat-retry', { photoId: job.photoId }));
                    }
                },
            });
            await orchestratorRequest('/jobs/canonical/commit', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    photoId: job.photoId,
                    key: job.canonicalOutputKey,
                    size: canonicalSize,
                }),
            });
            log('job:canonical-mp4-committed', {
                photoId: job.photoId,
                key: job.canonicalOutputKey,
                bytes: canonicalSize,
            });
        }
        const streamKey = `${job.fileNameBase}-stream.mp4`;
        const compatibilityStrategy = getCompatibilityStreamStrategy(metadata);
        const mp4MetadataPlacement = job.extension.toLowerCase() === 'mp4'
            ? await getMp4MetadataPlacement(inputPath)
            : 'unknown';
        const faststartStreamRequired = needsFaststartStream(job.extension, metadata, mp4MetadataPlacement, Boolean(job.canonicalOutputKey));
        const compatibilityRequired = job.canonicalOutputKey
            ? compatibilityStrategy === 'transcode'
            : needsCompatibilityStream(job.extension, metadata) ||
                faststartStreamRequired;
        if (faststartStreamRequired) {
            log('job:late-mp4-metadata', { photoId: job.photoId, streamKey });
        }
        const rebuildCompatibilityStream = job.processingReason?.toLowerCase().includes('compatibility stream') ??
            false;
        if (compatibilityRequired &&
            (rebuildCompatibilityStream || !await streamDerivativeExists(streamKey))) {
            const streamStrategy = getCompatibilityStreamStrategy(metadata);
            await updateHeartbeat(streamStrategy === 'remux'
                ? 'Remuxing original-quality compatibility stream'
                : 'Generating mobile-compatible video stream');
            const streamPath = path.join(tempDir, streamKey);
            await generateCompatibilityStream(inputPath, streamPath, metadata, createFfmpegProgressReporter({
                job,
                stage: streamStrategy === 'remux'
                    ? 'Remuxing compatibility stream'
                    : 'Generating mobile-compatible stream',
                durationSeconds: metadata.durationSeconds,
                updateHeartbeat,
            }));
            const streamBytes = (await fs.stat(streamPath)).size;
            log('job:stream-ready', {
                photoId: job.photoId,
                streamKey,
                streamBytes,
                streamStrategy,
            });
            await updateHeartbeat('Uploading mobile-compatible stream: 0%');
            let lastProgressPercent = -1;
            await uploadStreamDerivative({
                request: orchestratorRequest,
                filePath: streamPath,
                key: streamKey,
                photoId: job.photoId,
                contentType: 'video/mp4',
                onProgress: (completed, total) => {
                    const percent = total > 0 ? Math.floor(completed / total * 10) * 10 : 100;
                    if (percent !== lastProgressPercent) {
                        lastProgressPercent = percent;
                        log('job:stream-upload-progress', {
                            photoId: job.photoId,
                            percent,
                        });
                        void updateHeartbeat(`Uploading mobile-compatible stream: ${percent}%`).catch(() => log('job:heartbeat-retry', { photoId: job.photoId }));
                    }
                },
            });
            log('job:stream-uploaded', {
                photoId: job.photoId,
                streamKey,
                streamBytes,
            });
        }
        await updateHeartbeat('Generating poster and preview: 0%');
        const { posterBuffer, previewBuffer, posterBlurData } = await generateDerivatives(inputPath, job.fileNameBase, metadata.durationSeconds, createFfmpegProgressReporter({
            job,
            stage: 'Generating preview',
            durationSeconds: Math.min(PREVIEW_DURATION_SECONDS, Math.max(1, (metadata.durationSeconds || 0) *
                PREVIEW_MAX_DURATION_RATIO)),
            updateHeartbeat,
        }));
        await updateHeartbeat('Extracting embedded subtitles');
        const subtitleFiles = await extractEmbeddedSubtitles(inputPath, job.fileNameBase, subtitleTracks);
        log('job:derivatives-ready', {
            photoId: job.photoId,
            posterBytes: posterBuffer.byteLength,
            previewBytes: previewBuffer.byteLength,
            subtitleTracks: subtitleFiles.map(track => ({
                fileName: track.fileName,
                language: track.language,
                label: track.label,
            })),
        });
        await updateHeartbeat('Uploading processed files');
        await completeJob(job, metadata, posterBuffer, posterBlurData, previewBuffer, subtitleFiles);
        log('job:complete', {
            photoId: job.photoId,
        });
    }
    catch (error) {
        log('job:failed', {
            photoId: job.photoId,
            error: error instanceof Error ? error.message : String(error),
        });
        await failJob(job, error);
        throw error;
    }
    finally {
        if (activeJobForShutdown?.photoId === job.photoId) {
            activeJobForShutdown = undefined;
        }
        if (heartbeat) {
            clearInterval(heartbeat);
        }
        await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
};
const runOnce = async () => {
    await refreshRuntimeConfigIfDue();
    if (MANAGED && (managedStop || !lifecycle?.canClaim()))
        return 0;
    const jobs = await claimJobs();
    if (jobs.length)
        lifecycle?.activity();
    log('poll:claimed', {
        count: jobs.length,
        photoIds: jobs.map(job => job.photoId),
    });
    const processingPromise = (async () => {
        let processed = 0;
        for (const job of jobs) {
            await processJob(job);
            lifecycle?.activity();
            processed += 1;
        }
        return processed;
    })();
    const processed = await processingPromise;
    log('poll:completed', { processed });
    return processed;
};
const runRegistrationLoop = async () => {
    // Registration is deliberately independent from video processing. A long
    // FFmpeg job must not pause registration polling; each pull still claims
    // one row atomically and uses the panel-backed concurrency limit.
    while (!shutdownStarted) {
        try {
            registrationBusy = true;
            await pullRegistrationJobs();
        }
        catch (error) {
            log('registration:loop-error', {
                error: error instanceof Error ? error.message : String(error),
            });
        }
        finally {
            registrationBusy = false;
        }
        await sleep(POLL_INTERVAL_MS);
    }
};
const main = async () => {
    const ffmpegPath = process.env.FFMPEG_PATH ?? (await import('ffmpeg-static')).default;
    const ffprobeBinary = process.env.FFPROBE_PATH ?? (await import('ffprobe-static')).default;
    const ffprobePath = typeof ffprobeBinary === 'string' ? ffprobeBinary : ffprobeBinary.path;
    if (typeof ffmpegPath === 'string' && ffmpegPath && existsSync(ffmpegPath)) {
        ffmpeg.setFfmpegPath(ffmpegPath);
    }
    if (ffprobePath && existsSync(ffprobePath))
        ffmpeg.setFfprobePath(ffprobePath);
    if (!await loadRuntimeConfig()) {
        throw new Error('Unable to authenticate with the Backend Orchestrator; ' +
            'check BACKEND_ORCHESTRATOR_BASE_URL and BACKEND_PROCESSOR_SHARED_SECRET');
    }
    await sendProcessorPresence().catch(() => undefined);
    process.send?.('ready');
    const presence = setInterval(() => {
        void sendProcessorPresence().catch(error => log('presence:error', {
            error: error instanceof Error ? error.message : String(error),
        }));
    }, Math.max(HEARTBEAT_INTERVAL_MS, 5_000));
    presence.unref();
    log('processor:start', {
        processorId: BACKEND_PROCESSOR_ID,
        orchestrator: BACKEND_ORCHESTRATOR_BASE_URL_NORMALIZED,
        pollIntervalMs: POLL_INTERVAL_MS,
        idleIntervalMs: IDLE_INTERVAL_MS,
        heartbeatIntervalMs: HEARTBEAT_INTERVAL_MS,
        claimLimit: CLAIM_LIMIT,
        runOnce: RUN_ONCE,
        ffmpegPath,
        ffprobePath,
    });
    if (RUN_ONCE) {
        await pullRegistrationJobs();
        await runOnce();
        return;
    }
    void runRegistrationLoop();
    if (lifecycle) {
        const ceiling = setTimeout(() => { void handleProcessorShutdown('managed runtime limit'); }, lifecycle.maxMs);
        ceiling.unref();
    }
    while (!shutdownStarted) {
        try {
            const processed = await runOnce();
            if (processed === 0) {
                log('poll:idle');
            }
            if (lifecycle && (managedStop || lifecycle.shouldExit(registrationBusy || Boolean(activeJobForShutdown)))) {
                shutdownStarted = true;
                clearInterval(presence);
                log('processor:drained');
                return;
            }
            await sleep(processed > 0 ? POLL_INTERVAL_MS : IDLE_INTERVAL_MS);
        }
        catch (error) {
            log('processor:error', {
                error: error instanceof Error ? error.message : String(error),
            });
            await sleep(IDLE_INTERVAL_MS);
        }
    }
};
void main();
