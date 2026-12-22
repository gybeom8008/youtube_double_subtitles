/* AMO 에 올리기 전 확인 (.github/workflows/amo.yml 에서 실행)
   1. API 키가 유효한지
   2. 그 계정이 이 확장의 개발자인지
   3. manifest 의 버전 번호를 이미 쓴 적이 있는지 (AMO 는 한 번 쓴 번호를 다시 안 받는다) */
import { request, fail, manifest, guid, addonPath } from './amo-api.mjs';

const uploading = process.argv.includes('--upload');   // 올리기 직전이면 번호 중복은 실패로 친다

const profile = await request('accounts/profile/');
if (profile.status === 401 || profile.status === 403) {
  fail('AMO 가 키를 거부했습니다 (HTTP ' + profile.status + '). ' +
       '발급자와 비밀값이 서로 바뀌었거나, 일부만 복사됐거나, 폐기된 키일 수 있습니다.');
}
if (!profile.ok) fail('AMO 응답 오류 (HTTP ' + profile.status + '). 잠시 뒤 다시 실행해 보세요.');
console.log('✔ API 키가 유효합니다.');

// 직접 배포한 버전까지 보는 목록은 이 확장의 개발자만 읽을 수 있다
const res = await request(addonPath + 'versions/?filter=all_with_unlisted&page_size=50');
if (!res.ok) fail('이 계정으로는 ' + guid + ' 확장을 다룰 수 없습니다 (HTTP ' + res.status + ').');
console.log('✔ 이 계정으로 ' + guid + ' 확장을 다룰 수 있습니다.');

const versions = (await res.json()).results || [];
console.log('  최근 버전: ' + (versions.slice(0, 5).map(v =>
  v.version + '(' + (v.channel === 'listed' ? '공개' : '직접 배포') + ')').join(', ') || '없음'));

const used = versions.find(v => v.version === manifest.version);
if (!used) {
  console.log('✔ ' + manifest.version + ' 은 아직 쓰지 않은 번호라 올릴 수 있습니다.');
} else {
  const msg = manifest.version + ' 은 이미 AMO 에 올린 번호입니다. manifest.json 의 version 을 올려야 합니다.';
  if (uploading) fail(msg);
  console.log('::warning::' + msg);
}
