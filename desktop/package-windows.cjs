const { spawnSync } = require('node:child_process');

const origin = URL.parse(process.env.NILEFRAME_DESKTOP_ORIGIN ?? '');
if (!origin || origin.protocol !== 'https:' || origin.href !== origin.origin + '/') {
  throw new Error('NILEFRAME_DESKTOP_ORIGIN must be the dashboard HTTPS origin.');
}

const builder = require.resolve('electron-builder/out/cli/cli.js');
const steps = [
  ['prepare-video-tools.cjs'],
  ['build-processor.cjs'],
  [builder, '--win', ...process.argv.slice(2), '--publish', 'never',
    `-c.extraMetadata.nileframeDashboardOrigin=${origin.origin}`],
];

for (const args of steps) {
  const result = spawnSync(process.execPath, args, { cwd: __dirname, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.exitCode = result.status ?? 1;
    break;
  }
}
