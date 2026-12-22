/* AMO API 공통 부분 (amo-check.mjs, amo-listing.mjs 가 함께 쓴다)
   키는 환경 변수로만 읽고, 키나 계정 정보는 출력하지 않는다. */
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const BASE = process.env.AMO_BASE_URL || 'https://addons.mozilla.org/api/v5/';
const issuer = (process.env.AMO_JWT_ISSUER || '').trim();
const secret = (process.env.AMO_JWT_SECRET || '').trim();

export function fail(msg) {
  console.log('::error::' + msg);
  process.exit(1);
}

const missing = [!issuer && 'AMO_JWT_ISSUER', !secret && 'AMO_JWT_SECRET'].filter(Boolean);
if (missing.length) {
  fail('저장된 Secret 이 없습니다: ' + missing.join(', ') +
       ' (Settings → Secrets and variables → Actions → Secrets 탭에서 이름을 확인하세요)');
}

function token() {
  const enc = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const body = enc({ alg: 'HS256', typ: 'JWT' }) + '.' +
               enc({ iss: issuer, jti: randomUUID(), iat: now, exp: now + 60 });
  return body + '.' + createHmac('sha256', secret).update(body).digest('base64url');
}

export function request(path, method = 'GET', data) {
  const headers = { Authorization: 'JWT ' + token() };
  if (data) headers['Content-Type'] = 'application/json';
  return fetch(BASE + path, { method, headers, body: data ? JSON.stringify(data) : undefined });
}

export const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
export const guid = manifest.browser_specific_settings.gecko.id;
export const addonPath = 'addons/addon/' + encodeURIComponent(guid) + '/';
