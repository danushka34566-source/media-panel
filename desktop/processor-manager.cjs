const { fork } = require('node:child_process');
const { existsSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function startProcessor(connection, device) {
  const script = path.join(__dirname, 'processor-bundle.cjs');
  const videoTools = __dirname.includes('app.asar')
    ? path.join(process.resourcesPath, 'video-tools')
    : path.join(__dirname, 'vendor', 'video-tools');
  const ffmpeg = process.env.FFMPEG_PATH || path.join(videoTools, 'ffmpeg.exe');
  const ffprobe = process.env.FFPROBE_PATH || path.join(videoTools, 'ffprobe.exe');
  if (!existsSync(script) || !ffmpeg || !ffprobe || !existsSync(ffmpeg) || !existsSync(ffprobe)) {
    throw new Error('Build and install the dedicated video processor and its FFmpeg binaries.');
  }

  const env = {
    Path: process.env.Path ?? process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    TEMP: os.tmpdir(),
    TMP: os.tmpdir(),
    ELECTRON_RUN_AS_NODE: '1',
    NILEFRAME_DESKTOP_PROCESSOR: '1',
    NILEFRAME_VIDEO_THREADS: String(Math.max(1, Math.min(2, Math.floor(os.availableParallelism() / 2)))),
    MEDIA_PANEL_BASE_URL: connection.origin,
    BACKEND_PROCESSOR_ID: device.id,
    BACKEND_PROCESSOR_SHARED_SECRET: device.credential,
    FFMPEG_PATH: ffmpeg,
    FFPROBE_PATH: ffprobe,
  };
  const child = fork(script, [], {
    execPath: process.execPath, execArgv: [], env, windowsHide: true,
    stdio: ['ignore','ignore','ignore','ipc'],
  });
  const listening = new Promise((resolve, reject) => {
    const deadline = setTimeout(() => {
      if (child.connected) child.send('shutdown');
      reject(new Error('The dedicated video processor could not connect to the panel.'));
    }, 30_000);
    const finish = (error) => {
      clearTimeout(deadline);
      if (error) reject(error);
      else resolve();
    };
    child.once('message', message => {
      finish(message === 'ready' ? undefined : new Error('The processor returned an invalid status.'));
    });
    child.once('error', finish);
    child.once('exit', () => finish(new Error('The video processor exited during startup.')));
  });
  return { child, listening };
}

async function stopProcessor(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise(resolve => {
    const deadline = setTimeout(() => { child.kill(); resolve(); }, 8000);
    child.once('exit', () => { clearTimeout(deadline); resolve(); });
    if (child.connected) child.send('shutdown');
    else child.kill();
  });
}

module.exports = { startProcessor, stopProcessor };
