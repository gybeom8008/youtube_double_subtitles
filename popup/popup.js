/* 팝업 설정창.
   콘텐츠 스크립트와는 storage.local 로만 주고받는다.
   - 'settings' 를 쓰면 콘텐츠 스크립트의 storage.onChanged 가 즉시 반영한다.
   - 'state'  는 콘텐츠 스크립트가 남기는 현재 상태(진단용)다.

   여기서 정하는 언어는 '기본값'이다. 지금 보는 영상의 자막 2 는
   플레이어의 톱니바퀴 메뉴에서 바꾼다. */

const EXT = typeof browser !== 'undefined' ? browser : chrome;
const KEY = 'settings';
const STATE_KEY = 'state';
const ORIGINS = { origins: ['*://www.youtube.com/*'] };
// defaultPref: { type: 'lang', lang } — 새 영상에서 자막 2 로 쓸 언어
// fallbackAsr / fallbackTranslate: 일반 자막이 없을 때 자동 생성 → 자동 번역으로 넘어갈지
const DEFAULTS = {
  layout: 'stacked', small: true, asrMode: 'line', defaultPref: null,
  fallbackAsr: true, fallbackTranslate: true
};

/* 화면에 보이는 문구 (shared/i18n.js). 유튜브 화면 밖이므로 브라우저 언어를 따른다. */
const UI_LANG = (() => {
  let lang = '';
  try { lang = EXT.i18n.getUILanguage(); } catch (e) {}
  return YDS_I18N.pick(lang || navigator.language);
})();

// 날짜·글꼴에 쓰는 지역 코드 (한자는 언어마다 글꼴이 달라서 zh-CN 까지 적어 준다)
const LOCALE = { ko: 'ko-KR', ja: 'ja-JP', zh: 'zh-CN' }[UI_LANG];

function T(key, n) {
  const text = YDS_I18N[UI_LANG][key];
  return n == null ? text : text.replace('{n}', n);
}

// popup.html 의 문구를 바꾼다
function applyTexts() {
  document.documentElement.lang = LOCALE || UI_LANG;
  document.title = T('title');
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = T(el.dataset.i18n);
  document.getElementById('diagText').setAttribute('aria-label', T('diagTextLabel'));
}

// 콘텐츠 스크립트가 남긴 진단 문장. 한국어로 기록되므로 다른 언어 화면에서는 옮겨 보여 준다.
function diagText(s) {
  let out = String(s);
  if (UI_LANG !== 'ko') for (const d of YDS_I18N.diag) out = out.replace(d.re, d[UI_LANG]);
  return out;
}

let cfg = Object.assign({}, DEFAULTS);
let state = null;

const $ = id => document.getElementById(id);

/* 구버전 설정을 현재 형태로 옮긴다
   (side → layout, pref → defaultPref, 트랙으로 저장된 기본값 → 언어) */
function normalizeCfg(raw) {
  const c = Object.assign({}, DEFAULTS, raw || {});
  if (!raw) return c;
  if (raw.layout !== 'side' && raw.layout !== 'stacked') {
    c.layout = raw.side ? 'side' : 'stacked';
  }
  if (raw.defaultPref === undefined && raw.pref !== undefined) {
    c.defaultPref = raw.pref;
  }
  const dp = c.defaultPref;
  if (dp && dp.type !== 'lang') c.defaultPref = dp.lang ? { type: 'lang', lang: dp.lang } : null;
  c.fallbackAsr = c.fallbackAsr !== false;
  c.fallbackTranslate = c.fallbackTranslate !== false;
  delete c.side;
  delete c.pref;
  return c;
}

/* 언어 코드 비교: 정확히 같으면 2, 앞부분(en-US 의 en)만 같으면 1, 다르면 0 */
function langMatch(a, b) {
  if (!a || !b) return 0;
  const x = String(a).toLowerCase();
  const y = String(b).toLowerCase();
  if (x === y) return 2;
  return x.split('-')[0] === y.split('-')[0] ? 1 : 0;
}

function opt(parent, value, text) {
  const o = document.createElement('option');
  o.value = value;
  o.textContent = text;
  parent.appendChild(o);
  return o;
}

/* 기본값은 '트랙'이 아니라 '언어'다. 영상마다 그 언어의 일반 자막 → 자동 생성 자막 →
   자동 번역 순서로 고르므로, 목록도 언어로 보여 준다.
   이 영상에 자막이 있는 언어를 위에, 나머지(번역으로만 볼 수 있는 언어)를 아래에 둔다. */
function renderLangs() {
  const sel = $('lang');
  sel.textContent = '';
  opt(sel, 'off', T('off'));

  const tracks = (state && state.tracks) || [];
  const trans = (state && state.translations) || [];
  const nameOf = code => {
    const t = trans.find(x => langMatch(x.code, code) === 2)
           || trans.find(x => langMatch(x.code, code) === 1);
    return t ? t.name : '';
  };

  // 이 영상에 자막이 있는 언어 (번역 목록의 코드·이름을 쓰면 다른 영상에서도 잘 맞는다)
  const here = [];
  for (const t of tracks) {
    const tl = trans.find(x => langMatch(x.code, t.lang) === 2)
            || trans.find(x => langMatch(x.code, t.lang) === 1);
    const code = tl ? tl.code : t.lang;
    if (here.some(h => h.code === code)) continue;
    here.push({ code: code, name: tl ? tl.name : t.name.replace(/\s*\(.*\)\s*$/, '') });
  }

  if (here.length) {
    const g = document.createElement('optgroup');
    g.label = T('langsHere');
    for (const h of here) opt(g, h.code, h.name);
    sel.appendChild(g);
  }

  const rest = trans.filter(t => !here.some(h => h.code === t.code));
  if (rest.length) {
    const g = document.createElement('optgroup');
    g.label = T('langsOther');
    for (const t of rest) opt(g, t.code, t.name);
    sel.appendChild(g);
  }

  // 저장된 언어를 목록에서 찾는다 (en-US 로 저장돼 있으면 en 항목을 고른다)
  const want = cfg.defaultPref ? cfg.defaultPref.lang : '';
  if (!want) { sel.value = 'off'; return; }
  const options = Array.from(sel.querySelectorAll('option')).filter(o => o.value !== 'off');
  const found = options.find(o => langMatch(o.value, want) === 2)
             || options.find(o => langMatch(o.value, want) === 1);
  if (found) {
    sel.value = found.value;
  } else {
    opt(sel, want, (nameOf(want) || want) + T('notInList'));
    sel.value = want;
  }
}

function row(dl, label, value, cls) {
  const dt = document.createElement('dt');
  dt.textContent = label;
  const dd = document.createElement('dd');
  dd.textContent = value;
  if (cls) dd.className = cls;
  dl.append(dt, dd);
}

function renderDiag(hasPerm) {
  const dl = $('diag');
  dl.textContent = '';

  if (hasPerm !== null) {
    row(dl, T('dPerm'), hasPerm ? T('dPermYes') : T('dPermNo'), hasPerm ? 'ok' : 'bad');
  }

  if (!state) {
    row(dl, T('dState'), T('dNever'), 'bad');
    return;
  }

  const yn = (b, y, n) => [b ? y : n, b ? 'ok' : 'bad'];
  let a;

  a = yn(state.player, T('dPlayerYes'), T('dPlayerNo'));
  row(dl, T('dPlayer'), a[0] + (state.platform ? ' · ' + diagText(state.platform) : ''), a[1]);

  a = yn(state.injected, T('dItemYes'), T('dItemNo'));
  row(dl, T('dItem'), a[0], a[1]);

  if (state.injected) {
    a = yn(state.anchored, T('dPosYes'), T('dPosNo'));
    row(dl, T('dPos'), a[0], a[1]);
  }

  const n = state.tracks ? state.tracks.length : 0;
  row(dl, T('dTracks'), T('dCount', n), n ? 'ok' : 'bad');
  if (state.source) row(dl, T('dSource'), state.source);
  const pb = state.probe || {};
  if (pb.prState) {
    row(dl, T('dResponse'), diagText(pb.prState), /자막 목록 있음/.test(pb.prState) ? 'ok' : 'bad');
  }
  if (pb.exception) row(dl, T('dException'), pb.exception, 'bad');

  if (state.track1) row(dl, T('dTrack1'), diagText(state.track1));
  row(dl, T('dCues'), T('dLines', state.cues || 0), state.cues ? 'ok' : 'bad');
  if (state.format) row(dl, T('dFormat'), state.format);
  if (state.via) {
    row(dl, T('dVia'), state.via === 'page' ? T('dViaPage') : T('dViaExt'));
  }
  if (state.reqParams) row(dl, T('dOurParams'), state.reqParams);
  if (state.observed) {
    row(dl, T('dYtParams'), state.observed);
    // 유튜브만 쓰는 파라미터가 있으면 그게 실패 원인일 가능성이 높다
    const ours = new Set(String(state.reqParams || '').split(','));
    const extra = String(state.observed).split(',').filter(k => k && !ours.has(k));
    if (extra.length) row(dl, T('dYtOnly'), extra.join(','), 'bad');
  } else {
    row(dl, T('dYtReq'), T('dYtReqNone'));
  }

  a = yn(state.active, T('dActiveYes'), T('dActiveNo'));
  row(dl, T('dActive'), a[0], a[1]);

  if (state.videoId) row(dl, T('dVideo'), state.videoId);
  if (state.error) row(dl, T('dError'), diagText(state.error), 'bad');
  if (state.at) row(dl, T('dUpdated'), new Date(state.at).toLocaleTimeString(LOCALE));
}

function renderNote() {
  const note = $('note');
  if (!state || !state.player) {
    note.textContent = T('noteOpenVideo');
  } else if (!state.tracks || !state.tracks.length) {
    note.textContent = T('noteNoTracks');
  } else {
    note.textContent = '';
  }
}

function checkPermission() {
  try {
    if (!EXT.permissions || !EXT.permissions.contains) return Promise.resolve(null);
    return Promise.resolve(EXT.permissions.contains(ORIGINS)).catch(() => null);
  } catch (e) {
    return Promise.resolve(null);
  }
}

function renderAll() {
  $('small').checked = !!cfg.small;
  $('fbAsr').checked = !!cfg.fallbackAsr;
  $('fbTrans').checked = !!cfg.fallbackTranslate;
  $('layoutSide').checked = cfg.layout === 'side';
  $('layoutStacked').checked = cfg.layout !== 'side';
  $('asrWord').checked = cfg.asrMode === 'word';
  $('asrLine').checked = cfg.asrMode !== 'word';
  renderLangs();
  renderNote();
  return checkPermission().then(has => {
    $('permBox').hidden = has !== false;
    renderDiag(has);
  });
}

function save() {
  return Promise.resolve(EXT.storage.local.set({ [KEY]: cfg })).catch(() => {});
}

/* ---- 이벤트 ---- */

$('small').addEventListener('change', e => { cfg.small = e.target.checked; save(); });
$('lang').addEventListener('change', e => {
  const v = e.target.value;
  cfg.defaultPref = (v && v !== 'off') ? { type: 'lang', lang: v } : null;
  save();
});

$('fbAsr').addEventListener('change', e => { cfg.fallbackAsr = e.target.checked; save(); });
$('fbTrans').addEventListener('change', e => { cfg.fallbackTranslate = e.target.checked; save(); });

for (const id of ['layoutStacked', 'layoutSide']) {
  $(id).addEventListener('change', e => {
    if (!e.target.checked) return;
    cfg.layout = e.target.value;
    save();
  });
}

for (const id of ['asrLine', 'asrWord']) {
  $(id).addEventListener('change', e => {
    if (!e.target.checked) return;
    cfg.asrMode = e.target.value;
    save();
  });
}

$('grant').addEventListener('click', () => {
  try {
    Promise.resolve(EXT.permissions.request(ORIGINS))
      .then(() => renderAll())
      .catch(() => {});
  } catch (e) {}
});

/* 원격 진단용 보고서. 폰에서는 페이지를 HTML 로 저장할 수 없고, 저장본으로는
   '실행 중에' 무엇이 있는지(플레이어 API 등)를 알 수 없어서 이것을 대신 보낸다.
   서명·토큰 같은 값은 담지 않는다 (요청 파라미터는 이름만 기록돼 있다). */
function buildReport() {
  const out = [];
  let ver = '?';
  try { ver = EXT.runtime.getManifest().version; } catch (e) {}
  out.push('[YouTube 이중 자막 진단]');
  out.push('확장 버전: ' + ver);
  out.push('만든 시각: ' + new Date().toLocaleString('ko-KR'));
  out.push('브라우저: ' + navigator.userAgent);
  out.push('설정: ' + JSON.stringify(cfg));

  if (!state) {
    out.push('');
    out.push('상태 기록 없음 — 이 브라우저의 유튜브 페이지에서 확장이 한 번도 실행되지 않았습니다.');
    out.push('(확장이 꺼져 있거나, 설치된 버전이 이 주소를 지원하지 않을 수 있습니다)');
    return out.join('\n');
  }

  out.push('상태 기록 시각: ' + (state.at ? new Date(state.at).toLocaleString('ko-KR') : '?'));
  out.push('');
  out.push('--- probe ---');
  const pb = state.probe || {};
  for (const k of Object.keys(pb)) out.push(k + ': ' + JSON.stringify(pb[k]));
  out.push('');
  out.push('--- state ---');
  const skip = { tracks: 1, translations: 1, probe: 1, at: 1 };
  for (const k of Object.keys(state)) {
    if (!skip[k]) out.push(k + ': ' + JSON.stringify(state[k]));
  }
  out.push('tracks: ' + ((state.tracks || [])
    .map(t => t.lang + (t.kind ? '/' + t.kind : '')).join(', ') || '(없음)'));
  out.push('translations: ' + ((state.translations || []).length) + '개');
  return out.join('\n');
}

function showCopyMsg(text) {
  $('copyMsg').textContent = text;
}

$('copyDiag').addEventListener('click', () => {
  const text = buildReport();
  const ta = $('diagText');
  ta.value = text;
  ta.hidden = false;
  ta.focus();
  ta.select();

  // 선택해 둔 상자를 복사하는 옛 방식 — 클립보드 API 가 막혔을 때의 대안
  const fallback = () => {
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    showCopyMsg(ok ? T('copied') : T('copyManually'));
  };

  try {
    navigator.clipboard.writeText(text)
      .then(() => showCopyMsg(T('copied')), fallback);
  } catch (e) {
    fallback();
  }
});

$('toggleDiag').addEventListener('click', () => {
  const dl = $('diag');
  const open = dl.hidden;
  dl.hidden = !open;
  $('toggleDiag').setAttribute('aria-expanded', String(open));
  $('toggleDiag').textContent = open ? T('hideDiag') : T('showDiag');
});

EXT.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes[KEY]) cfg = normalizeCfg(changes[KEY].newValue);
  if (changes[STATE_KEY]) state = changes[STATE_KEY].newValue || null;
  if (changes[KEY] || changes[STATE_KEY]) renderAll();
});

applyTexts();

Promise.resolve(EXT.storage.local.get([KEY, STATE_KEY]))
  .then(res => {
    cfg = normalizeCfg(res && res[KEY]);
    state = (res && res[STATE_KEY]) || null;
  })
  .catch(() => {})
  .then(renderAll);
