import library from 'fluent-ffmpeg';

const running = new Set<ReturnType<typeof library>>();
const desktopThreads = process.env.NILEFRAME_DESKTOP_PROCESSOR === '1'
  ? Math.max(1, Math.min(2, Number(process.env.NILEFRAME_VIDEO_THREADS) || 1)) : null;
const ffmpeg = Object.assign((...args: unknown[]) => {
  const command = Reflect.apply(library, undefined, args) as ReturnType<typeof library>;
  if (desktopThreads !== null) {
    const threads = String(Math.trunc(desktopThreads));
    command.inputOptions('-threads', threads).outputOptions(
      '-threads', threads, '-filter_threads', threads, '-filter_complex_threads', threads,
    );
  }
  command.on('start', () => running.add(command));
  command.once('end', () => running.delete(command));
  command.once('error', () => running.delete(command));
  return command;
}, library) as typeof library;

export function stopVideoTools() {
  for (const command of running) command.kill('SIGKILL');
  running.clear();
}

export default ffmpeg;
