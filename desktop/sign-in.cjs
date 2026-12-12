const { createHash, randomBytes, timingSafeEqual } = require('node:crypto');
const http = require('node:http');

const opaque = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(value);
const secret = () => randomBytes(32).toString('base64url');
const challenge = value => createHash('sha256').update(value).digest('base64url');
const clientId = 'nileframe-windows';

function waitForBrowser(openExternal, origin) {
  const verifier = secret();
  const state = secret();
  return new Promise((resolve, reject) => {
    const server = http.createServer();
    const timeout = setTimeout(() => finish(new Error('Sign-in timed out.')), 180_000);
    const finish = (error, result) => {
      clearTimeout(timeout);
      server.close();
      error ? reject(error) : resolve(result);
    };
    server.on('error', finish);
    server.on('request', (request, response) => {
      const address = server.address();
      const callback = 'http://127.0.0.1:' + address.port + '/api/v1/desktop/callback';
      const url = new URL(request.url, callback);
      const returned = url.searchParams.get('state');
      const code = url.searchParams.get('code');
      if (request.method !== 'GET' || request.headers.host !== '127.0.0.1:' + address.port ||
          url.pathname !== '/api/v1/desktop/callback' || !opaque(returned) || !opaque(code) ||
          !timingSafeEqual(Buffer.from(returned), Buffer.from(state))) {
        response.writeHead(400).end('This is not the pending Nileframe sign-in.');
        return;
      }
      response.writeHead(200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'Connection': 'close',
      }).end('Connected to Nileframe. You can return to the app.');
      finish(null, { code, code_verifier: verifier, client_id: clientId, redirect_uri: callback });
    });
    server.listen(0, '127.0.0.1', () => {
      const redirect = 'http://127.0.0.1:' + server.address().port + '/api/v1/desktop/callback';
      const url = new URL('/desktop/connect', origin);
      url.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirect,
        code_challenge: challenge(verifier),
        code_challenge_method: 'S256',
        state,
      }).toString();
      Promise.resolve(openExternal(url.href)).catch(finish);
    });
  });
}

module.exports = { challenge, opaque, secret, waitForBrowser };
