/* AMO 등록 정보(이름·요약)의 번역을 amo/listing.json 대로 맞춘다.
   파일에 적힌 언어만 바꾼다. 한국어는 AMO 에서 직접 쓰므로 파일에 두지 않았고,
   보내지 않은 언어는 AMO 가 그대로 둔다. */
import { readFileSync } from 'node:fs';
import { request, fail, addonPath } from './amo-api.mjs';

const want = JSON.parse(readFileSync('amo/listing.json', 'utf8'));

async function current() {
  const res = await request(addonPath);
  if (!res.ok) fail('등록 정보를 읽지 못했습니다 (HTTP ' + res.status + ').');
  return res.json();
}

function differences(now) {
  const out = {};
  for (const field of Object.keys(want)) {
    for (const [lang, text] of Object.entries(want[field])) {
      const old = (now[field] || {})[lang] || '';
      if (old !== text) (out[field] ||= {})[lang] = text;
    }
  }
  return out;
}

const before = await current();
const change = differences(before);
if (!Object.keys(change).length) {
  console.log('✔ 바꿀 내용이 없습니다.');
  process.exit(0);
}
for (const field of Object.keys(change)) {
  for (const lang of Object.keys(change[field])) {
    console.log(field + '[' + lang + ']\n  - ' + ((before[field] || {})[lang] || '(없음)') +
                '\n  + ' + change[field][lang]);
  }
}

const res = await request(addonPath, 'PATCH', change);
if (!res.ok) fail('AMO 가 거절했습니다 (HTTP ' + res.status + '): ' + (await res.text()).slice(0, 500));

const after = await current();
if (Object.keys(differences(after)).length) fail('저장한 뒤 다시 읽어 보니 내용이 다릅니다.');
for (const field of Object.keys(want)) {
  if ((after[field] || {}).ko !== (before[field] || {}).ko) fail('한국어 ' + field + ' 이(가) 바뀌었습니다.');
}
console.log('✔ 등록 정보를 바꿨습니다. 한국어는 그대로입니다.');
