const { open, stat } = require('node:fs/promises');
const path = require('node:path');

const imageTypes = new Set(['.jpg', '.jpeg', '.png']);
const videoTypes = new Map([
  ['.mp4','video/mp4'], ['.mov','video/quicktime'], ['.mkv','video/x-matroska'],
  ['.avi','video/x-msvideo'], ['.webm','video/webm'], ['.m4v','video/x-m4v'],
]);

function canPrepare(filename) {
  const extension = path.extname(filename).toLowerCase();
  return imageTypes.has(extension) || videoTypes.has(extension);
}

async function readImageDimensions(filename) {
  const { imageSize } = require('image-size');
  const file = await open(filename, 'r');
  try {
    const content = Buffer.alloc(1024 * 1024);
    const { bytesRead } = await file.read(content, 0, content.length, 0);
    const { width, height, type } = imageSize(content.subarray(0, bytesRead));
    if (!width || !height || width > 16384 || height > 16384 || !['jpg','png'].includes(type)) {
      throw new Error('Select a supported JPEG or PNG image.');
    }
    return { width, height, mime: type === 'jpg' ? 'image/jpeg' : 'image/png' };
  } finally { await file.close(); }
}

async function prepare(job) {
  const info = await stat(job.path);
  if (!info.isFile() || !info.size) throw new Error('The selected file is empty or unavailable.');
  const location = job.path;
  const extension = path.extname(location).toLowerCase();
  const videoMime = videoTypes.get(extension);
  const source = { location, size: info.size, mtime: info.mtimeMs };
  if (videoMime) {
    return { media: { type: 'video' }, files: { source: { ...source, mime: videoMime } } };
  }
  const { width, height, mime } = await readImageDimensions(location);
  return { media: { type: 'photo', width, height }, files: { source: { ...source, mime } } };
}

module.exports = { canPrepare, prepare };
