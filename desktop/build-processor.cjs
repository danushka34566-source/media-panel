const { buildSync } = require('esbuild');
const path = require('node:path');

buildSync({
  entryPoints: [path.join(__dirname, '../workers/backend-processor/src/index.ts')],
  outfile: path.join(__dirname, 'processor-bundle.cjs'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['fluent-ffmpeg', 'ffmpeg-static', 'ffprobe-static'],
});
