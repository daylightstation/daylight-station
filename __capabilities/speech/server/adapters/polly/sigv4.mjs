/**
 * AWS Signature Version 4, for one request. Small on purpose: the speech
 * adapter makes one kind of call, and the AWS SDK is not a dependency here.
 * Verified against AWS's published `get-vanilla` test vector.
 */
import { createHash, createHmac } from 'node:crypto';

const sha256Hex = (data) => createHash('sha256').update(data ?? '').digest('hex');
const hmac = (key, data) => createHmac('sha256', key).update(data).digest();
const encode = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** `20150830T123600Z` from a Date. */
export function amzDate(date) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/**
 * @param {object} req
 * @param {string} req.method
 * @param {string} req.url absolute URL
 * @param {Record<string,string>} [req.headers] headers to sign (host and x-amz-date are added)
 * @param {string} [req.body]
 * @param {{accessKeyId: string, secretAccessKey: string, sessionToken?: string|null}} credentials
 * @param {{region: string, service: string, now: Date}} scope
 * @returns {Record<string,string>} the headers to send, Authorization included
 */
export function signRequest({ method, url, headers = {}, body = '' }, credentials, { region, service, now }) {
  const u = new URL(url);
  const stamp = amzDate(now);
  const day = stamp.slice(0, 8);
  const out = { ...headers, host: u.host, 'x-amz-date': stamp };
  if (credentials.sessionToken) out['x-amz-security-token'] = credentials.sessionToken;

  const names = Object.keys(out).map((k) => k.toLowerCase()).sort();
  const lower = Object.fromEntries(Object.entries(out).map(([k, v]) => [k.toLowerCase(), String(v).trim().replace(/\s+/g, ' ')]));
  const canonicalHeaders = names.map((n) => `${n}:${lower[n]}\n`).join('');
  const signedHeaders = names.join(';');
  const query = [...u.searchParams.entries()]
    .map(([k, v]) => [encode(k), encode(v)])
    .sort(([a, x], [b, y]) => (a === b ? (x < y ? -1 : 1) : (a < b ? -1 : 1)))
    .map(([k, v]) => `${k}=${v}`).join('&');
  const path = u.pathname.split('/').map((seg) => encode(decodeURIComponent(seg))).join('/') || '/';
  const canonical = [method.toUpperCase(), path, query, canonicalHeaders, signedHeaders, sha256Hex(body)].join('\n');

  const credentialScope = `${day}/${region}/${service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', stamp, credentialScope, sha256Hex(canonical)].join('\n');
  const key = hmac(hmac(hmac(hmac(`AWS4${credentials.secretAccessKey}`, day), region), service), 'aws4_request');
  const signature = createHmac('sha256', key).update(toSign).digest('hex');

  out.Authorization = `AWS4-HMAC-SHA256 Credential=${credentials.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return out;
}
