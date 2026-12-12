const { createHash } = require('node:crypto');
const { createReadStream, createWriteStream } = require('node:fs');
const { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const { execFileSync } = require('node:child_process');
const { pipeline } = require('node:stream/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');

const version = '9.1';
const archiveName = `ffmpeg-${version}-essentials_build.zip`;
const checksum = 'b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd';
const output = path.join(__dirname, 'vendor', 'video-tools');
const files = ['ffmpeg.exe', 'ffprobe.exe', 'LICENSE'];

async function sha256(filename) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filename)) hash.update(chunk);
  return hash.digest('hex');
}

async function prepared() {
  try {
    const manifest = JSON.parse(await readFile(path.join(output, 'manifest.json'), 'utf8'));
    if (manifest.archive !== checksum) return false;
    const matches = await Promise.all(files.map(async file => (
      (await sha256(path.join(output, file))) === manifest.files[file]
    )));
    return matches.every(Boolean);
  } catch {
    return false;
  }
}

async function prepare() {
  if (await prepared()) return;
  if (process.platform !== 'win32' || process.arch !== 'x64') {
    throw new Error('The Windows x64 desktop app requires a Windows x64 build environment.');
  }
  const work = await mkdtemp(path.join(tmpdir(), 'nileframe-video-'));
  try {
    const archive = path.join(work, archiveName);
    const response = await fetch(`https://www.gyan.dev/ffmpeg/builds/packages/${archiveName}`, {
      signal: AbortSignal.timeout(180_000),
    });
    if (!response.ok || !response.body) throw new Error('The FFmpeg download is unavailable.');
    await pipeline(response.body, createWriteStream(archive));
    if (await sha256(archive) !== checksum) throw new Error('The FFmpeg archive failed checksum verification.');
    const base = `ffmpeg-${version}-essentials_build`;
    execFileSync('tar.exe', ['-xf', archive, '-C', work, ...files.map(file => (
      `${base}/${file.endsWith('.exe') ? 'bin/' : ''}${file}`
    ))], { windowsHide: true });
    await mkdir(output, { recursive: true });
    const installed = {};
    for (const file of files) {
      const destination = path.join(output, file);
      await copyFile(path.join(work, base, file.endsWith('.exe') ? 'bin' : '', file), destination);
      installed[file] = await sha256(destination);
    }
    await writeFile(path.join(output, 'manifest.json'), JSON.stringify({ archive: checksum, files: installed }));
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

prepare().catch(error => { console.error(error.message); process.exitCode = 1; });
