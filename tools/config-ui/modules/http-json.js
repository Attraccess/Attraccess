'use strict';

const http = require('http');
const https = require('https');

const MAX_RESPONSE_SIZE = 8 * 1024 * 1024;

function parse(chunks) {
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf-8'));
  } catch {
    return null;
  }
}

// Not fetch(): it gives up when no response header arrives within five minutes, and a certificate request can take longer.
function requestJson(url, { method = 'GET', headers = {}, body, timeoutMs = 30_000 } = {}) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const allHeaders = { Accept: 'application/json', ...headers };
    if (payload !== undefined) {
      allHeaders['Content-Type'] = 'application/json';
      allHeaders['Content-Length'] = Buffer.byteLength(payload);
    }
    const client = target.protocol === 'https:' ? https : http;
    const request = client.request(target, { method, headers: allHeaders }, (response) => {
      const chunks = [];
      let size = 0;
      response.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_RESPONSE_SIZE) request.destroy(new Error('response too large'));
        else chunks.push(chunk);
      });
      response.on('end', () => resolve({ status: response.statusCode, body: parse(chunks) }));
      response.on('error', reject);
    });
    const timer = setTimeout(
      () => request.destroy(new Error(`no answer from ${target.host} within ${Math.round(timeoutMs / 1000)} s`)),
      timeoutMs,
    );
    request.on('close', () => clearTimeout(timer));
    // A refused connection to a name with several addresses is an AggregateError without a message.
    request.on('error', (error) => reject(error.message ? error : new Error(error.code || 'connection failed')));
    request.end(payload);
  });
}

module.exports = { requestJson };
