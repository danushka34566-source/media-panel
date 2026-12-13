const { lookup } = require('node:dns/promises');
const { request } = require('node:https');
const ipaddr = require('ipaddr.js');

async function putPart(grant, bytes, checksum, onProgress = () => undefined) {
  const url = new URL(grant.url);
  if (url.protocol !== 'https:' || url.username || url.password || url.port && url.port !== '443') {
    throw new Error('The panel returned an unsafe storage destination.');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = await lookup(host, { all: true });
  if (!addresses.length || addresses.some(({ address }) => ipaddr.process(address).range() !== 'unicast')) {
    throw new Error('The storage destination must resolve to a public HTTPS service.');
  }
  const headers = { 'Content-Length': bytes.length };
  const type = grant.headers?.['Content-Type'];
  if (['image/jpeg','image/png','video/mp4','video/quicktime','video/x-matroska','video/x-msvideo','video/webm','video/x-m4v'].includes(type)) headers['Content-Type'] = type;
  if (checksum) {
    if (grant.headers?.['Content-MD5'] !== checksum) {
      throw new Error('Storage did not confirm the part checksum.');
    }
    headers['Content-MD5'] = checksum;
  }
  return new Promise((resolve, reject) => {
    const upload = request(url, {
      method: 'PUT', headers, agent: false,
      lookup: (_hostname, options, callback) => options.all
        ? callback(null, addresses)
        : callback(null, addresses[0].address, addresses[0].family),
    }, response => {
      response.resume();
      response.once('error', reject);
      response.once('end', () => {
        if (!response.statusCode || response.statusCode < 200 || response.statusCode >= 300) {
          reject(new Error('Storage did not accept this upload part.'));
        } else {
          resolve(response.headers.etag);
        }
      });
    });
    upload.setTimeout(60_000, () => upload.destroy(new Error('Storage transfer timed out.')));
    upload.once('error', reject);
    let offset = 0;
    function writeNext() {
      if (upload.destroyed) return;
      if (offset >= bytes.length) { upload.end(); return; }
      const end = Math.min(offset + 256 * 1024, bytes.length);
      upload.write(bytes.subarray(offset,end), error => {
        if (error) { upload.destroy(error); return; }
        offset = end;
        onProgress(offset);
        writeNext();
      });
    }
    writeNext();
  });
}

module.exports = { putPart };
