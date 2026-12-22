/* ---------------------------------------------------------------
   YouTube 이중 자막
   - 톱니바퀴 > '자막' 바로 아래에 '자막 2' 항목을 추가한다.
   - 자막 1: 유튜브가 그리는 자막을 그대로 읽어와 오버레이에 옮겨 그린다.
   - 자막 2: timedtext(json3)를 직접 받아 currentTime 에 맞춰 그린다.
     유튜브가 자동 번역을 거절하면 원문을 받아 직접 번역한다.
   --------------------------------------------------------------- */
(() => {
  'use strict';

  const EXT = typeof browser !== 'undefined' ? browser : chrome;
  const TAG = '[YT 이중 자막]';
  const KEY = 'settings';
  const STATE_KEY = 'state';
  // 관찰로 알아낸 요청 파라미터와 학습한 글자 크기 비율을 기억해 둔다.
  // 저장해 두지 않으면 매번 '유튜브가 자막을 한 번 받을 때'까지 기다려야 해서
  // 첫 자막이 지나간 뒤에야 이중 자막·글자 크기가 적용된다.
  const CACHE_KEY = 'cache';
  // layout: 'stacked'(위아래) | 'side'(좌우)
  // defaultPref: 새 영상에서 자막 2 에 적용할 기본 언어 (팝업에서 설정)
  // asrMode: 자동 생성 자막을 'line'(한 줄씩) | 'word'(한 단어씩 실시간) 중 어떻게 보일지.
  //          자막 1·2 에 똑같이 적용한다.
  // defaultPref: { type: 'lang', lang } — 새 영상에서 자막 2 로 쓸 언어
  // fallbackAsr / fallbackTranslate: 그 언어의 일반 자막이 없을 때 자동 생성 자막,
  //   그것도 없을 때 자동 번역으로 넘어갈지. 끄면 그 단계는 건너뛴다.
  const DEFAULTS = {
    layout: 'stacked', small: true, asrMode: 'line', defaultPref: null,
    fallbackAsr: true, fallbackTranslate: true
  };
  const SVG_NS = 'http://www.w3.org/2000/svg';

  /* 메뉴에 보이는 문구 (shared/i18n.js). 유튜브 메뉴 안에 들어가므로 브라우저 언어가 아니라
     유튜브 표시 언어를 따른다. 데스크톱·모바일 모두 <html lang> 에 적혀 있다. */
  function T(key, n) {
    const lang = document.documentElement.lang || navigator.language;
    const text = YDS_I18N[YDS_I18N.pick(lang)][key];
    return n == null ? text : text.replace('{n}', n);
  }

  // '표시 옵션' 항목에 보일 현재 값
  function optionsSummary() {
    return T(cfg.layout === 'side' ? 'side' : 'stacked') + (cfg.small ? T('sfxSmall') : '');
  }

  let cfg = Object.assign({}, DEFAULTS);

  const S = {
    // 현재 영상에 적용 중인 자막 2 선택. 톱니바퀴 메뉴가 바꾸며 저장하지 않는다.
    // 영상이 바뀌면 cfg.defaultPref 로 되돌아간다.
    pref: null,
    tracks: [],
    translations: [],
    videoId: null,
    cues: null,
    token: 0,
    overlay: null, line1: null, line2: null, txt1: null, txt2: null,
    last1: null, last2: null,
    capEl: null, capObs: null,
    raf: 0,
    stack: [],
    panels: {},
    item: null,
    savedSize: null,
    cues1: null,      // '한 줄씩' 모드에서 쓰는 자막 1 데이터
    track1Key: '',
    track1Id: '',     // 자막 1 트랙 식별 (baseUrl|tlang)
    track2Id: '',     // 자막 2 로 고른 트랙 식별
    cuesId: '',       // S.cues 가 실제로 담고 있는 트랙 — 자막 1 과 같으면 그대로 빌려 쓴다
    track1Tries: 0,
    track1NextAt: 0,  // 자막 1 다음 재시도 시각 (간격을 점점 늘린다)
    track1Busy: false,
    token1: 0,
    fontRatio: 0,     // 유튜브 자막 크기 / 플레이어 높이
    fontPx: '',
    ccBtn: null,      // 컨트롤바의 자막 토글 버튼
    mItem: null,      // 모바일 설정 창에 끼운 '자막 2' 행
    capName: '',      // 유튜브 메뉴의 '자막' 항목 이름 (현지화된 그대로: '자막', 'Subtitles/CC' …)
    nameEls: new Set(),   // '자막 2' 이름을 보여 주는 요소들 (이름이 바뀌면 함께 바꾼다)
    mTpl: null,       // 유튜브 '자막' 행을 본뜬 틀 (평범한 div 로 바꾼 것)
    mPanel: null,     // 모바일 설정 창 안에 열어 둔 우리 패널
    mWatch: false,
    watcherOn: false,
    observedUrl: null,        // 유튜브 자신이 보낸 timedtext 요청 URL
    // 지난번에 성공한 추가 파라미터 (저장해 둔 것). 데스크톱(www)과 모바일(m) 유튜브는
    // 클라이언트 정보(c=WEB / c=MWEB 등)가 달라서 따로 둔다 — 한 기기에서 둘을 오가면
    // 한쪽 값이 다른 쪽 요청에 섞여 실패했다.
    borrowedBy: { desktop: '', mobile: '' },
    obsByVideo: new Map(),    // 영상별로 마지막에 본 유튜브 자막 요청 (영상 전환 직후 놓치지 않게)
    mergedPairs: '',          // 이번 요청에 실제로 덧붙인 파라미터
    ourUrls: new Set(),       // 우리가 보낸 요청 (엿보기에서 걸러내기 위해)
    observeRetries: 3,
    obsGiveUp: false,     // 유튜브 요청 관찰을 기다리다 포기하고 그냥 보낼지
    obsTimer: 0,
    loading2: false,      // 자막 2 를 불러오는 중 (항목에 '불러오는 중' 표시)
    cueCache: new Map(),  // 영상별로 받아 둔 자막 (같은 트랙은 한 번만 요청)
    blockedUntil: 0,      // 유튜브 요청 제한(429)이 풀리는 시각
    blockLevel: 0,
    trBlockedUntil: 0,    // 유튜브 자동 번역을 다시 시도해 볼 시각 (그 전에는 직접 번역한다)
    retryTimer: 0,
    diag: {
      injected: false, anchored: false, source: '', format: '',
      via: '', reqParams: '', observed: '', track1: '', platform: '', error: '',
      prState: '', exception: '', t1From: '', t2: '', rebased: false, tr: ''
    },
    lastSig: ''
  };

  /* 원격으로 문제를 짚기 위한 '실행 중' 정보.
     저장된 HTML 로는 알 수 없는 것들 — 플레이어 API 가 실제로 있는지,
     자막 응답이 어떤 상태인지, 스크립트가 예외로 멈추고 있는지 — 를 모은다.
     재생 상태처럼 수시로 바뀌는 값은 넣지 않는다 (바뀔 때마다 저장되므로). */
  function probe() {
    const raw = rawPlayer();
    const typeOf = name => {
      try { return raw ? typeof raw[name] : '-'; } catch (e) { return 'error'; }
    };
    const count = sel => {
      try { return document.querySelectorAll(sel).length; } catch (e) { return -1; }
    };
    let initPR = '?';
    try {
      const v = initialPlayerResponse(false);
      initPR = v === null ? 'null' : (v === undefined ? 'undefined' : 'object');
    } catch (e) { initPR = 'error'; }
    let ver = '';
    try { ver = EXT.runtime.getManifest().version; } catch (e) {}
    const el = playerEl();

    return {
      ver: ver,
      host: location.hostname,
      page: location.pathname,
      // 태블릿에서 데스크톱 UA 로 위장해 볼 때처럼, 페이지가 보는 브라우저와 터치 여부
      ua: navigator.userAgent,
      touch: navigator.maxTouchPoints || 0,
      xray: !!(el && el.wrappedJSObject),
      // 크롬: 페이지 쪽 중계 스크립트(page-bridge.js)가 응답하는지
      bridge: XRAY ? '-' : bridgeAlive(),
      // getPlayerResponse / getOption / getVideoData 의 typeof
      api: typeOf('getPlayerResponse') + '/' + typeOf('getOption') + '/' + typeOf('getVideoData'),
      initPR: initPR,
      prState: S.diag.prState,
      dom: [
        'video=' + count('video'),
        'capBox=' + count('.ytp-caption-window-container'),
        'ccDesk=' + count('.ytp-subtitles-button'),
        'ccMob=' + count('.ytmClosedCaptioningButtonButton'),
        'menu=' + count('.ytp-settings-menu'),
        'mMenu=' + count('player-settings-menu'),
        'mItem=' + count('.yds-mitem')
      ].join(' '),
      exception: S.diag.exception
    };
  }

  /* 팝업(설정창)이 읽을 수 있도록 현재 상태를 storage 에 남긴다.
     내용이 바뀔 때만 기록한다. */
  function publishState() {
    const st = {
      at: Date.now(),
      player: !!playerEl(),
      menu: !!settingsMenu(),
      injected: S.diag.injected,
      anchored: S.diag.anchored,
      videoId: S.videoId,
      source: S.diag.source,
      format: S.diag.format,
      via: S.diag.via,
      reqParams: S.diag.reqParams,
      observed: S.diag.observed,
      track1: S.diag.track1,
      t2: S.diag.t2,
      rebased: S.diag.rebased,
      tr: S.diag.tr,
      blockedUntil: blockedFor()
        ? new Date(S.blockedUntil).toLocaleTimeString('ko-KR') : '',
      platform: S.diag.platform,
      error: S.diag.error,
      active: !!(playerEl() && playerEl().classList.contains('yds-active')),
      cues: S.cues ? S.cues.length : 0,
      tracks: S.tracks.map(t => ({
        lang: t.lang, kind: t.kind, name: t.name, translatable: t.translatable
      })),
      translations: S.translations,
      probe: probe()
    };
    const sig = [st.player, st.menu, st.injected, st.anchored, st.videoId, st.source,
                 st.format, st.via, st.reqParams, st.observed, st.track1, st.t2, st.rebased, st.tr, st.blockedUntil, st.platform,
                 st.error, st.active, st.cues,
                 st.tracks.length, st.translations.length,
                 JSON.stringify(st.probe)].join('|');
    if (sig === S.lastSig) return;
    S.lastSig = sig;
    try { EXT.storage.local.set({ [STATE_KEY]: st }); } catch (e) {}
  }

  /* ---------------- 공용 유틸 ---------------- */

  const playerEl = () => document.getElementById('movie_player');

  /* ---- 페이지 쪽 중계 (크롬용) ----
     Firefox 는 wrappedJSObject 로 페이지 쪽 객체를 직접 들여다본다.
     크롬은 그런 통로가 없어서, 페이지 쪽에서 도는 content/page-bridge.js 에
     CustomEvent 로 물어본다. dispatchEvent 는 동기라 응답이 곧바로 돌아온다. */
  const XRAY = typeof window.wrappedJSObject !== 'undefined';

  function bridge(req) {
    let out;
    const on = e => { out = e.detail; };
    document.addEventListener('yds:ret', on);
    try {
      document.dispatchEvent(new CustomEvent('yds:call', { detail: JSON.stringify(req) }));
    } finally {
      document.removeEventListener('yds:ret', on);
    }
    if (typeof out !== 'string') return null;     // 중계 스크립트가 없다
    try { return JSON.parse(out); } catch (e) { return null; }
  }

  function bridgeAlive() {
    if (XRAY) return false;
    const r = bridge({ op: 'ping' });
    return !!(r && r.ok);
  }

  function bridgeCall(method, args) {
    const r = bridge({ op: 'call', method: method, args: args || [] });
    if (!r) throw new Error('페이지 중계 응답 없음');
    if (r.error) throw new Error('페이지 중계: ' + r.error);
    return r.undef ? undefined : r.value;
  }

  /* 플레이어 메서드를 중계로 부르는 대리 객체.
     플레이어에 실제로 있는 메서드만 함수로 달아 둬서, typeof 검사가 그대로 통한다. */
  function bridgePlayer() {
    const info = bridge({ op: 'api' });
    if (!info || !info.player) return null;
    const proxy = {};
    for (const name of Object.keys(info.types || {})) {
      proxy[name] = info.types[name] === 'function'
        ? (...args) => bridgeCall(name, args)
        : undefined;
    }
    return proxy;
  }

  function rawPlayer() {
    const el = playerEl();
    if (!el) return null;
    if (el.wrappedJSObject) return el.wrappedJSObject;
    if (!XRAY) {
      const proxy = bridgePlayer();
      if (proxy) return proxy;
    }
    return el;
  }

  /* 페이지 변수 ytInitialPlayerResponse.
     full=false 면 내용은 빼고 null/undefined/object 여부만 알아낸다 (진단용). */
  function initialPlayerResponse(full) {
    if (XRAY) return window.wrappedJSObject.ytInitialPlayerResponse;
    const r = bridge({ op: 'initPR', full: !!full });
    if (!r) return window.ytInitialPlayerResponse;   // 중계가 없으면 예전처럼 (보통 undefined)
    if (r.state === 'null') return null;
    if (r.state === 'undefined') return undefined;
    return full ? r.value : {};
  }

  function mk(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function textOf(o) {
    if (!o) return '';
    if (typeof o === 'string') return o;
    if (o.simpleText) return o.simpleText;
    if (o.runs) return o.runs.map(r => r.text).join('');
    return '';
  }

  function svgEl(viewBox, cls, paths) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', viewBox);
    if (cls) svg.setAttribute('class', cls);
    for (const d of paths) {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', d.d);
      if (d.opacity) p.setAttribute('opacity', d.opacity);
      svg.appendChild(p);
    }
    return svg;
  }

  // 자막 두 줄을 형상화한 아이콘
  function icon2() {
    const svg = svgEl('0 0 36 36', 'yds-icon', []);
    svg.setAttribute('width', '100%');
    svg.setAttribute('height', '100%');
    svg.setAttribute('fill', '#fff');
    [[6, 14, 24], [10, 21, 16]].forEach((bar, i) => {
      const r = document.createElementNS(SVG_NS, 'rect');
      r.setAttribute('x', bar[0]);
      r.setAttribute('y', bar[1]);
      r.setAttribute('width', bar[2]);
      r.setAttribute('height', '3.4');
      r.setAttribute('rx', '1.7');
      if (i) r.setAttribute('opacity', '0.6');
      svg.appendChild(r);
    });
    return svg;
  }

  function iconArrow() {
    return svgEl('0 0 24 24', 'yds-arrow',
      [{ d: 'M9.4 18 8 16.6 12.6 12 8 7.4 9.4 6l6 6z' }]);
  }

  /* ---------------- 설정 저장/불러오기 ---------------- */

  // 구버전 설정(side: bool / pref)을 현재 형태로 옮긴다
  function normalizeCfg(raw) {
    const c = Object.assign({}, DEFAULTS, raw || {});
    if (!raw) return c;
    if (raw.layout !== 'side' && raw.layout !== 'stacked') {
      c.layout = raw.side ? 'side' : 'stacked';
    }
    if (raw.defaultPref === undefined && raw.pref !== undefined) {
      c.defaultPref = raw.pref;
    }
    // 예전에는 기본값을 '특정 트랙'(track/translate)으로 저장했다. 이제는 언어로 저장하고
    // 트랙은 영상마다 고른다.
    const dp = c.defaultPref;
    if (dp && dp.type !== 'lang') c.defaultPref = dp.lang ? { type: 'lang', lang: dp.lang } : null;
    c.fallbackAsr = c.fallbackAsr !== false;
    c.fallbackTranslate = c.fallbackTranslate !== false;
    delete c.side;
    delete c.pref;
    return c;
  }

  function loadCfg() {
    try {
      return Promise.resolve(EXT.storage.local.get(KEY))
        .then(res => {
          cfg = normalizeCfg(res && res[KEY]);
          S.pref = cfg.defaultPref;
        })
        .catch(() => {});
    } catch (e) {
      return Promise.resolve();
    }
  }

  function saveCfg() {
    try { EXT.storage.local.set({ [KEY]: cfg }); } catch (e) {}
  }

  function loadCache() {
    try {
      return Promise.resolve(EXT.storage.local.get(CACHE_KEY))
        .then(res => {
          const c = (res && res[CACHE_KEY]) || {};
          const bb = c.borrowedBy || {};
          S.borrowedBy = {
            desktop: typeof bb.desktop === 'string' ? bb.desktop : '',
            mobile: typeof bb.mobile === 'string' ? bb.mobile : ''
          };
          // 예전(한 벌만 저장하던 때) 값은 그 안의 클라이언트 이름으로 어느 쪽 것인지 가린다
          if (typeof c.borrowed === 'string' && c.borrowed) {
            const k = /(^|&)c=MWEB(&|$)/.test(c.borrowed) ? 'mobile' : 'desktop';
            if (!S.borrowedBy[k]) S.borrowedBy[k] = c.borrowed;
          }
          S.fontRatio = typeof c.fontRatio === 'number' ? c.fontRatio : 0;
        })
        .catch(() => {});
    } catch (e) {
      return Promise.resolve();
    }
  }

  function saveCache() {
    try {
      EXT.storage.local.set({
        [CACHE_KEY]: {
          borrowedBy: S.borrowedBy,
          fontRatio: S.fontRatio || 0
        }
      });
    } catch (e) {}
  }

  try {
    EXT.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[KEY]) return;
      const pick = c => JSON.stringify([c.defaultPref, c.fallbackAsr, c.fallbackTranslate]);
      const before = pick(cfg);
      cfg = normalizeCfg(changes[KEY].newValue);
      // 팝업에서 기본 언어나 대체 설정을 바꾸면 보고 있는 영상에도 바로 적용한다
      if (pick(cfg) !== before) {
        S.pref = cfg.defaultPref;
        loadTrack2();
      }
      applyStyleCfg();
      updateFont();
      rebuildPanels();
      updateItemLabel();
      mUpdateItemLabel();
      if (S.mPanel) mRender();
    });
  } catch (e) {}

  /* ---------------- 자막 트랙 목록 읽기 ---------------- */

  function readTracks() {
    let pr = null;
    let src = '';
    const p = rawPlayer();
    // 자막 목록을 어디서 막혔는지 구분해 둔다 (모바일은 ytInitialPlayerResponse 가
    // null 이라 getPlayerResponse() 만이 유일한 경로다)
    S.diag.prState = !p ? '플레이어 없음'
      : (typeof p.getPlayerResponse === 'function' ? '' : 'getPlayerResponse 없음');
    try {
      if (p && typeof p.getPlayerResponse === 'function') {
        pr = p.getPlayerResponse();
        if (pr) src = 'getPlayerResponse';
        else S.diag.prState = 'getPlayerResponse 가 null';
      }
    } catch (e) {
      S.diag.prState = 'getPlayerResponse 호출 오류';
      S.diag.error = 'getPlayerResponse: ' + (e && e.message);
    }
    if (!pr) {
      try {
        pr = initialPlayerResponse(true);
        if (pr) src = 'ytInitialPlayerResponse';
      } catch (e) { S.diag.error = 'ytInitialPlayerResponse: ' + (e && e.message); }
    }

    let data = null;
    try {
      const r = pr && pr.captions && pr.captions.playerCaptionsTracklistRenderer;
      if (r) {
        data = JSON.parse(JSON.stringify(r));
        S.diag.prState = '자막 목록 있음 (' + src + ')';
      } else if (pr) {
        S.diag.error = '이 영상에 자막 트랙이 없습니다';
        S.diag.prState = '응답은 있으나 자막 목록 없음 (' + src + ')';
      }
    } catch (e) { S.diag.error = '자막 목록 파싱 실패: ' + (e && e.message); }

    if (!data) { S.tracks = []; S.translations = []; S.diag.source = src; return false; }
    S.diag.source = src;
    S.diag.error = '';

    S.tracks = (data.captionTracks || [])
      .filter(t => t && t.baseUrl)
      .map(t => ({
        baseUrl: t.baseUrl,
        lang: t.languageCode || '',
        kind: t.kind || '',
        translatable: !!t.isTranslatable,
        name: textOf(t.name) || t.languageCode || T('subtitles')
      }));

    S.translations = (data.translationLanguages || [])
      .filter(t => t && t.languageCode)
      .map(t => ({ code: t.languageCode, name: textOf(t.languageName) || t.languageCode }));

    return S.tracks.length > 0;
  }

  function hasTranslation() {
    return S.translations.length > 0 && S.tracks.some(t => t.translatable);
  }

  /* ---------------- 자막 2 내려받기 ---------------- */

  /* baseUrl 에는 signature 와, 서명 대상 목록인 sparams(="ip,ipbits,...") 가 들어 있다.
     URL/URLSearchParams 로 다루면 쿼리 전체가 재직렬화되면서 쉼표가 %2C 로 바뀌는 등
     원본과 달라져 서명 검증에 걸린다. 그래서 원본 문자열은 그대로 두고
     필요한 파라미터만 문자열로 덧붙인다. (fmt, tlang 은 sparams 에 없어 추가해도 안전하다) */
  function withParam(url, key, value) {
    let out = url.replace(new RegExp('([?&])' + key + '=[^&]*'), '$1');
    out = out.replace(/&&+/g, '&').replace(/\?&/, '?').replace(/[?&]$/, '');
    if (value == null || value === '') return out;
    return out + (out.indexOf('?') === -1 ? '?' : '&') +
           key + '=' + encodeURIComponent(value);
  }

  // 값은 빼고 파라미터 이름만 (진단용 — 서명·토큰이 로그에 남지 않도록)
  function paramNames(url) {
    const q = url.split('?')[1] || '';
    return q.split('&').map(p => p.split('=')[0]).filter(Boolean).join(',');
  }

  /* 유튜브 자신이 보낸 timedtext 요청을 Resource Timing 으로 엿본다.
     읽기 전용이라 페이지 동작에 손대지 않는다.

     playerResponse 의 baseUrl 에 없는 파라미터(pot 등)를 유튜브가 요청 시점에
     덧붙이는 정황이 있다. 그 경우 우리 요청만 빈 본문을 받게 되므로,
     유튜브가 쓴 파라미터 중 우리에게 없는 것을 그대로 빌려 쓴다. */
  const SKIP_MERGE = ['lang', 'kind', 'tlang', 'name', 'fmt'];

  function platformKey() {
    return location.hostname === 'm.youtube.com' ? 'mobile' : 'desktop';
  }

  function getBorrowed() {
    return S.borrowedBy[platformKey()] || '';
  }

  function setBorrowed(v) {
    S.borrowedBy[platformKey()] = v;
    saveCache();
  }

  // 이번에 관찰한 것이 있으면 그것을, 없으면 지난번에 기억해 둔 것을 쓴다
  function extraPairs() {
    if (S.observedUrl) {
      const q = S.observedUrl.split('?')[1];
      if (q) return q.split('&');
    }
    // 지난 영상에서 통했던 파라미터. 단 pot(출처 증명 토큰)은 영상마다 달라서
    // 가져다 쓰면 유튜브가 거절(429)하므로 빼고 쓴다.
    const b = getBorrowed();
    return (b ? b.split('&') : [])
      .filter(p => !/^(pot|potc)=/.test(p));
  }

  /* 유튜브가 방금 성공한 자막 요청 주소를 바탕으로, 트랙 정보만 우리가 원하는 것으로 바꾼다.

     한 영상의 자막 트랙들은 서명(signature)이 모두 같고, 서명 대상(sparams)은
     ip·ipbits·expire·v·ei·caps·opi·exp·xoaf 뿐이라 언어·트랙 정보가 들어 있지 않다.
     (저장본 8개에서 확인) 그래서 lang·kind·variant·name 만 바꿔도 서명이 유효하다.

     플레이어 응답에서 읽어 둔 주소는 유튜브가 나중에 새로 발급받아 쓰면 낡아서
     빈 응답을 받는다 (태블릿 + 데스크톱 UA 에서 확인: 유튜브 요청엔 exp 가 없는데
     우리 주소엔 있었다). 유튜브 자신의 최신 주소를 쓰면 그럴 일이 없고,
     모바일의 출처 증명 토큰(pot)도 그대로 따라온다. */
  const TRACK_KEYS = ['lang', 'kind', 'name', 'variant', 'tlang', 'fmt'];

  function rebaseOnObserved(baseUrl) {
    const obs = S.observedUrl;
    if (!obs || urlParam(obs, 'v') !== urlParam(baseUrl, 'v')) return null;
    let out = obs;
    for (const k of TRACK_KEYS) out = withParam(out, k, null);
    for (const k of ['lang', 'kind', 'name', 'variant']) {
      const v = urlParam(baseUrl, k);
      if (v !== '') out = withParam(out, k, v);
    }
    return out;
  }

  /* 유튜브의 이번 영상 자막 요청을 본 뒤에 보낸다 (그래야 최신 주소를 바탕으로 만들 수 있다).
     자막 1 이 켜져 있으면 유튜브가 곧바로 받으므로 거의 기다리지 않고, 끝내 안 오면
     (유튜브 자막이 꺼져 있는 등) loadTrack2 가 5초 뒤 예전 방식으로 보낸다. */
  function readyToFetch() {
    return !!S.observedUrl || S.obsGiveUp;
  }

  function mergeObservedParams(url) {
    const pairs = extraPairs();
    if (!pairs.length) return url;
    const have = new Set((url.split('?')[1] || '').split('&')
      .map(p => p.split('=')[0]).filter(Boolean));
    const added = [];
    let out = url;
    for (const pair of pairs) {
      const k = pair.split('=')[0];
      if (!k || have.has(k) || SKIP_MERGE.indexOf(k) !== -1) continue;
      out += (out.indexOf('?') === -1 ? '?' : '&') + pair;  // 원본 인코딩 그대로
      have.add(k);
      added.push(pair);
    }
    S.mergedPairs = added.join('&');
    return out;
  }

  function installRequestWatcher() {
    if (S.watcherOn) return;
    S.watcherOn = true;

    const take = entries => {
      for (const e of entries) {
        const raw = (e && e.name) || '';
        if (raw.indexOf('/api/timedtext') === -1) continue;
        const url = absUrl(raw);
        /* 우리가 보낸 요청은 무시한다. 예전엔 주소 문자열을 그대로 비교해서,
           모양만 조금 달라도(상대/절대 경로) 우리 요청을 유튜브 요청으로 착각했다.
           그러면 '새 파라미터가 왔다'며 재시도 횟수를 0 으로 되돌리고 다시 요청하고,
           그 요청을 또 착각하는 식으로 끝없이 돌아 HTTP 429 가 났다. */
        if (S.ourUrls.has(url)) continue;
        if (url === S.observedUrl) continue;
        // 다른 영상의 요청(미리 받기 등)은 토큰이 달라 쓸 수 없다
        const v = urlParam(url, 'v');
        if (v) {
          S.obsByVideo.set(v, url);
          if (S.obsByVideo.size > 5) S.obsByVideo.delete(S.obsByVideo.keys().next().value);
        }
        /* 지금 영상의 요청이 아니면 기억만 해 두고 넘어간다.
           유튜브는 영상이 바뀌자마자 자막을 받아 가는데, 그게 확장이 영상 전환을
           알아채기(0.5초 간격 점검) 전일 수 있다. 예전엔 이걸 버리고 지나간 요청을
           계속 기다리다가 토큰 없이 요청해 실패했다. 전환을 알아챌 때 여기서 꺼내 쓴다. */
        if (S.videoId && v && v !== S.videoId) continue;
        S.observedUrl = url;
        S.diag.observed = paramNames(url);

        // 이번 영상의 새 토큰이 왔으니 대기를 풀고 곧바로 다시 시도한다.
        // (재시도 횟수는 되돌리지 않는다 — 예전엔 되돌려서 요청이 끝없이 돌았다)
        S.blockedUntil = 0;
        S.track1NextAt = 0;
        if (S.pref && !S.cues && S.observeRetries > 0) {
          S.observeRetries--;
          loadTrack2();
        }
      }
    };

    try {
      new PerformanceObserver(list => take(list.getEntries()))
        .observe({ type: 'resource', buffered: true });
    } catch (e) {
      try { take(performance.getEntriesByType('resource')); } catch (x) {}
    }
  }

  function errText(e) {
    try { return String((e && e.message) || e); } catch (x) { return '알 수 없는 오류'; }
  }

  /* ---- 요청 수 관리 ----
     유튜브는 자막 요청이 몰리면 HTTP 429(요청 과다)로 한동안 막는다.
     막힌 뒤에도 계속 보내면 제한이 길어지고, 실패가 재시도를 부르는 악순환이 된다.
     그래서 429 를 받으면 모든 자막 요청을 멈추고 기다린다(30초부터 두 배씩, 최대 10분).
     대기는 저장해 두어 새로고침해도 이어진다. */

  function absUrl(u) {
    try { return new URL(u, location.href).href; } catch (e) { return u; }
  }

  function httpError(status, where) {
    const e = new Error('HTTP ' + status + ' (' + where + ')');
    e.status = status;
    return e;
  }

  function emptyError(status, where) {
    const e = new Error('빈 응답 (' + where + ', HTTP ' + status + ')');
    e.empty = true;
    return e;
  }

  function blockedFor() {
    return Math.max(0, (S.blockedUntil || 0) - Date.now());
  }

  function noteRateLimit() {
    // 15초 → 30초 → 60초(최대). 저장하지 않는다 — 예전엔 저장해서 새로고침할 때마다
    // 대기가 쌓였고, 그 사이 올바른 요청까지 막았다.
    S.blockLevel = Math.min((S.blockLevel || 0) + 1, 3);
    const wait = 15000 * Math.pow(2, S.blockLevel - 1);
    S.blockedUntil = Date.now() + wait;
    console.warn(TAG, '유튜브가 요청을 제한했습니다(429). ' + Math.round(wait / 1000) + '초 동안 쉽니다.');
  }

  function noteSuccess() {
    if (!S.blockLevel && !S.blockedUntil) return;
    S.blockLevel = 0;
    S.blockedUntil = 0;
  }

  /* 유튜브 timedtext 는 요청 주체를 가린다. 확장 프로그램 컨텍스트에서 부른 fetch 에는
     200 과 함께 빈 본문을 돌려주는 경우가 있어서, 페이지(유튜브) 자신의 fetch 를
     빌려 쓴다. 그러면 페이지와 똑같은 출처·리퍼러·쿠키로 요청이 나간다. */
  let fetchSeq = 0;

  // 크롬: 페이지 쪽 중계 스크립트에 fetch 를 맡기고 결과 이벤트를 기다린다
  function fetchViaBridge(url) {
    return new Promise((resolve, reject) => {
      const id = 'f' + (++fetchSeq) + '-' + Date.now();
      let timer = 0;
      const done = () => {
        clearTimeout(timer);
        document.removeEventListener('yds:fetched', on);
      };
      const on = e => {
        let r;
        try { r = JSON.parse(String(e.detail)); } catch (x) { return; }
        if (!r || r.id !== id) return;
        done();
        if (r.error) { reject(new Error('page: ' + r.error)); return; }
        if (!r.ok) { reject(httpError(r.status, 'page')); return; }
        if (!String(r.body || '').trim()) { reject(emptyError(r.status, 'page')); return; }
        resolve(String(r.body));
      };
      document.addEventListener('yds:fetched', on);
      timer = setTimeout(() => { done(); reject(new Error('page: 응답 시간 초과')); }, 20000);
      const ack = bridge({ op: 'fetch', id: id, url: url });
      if (!ack || !ack.started) {
        done();
        reject(new Error('페이지 fetch 사용 불가'));
      }
    });
  }

  async function fetchViaPage(url) {
    if (!XRAY) return fetchViaBridge(url);
    const w = window.wrappedJSObject;
    if (!w || typeof w.fetch !== 'function') throw new Error('페이지 fetch 사용 불가');
    const init = (typeof cloneInto === 'function')
      ? cloneInto({ credentials: 'include' }, w)
      : null;
    const res = init ? await w.fetch(url, init) : await w.fetch(url);
    if (!res.ok) throw httpError(res.status, 'page');
    const body = String(await res.text());
    if (!body.trim()) throw emptyError(res.status, 'page');
    return body;
  }

  async function fetchViaExt(url) {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) throw httpError(res.status, 'ext');
    const body = await res.text();
    if (!body.trim()) throw emptyError(res.status, 'ext');
    return body;
  }

  // who: 't1'(자막 1) | 't2'(자막 2). 진단 기록은 자막 2 요청만 남긴다
  // (예전엔 두 요청이 같은 칸을 덮어써서 보고서로 어느 쪽 얘기인지 알 수 없었다)
  async function fetchText(url, who) {
    const left = blockedFor();
    if (left > 0) {
      const e = new Error('요청 제한으로 대기 중 (' + Math.ceil(left / 1000) + '초 남음)');
      e.blocked = true;
      throw e;
    }
    if (who === 't2') S.diag.reqParams = paramNames(url);
    // 비교는 절대 주소로 한다. 문자열 그대로 비교하면 상대/절대 경로 차이만으로도
    // 우리 요청을 유튜브 요청으로 착각한다 (→ 재시도 폭주 → 429 의 원인이었다)
    S.ourUrls.add(absUrl(url));

    let err = null;
    try {
      const body = await fetchViaPage(url);
      if (who === 't2') S.diag.via = 'page';
      noteSuccess();
      return body;
    } catch (e) {
      err = e;
    }

    // 확장 fetch 로 다시 보내는 건 페이지 fetch 를 아예 못 썼을 때뿐이다.
    // HTTP 오류나 빈 응답이면 같은 요청을 한 번 더 보내 봐야 똑같이 실패하고 요청 수만 는다.
    if (!err.status && !err.empty) {
      try {
        const body = await fetchViaExt(url);
        if (who === 't2') S.diag.via = 'ext';
        noteSuccess();
        return body;
      } catch (e) {
        err = e;
      }
    }

    if (err.status === 429) {
      /* 유튜브는 자동 번역(tlang) 요청만 따로 제한한다. 원문 자막은 이때도 받을 수 있으므로
         번역 요청만 한동안 멈추고, 나머지 요청은 막지 않는다. */
      if (urlParam(url, 'tlang')) S.trBlockedUntil = Date.now() + TR_PAUSE;
      else noteRateLimit();
    }
    throw err;
  }

  /* 공백은 하나로 줄이되 줄바꿈은 살린다.
     수동 자막은 원래 두 줄로 나뉜 것이 많아서, 펴 버리면 한 줄로 길게 늘어진다. */
  function cleanText(s) {
    return String(s || '')
      .replace(/\r/g, '')
      .replace(/[^\S\n]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{2,}/g, '\n')
      .trim();
  }

  function parseJson3(body) {
    const data = JSON.parse(body);
    const cues = [];
    for (const ev of (data.events || [])) {
      // aAppend = 자동 생성 자막이 한 줄씩 굴러갈 때 생기는 중복 이벤트
      if (!ev.segs || ev.aAppend) continue;
      const text = cleanText(ev.segs.map(s => s.utf8 || '').join(''));
      if (!text) continue;
      const start = (ev.tStartMs || 0) / 1000;
      // 조각별 시작 오프셋. 자동 생성 자막은 단어 단위로 들어 있어서
      // '한 단어씩' 표시에 쓸 수 있다. (수동 자막은 보통 조각이 하나뿐)
      const segs = ev.segs
        .filter(s => typeof s.utf8 === 'string')
        .map(s => ({ off: (s.tOffsetMs || 0) / 1000, txt: s.utf8 }));
      cues.push({
        start: start,
        end: start + (ev.dDurationMs || 4000) / 1000,
        text: text,
        segs: segs
      });
    }
    return cues;
  }

  /* XML 두 가지를 모두 읽는다.
     - srv1 (fmt 없음): <text start="1.2" dur="3.4">…</text>        (초)
     - srv3 (fmt=srv3): <p t="1200" d="3400"><s>단어</s><s t="300">…</s></p>  (밀리초) */
  function parseXml(body) {
    const doc = new DOMParser().parseFromString(body, 'text/xml');
    if (doc.querySelector('parsererror')) throw new Error('XML 파싱 실패');
    const cues = [];

    for (const n of doc.querySelectorAll('text')) {
      const text = cleanText(n.textContent);
      if (!text) continue;
      const start = parseFloat(n.getAttribute('start') || '0');
      const dur = parseFloat(n.getAttribute('dur') || '4');
      if (!isFinite(start)) continue;
      cues.push({ start: start, end: start + (isFinite(dur) ? dur : 4), text: text });
    }
    if (cues.length) return cues;

    for (const p of doc.querySelectorAll('p')) {
      if (p.getAttribute('a') === '1') continue;          // 굴러가며 덧붙는 중복 줄
      const start = parseInt(p.getAttribute('t') || '', 10) / 1000;
      if (!isFinite(start)) continue;
      const d = parseInt(p.getAttribute('d') || '', 10);
      const words = Array.from(p.children).filter(c => c.localName === 's');
      let segs = null;
      let text;
      if (words.length) {
        segs = words.map(s => ({
          off: (parseInt(s.getAttribute('t') || '0', 10) || 0) / 1000,
          txt: s.textContent || ''
        }));
        text = cleanText(segs.map(s => s.txt).join(''));
      } else {
        text = cleanText(p.textContent);
      }
      if (!text) continue;
      cues.push({ start: start, end: start + (isFinite(d) ? d / 1000 : 4), text: text, segs: segs });
    }
    return cues;
  }

  function tidyCues(cues) {
    cues.sort((a, b) => a.start - b.start);
    for (let i = 0; i < cues.length - 1; i++) {
      if (cues[i].end > cues[i + 1].start) {
        cues[i].end = Math.max(cues[i].start, cues[i + 1].start);
      }
    }
    return cues;
  }

  // 실패한 응답이 무엇이었는지 (길이와 앞부분) — 원격 진단용
  function bodyHint(body) {
    if (body == null) return '';
    return ' (' + body.length + '자, 시작 ' + JSON.stringify(body.slice(0, 50)) + ')';
  }

  async function fetchCues(baseUrl, tlang, who) {
    // 가능하면 유튜브가 방금 쓴 주소를 바탕으로 만든다 (없으면 예전 방식: 읽어 둔 주소 +
    // 유튜브 요청의 추가 파라미터). merge 는 다음 영상에 쓸 파라미터 기록을 위해서도 부른다.
    const merged = mergeObservedParams(baseUrl);
    const rebased = rebaseOnObserved(baseUrl);
    if (who === 't2') S.diag.rebased = !!rebased;
    const base = withParam(rebased || merged, 'tlang', tlang || null);

    /* json3 → srv3 → 기본(srv1) 순서로 시도한다.
       앞의 형식이 막히거나 비어 있으면 다음 형식으로 넘어간다. */
    const tries = [['json3', parseJson3], ['srv3', parseXml], [null, parseXml]];
    const errs = [];
    let cues = null;

    for (const t of tries) {
      const fmt = t[0];
      const name = fmt || 'srv1';
      let body = null;
      try {
        body = await fetchText(withParam(base, 'fmt', fmt), who);
        const got = t[1](body);
        if (got.length) {
          cues = got;
          if (who === 't2') S.diag.format = name;
          break;
        }
        errs.push(name + ': 내용 없음' + bodyHint(body));
      } catch (e) {
        errs.push(name + ': ' + errText(e) + bodyHint(body));
        // 다른 형식으로 바꿔 보는 건 '응답은 왔는데 읽을 수 없을 때'만 의미가 있다.
        // HTTP 오류·빈 응답·요청 제한은 형식을 바꿔도 똑같으니 요청을 더 보내지 않는다.
        if (e.status || e.empty || e.blocked) break;
      }
    }

    // 모든 시도의 오류를 남긴다 (원격 진단에서 어디서 막혔는지 구분하려고)
    if (!cues) throw new Error(errs.join(' / '));

    // 통한 파라미터 조합을 기억해 둔다. 다음 영상에서는 유튜브 요청을
    // 관찰할 때까지 기다리지 않고 바로 쓸 수 있다.
    if (S.mergedPairs && S.mergedPairs !== getBorrowed()) {
      setBorrowed(S.mergedPairs);   // 저장까지 한다
    }
    return tidyCues(cues);
  }

  /* ---- 직접 번역 ----
     유튜브의 자동 번역은 요청을 자주 거절한다(429). 유튜브 자체 메뉴에서 골라도 안 나온다.
     그럴 때는 원문 자막을 받아 구글 번역으로 직접 번역한다.
     보내는 것은 자막 글과 언어 코드뿐이고, 쿠키와 영상 주소는 보내지 않는다. */
  const TR_URL = 'https://translate.googleapis.com/translate_a/t';
  const TR_PAUSE = 30 * 60 * 1000;   // 거절당한 뒤 유튜브 자동 번역을 다시 시도하기까지
  const TR_AHEAD = 20;               // 번역이 이만큼(초)도 안 남았으면 다음 묶음을 받는다
  const TR_SPAN = 180;               // 한 번에 번역해 둘 길이(초)
  const TR_MAX_CUES = 80;
  const TR_MAX_CHARS = 4000;

  async function fetchTranslated(baseUrl, tlang, who) {
    let why = '최근에 거절됨';
    if (Date.now() >= S.trBlockedUntil) {
      try {
        const cues = await fetchCues(baseUrl, tlang, who);
        if (who === 't2') S.diag.tr = '유튜브';
        return cues;
      } catch (e) {
        why = errText(e);
      }
    }
    const src = await getCues(baseUrl, null, who);
    if (who === 't2') S.diag.tr = '직접 번역 (유튜브: ' + why + ')';
    return ownTranslation(src, baseUrl, tlang);
  }

  /* 원문 자막으로 '아직 번역 안 된' 자막을 만든다. 글은 재생 위치에 맞춰
     translateAhead 가 채운다 (긴 영상을 통째로 번역하면 요청만 늘어난다). */
  function ownTranslation(src, baseUrl, tlang) {
    const list = urlParam(baseUrl, 'kind') === 'asr' ? joinSentences(src) : src;
    const out = list.map(c => ({
      start: c.start,
      end: c.end,
      // 문장 중간의 줄바꿈은 번역을 망친다. '- ' 로 시작하는 대화 줄은 나눠 둔다.
      src: c.text.replace(/\n(?!\s*[-–—])/g, ' '),
      text: ''
    }));
    out.own = { from: sourceCode(urlParam(baseUrl, 'lang')), to: tlang,
                busy: false, fails: 0, nextAt: 0, checkAt: 0 };
    return out;
  }

  // 트랙 언어 코드에는 'en-eEY6OEpapPo' 처럼 덧붙은 값이 있어 앞부분만 쓴다
  function sourceCode(lang) {
    const base = String(lang || '').split('-')[0].toLowerCase();
    if (base === 'zh') return /hant|tw|hk|mo/i.test(lang) ? 'zh-TW' : 'zh-CN';
    return base || 'auto';
  }

  /* 자동 생성 자막은 몇 단어씩 잘려 있어 그대로 번역하면 말이 안 된다.
     문장이 끝나거나, 말이 끊기거나, 충분히 길어질 때까지 이어 붙인다. */
  function joinSentences(cues) {
    const out = [];
    let cur = null;
    for (const c of cues) {
      const text = c.text.replace(/\n/g, ' ');
      const wide = /[\u3040-\u30ff\u3400-\u9fff]/.test(text);
      if (cur && !/[.?!。？！…]["'”’)]*$/.test(cur.text) &&
          c.start - cur.end < 1 && c.end - cur.start <= 10 &&
          cur.text.length + text.length <= (wide ? 45 : 100)) {
        cur.text += (wide ? '' : ' ') + text;
        cur.end = c.end;
      } else {
        cur = { start: c.start, end: c.end, text: text };
        out.push(cur);
      }
    }
    return out;
  }

  // 재생 위치 앞쪽의 번역이 모자라면 한 묶음을 번역한다 (그리는 루프에서 부른다)
  function translateAhead(cues, t) {
    const own = cues && cues.own;
    const now = Date.now();
    if (!own || own.busy || now < own.checkAt || now < own.nextAt) return;
    own.checkAt = now + 250;

    let i = 0;
    while (i < cues.length && (cues[i].end < t || cues[i].done)) i++;
    if (i >= cues.length || cues[i].start > t + TR_AHEAD) return;

    const batch = [];
    let chars = 0;
    for (; i < cues.length && batch.length < TR_MAX_CUES; i++) {
      const c = cues[i];
      if (c.start > t + TR_SPAN) break;
      if (c.done) continue;
      if (batch.length && chars + c.src.length > TR_MAX_CHARS) break;
      batch.push(c);
      chars += c.src.length;
    }

    own.busy = true;
    translateTexts(batch.map(c => c.src), own.from, own.to).then(texts => {
      batch.forEach((c, k) => { c.text = texts[k]; c.done = true; });
      own.fails = 0;
      own.nextAt = 0;
      S.diag.error = '';
    }).catch(e => {
      // 5초, 10초, 20초 … 최대 1분씩 쉬었다가 다시 시도한다
      own.nextAt = Date.now() + Math.min(5000 * Math.pow(2, own.fails++), 60000);
      S.diag.error = '번역 실패: ' + errText(e);
      console.warn(TAG, '자막을 번역하지 못했습니다:', e);
    }).then(() => { own.busy = false; });
  }

  async function translateTexts(texts, from, to) {
    const body = new URLSearchParams();
    for (const x of texts) body.append('q', x);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15000);
    try {
      const res = await fetch(TR_URL + '?client=gtx&format=text&sl=' + encodeURIComponent(from) +
                              '&tl=' + encodeURIComponent(to), {
        method: 'POST', body: body, signal: ctl.signal,
        credentials: 'omit', referrerPolicy: 'no-referrer'
      });
      if (!res.ok) throw httpError(res.status, 'translate');
      const data = await res.json();
      // 원문 언어를 자동으로 알아내게 하면 [번역, 언어] 쌍으로 온다
      const out = Array.isArray(data) ? data.map(x => Array.isArray(x) ? x[0] : x) : [];
      if (out.length !== texts.length) throw new Error('번역 줄 수가 다름');
      return out.map(cleanText);
    } finally {
      clearTimeout(timer);
    }
  }

  /* 같은 트랙은 영상마다 한 번만 받는다. 자막 1·2 가 같은 트랙이면 진행 중인
     요청까지 함께 기다린다. (실패한 건 지워서 나중에 다시 시도할 수 있게 한다)
     캐시는 영상이 바뀔 때 비운다. */
  function getCues(baseUrl, tlang, who) {
    const id = baseUrl + '|' + (tlang || '');
    const hit = S.cueCache.get(id);
    if (hit) return hit;
    const job = (tlang ? fetchTranslated : fetchCues)(baseUrl, tlang, who).catch(e => {
      S.cueCache.delete(id);
      throw e;
    });
    S.cueCache.set(id, job);
    return job;
  }

  // 지금 시각에 걸려 있는 자막의 번호 (없으면 -1)
  function findCueIndex(cues, t) {
    let lo = 0, hi = cues.length - 1, hit = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (cues[mid].start <= t) { hit = mid; lo = mid + 1; } else { hi = mid - 1; }
    }
    if (hit < 0) return -1;
    return t <= cues[hit].end ? hit : -1;
  }

  /* 현재 시각까지 나온 만큼만 보여 준다.
     'word' 모드이고 조각이 여러 개일 때(=자동 생성 자막)만 단어 단위로 자른다.
     수동 자막은 조각이 하나라서 자연히 통째로 나온다. */
  function cueText(cue, t) {
    if (!cue) return '';
    if (cfg.asrMode !== 'word' || !cue.segs || cue.segs.length < 2) return cue.text;
    let out = '';
    for (const s of cue.segs) {
      if (cue.start + s.off > t) break;
      out += s.txt;
    }
    return cleanText(out);
  }

  // 직전 줄을 남겨 둘 만큼 이어진 말인지 (이 이상 쉬었으면 새로 시작한 것으로 본다)
  const ROLL_GAP = 2;

  /* 한 언어 자막 칸에 보일 글.
     자동 생성 자막은 한 덩어리가 짧은 한 줄이라, 그것만 보이면 새 덩어리가 시작될 때
     앞 줄이 통째로 사라지고 첫 단어만 남는다. 유튜브처럼 직전 줄을 남겨
     '직전 줄 + 지금 줄' 두 줄로 굴린다. 수동 자막은 한 덩어리가 이미 한 문장이라
     그대로 보여 준다 (원래 줄바꿈은 cleanText 가 살려 둔다). */
  function lineText(cues, t) {
    if (!cues) return '';
    const i = findCueIndex(cues, t);
    if (i < 0) return '';
    const cur = cueText(cues[i], t);
    if (!cues.asr || i === 0) return cur;
    const prev = cues[i - 1];
    if (!prev.text || cues[i].start - prev.end > ROLL_GAP) return cur;
    return cur ? prev.text + '\n' + cur : prev.text;
  }

  /* 유튜브가 현재 켜 둔 자막 트랙. '한 줄씩' 모드에서 자막 1 도 자막 2 와
     같은 방식으로 그리려면 그 트랙의 자막 데이터가 필요하다. */
  function activeNativeTrack() {
    const p = rawPlayer();
    try {
      if (p && typeof p.getOption === 'function') {
        const t = p.getOption('captions', 'track');
        if (t && t.languageCode) {
          const tl = t.translationLanguage;
          S.diag.t1From = 'getOption';
          return {
            lang: String(t.languageCode),
            kind: String(t.kind || ''),
            tlang: (tl && tl.languageCode) ? String(tl.languageCode) : ''
          };
        }
      }
    } catch (e) {}

    // getOption 이 막히면, 유튜브가 실제로 보낸 자막 요청에서 트랙을 알아낸다
    const fromUrl = trackFromUrl(S.observedUrl);
    if (fromUrl) S.diag.t1From = 'observed';
    return fromUrl;
  }

  // 주소에서 파라미터 하나를 꺼낸다 (없으면 '')
  function urlParam(url, key) {
    const q = (url || '').split('?')[1] || '';
    const m = q.match(new RegExp('(?:^|&)' + key + '=([^&]*)'));
    if (!m) return '';
    try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; }
  }

  function trackFromUrl(url) {
    if (!url) return null;
    const lang = urlParam(url, 'lang');
    return lang ? { lang: lang, kind: urlParam(url, 'kind'), tlang: urlParam(url, 'tlang') } : null;
  }

  function trackDesc(lang, kind, tlang) {
    return lang + (kind ? '/' + kind : '') + (tlang ? ' → ' + tlang : '');
  }

  /* 자막 1 도 두 모드 모두 받아 온 데이터로 그린다.
     유튜브 화면을 비추면(미러링) 유튜브는 지난 줄을 남겨 두 줄을 굴리고
     우리는 한 덩어리씩 보여 주니, 같은 트랙이어도 줄 넘김이 어긋난다.
     미러링은 데이터를 못 받았을 때의 대비책으로만 남긴다. */
  async function loadTrack1() {
    const want = nativeCaptionsOn() ? activeNativeTrack() : null;
    const key = want ? want.lang + '|' + want.kind + '|' + want.tlang : '';

    // 트랙이 바뀌면 처음부터 다시
    if (key !== S.track1Key) {
      S.track1Key = key;
      S.track1Id = '';
      S.track1Tries = 0;
      S.track1NextAt = 0;
      S.cues1 = null;
      S.token1++;
    }

    if (!want) {
      S.diag.track1 = '';
      return;
    }
    if (S.cues1 || S.track1Busy) return;
    // 재시도는 간격을 두고 몇 번만. 예전엔 0.5초마다 10번씩 보내서 요청이 몰렸다.
    if (S.track1Tries >= 6) return;
    if (Date.now() < S.track1NextAt) return;
    if (blockedFor()) return;          // 요청 제한 중에는 시도하지 않는다 (횟수도 쓰지 않음)
    if (!readyToFetch()) return;       // 이번 영상의 토큰을 볼 때까지 기다린다

    /* 아직 트랙 목록이 준비되지 않았으면 '처리했다'고 표시하지 않고 그냥 돌아간다.
       여기서 키만 찍고 끝내면 다음 점검에서 다시 시도하지 않아, 설정을 한 번 더
       건드리기 전까지 자막 1 이 계속 미러링에 머무른다. */
    if (!S.tracks.length) return;

    const t = S.tracks.find(x => x.lang === want.lang && x.kind === (want.kind || ''))
           || S.tracks.find(x => x.lang === want.lang);
    if (!t) {
      S.diag.track1 = '트랙 못 찾음 · 유튜브 화면 그대로';
      S.track1Tries = 99;
      return;
    }
    const desc = trackDesc(t.lang, t.kind, want.tlang) + ' [' + (S.diag.t1From || '?') + ']';
    // 자막 2 와 같은 트랙인지 가리는 데 쓴다 (같으면 자막 2 데이터를 그대로 쓴다)
    S.track1Id = t.baseUrl + '|' + (want.tlang || '');

    S.track1Tries++;
    S.track1Busy = true;
    const token = ++S.token1;
    try {
      const cues = await getCues(t.baseUrl, want.tlang || null, 't1');
      if (token !== S.token1) return;
      cues.asr = t.kind === 'asr' && !cues.own;   // 자동 생성이면 두 줄로 굴린다 (번역본 포함)
      S.cues1 = cues;
      S.diag.track1 = desc + ' · ' + cues.length + '줄';
    } catch (e) {
      if (token !== S.token1) return;
      // 원인을 원격에서 알 수 있도록 오류 내용도 함께 남긴다
      S.diag.track1 = desc + ' · 재시도 중 (' + S.track1Tries + '회): ' + errText(e);
      // 다음 시도까지 3초, 6초, 12초 … 최대 1분씩 쉰다
      S.track1NextAt = Date.now() + Math.min(3000 * Math.pow(2, S.track1Tries - 1), 60000);
      console.warn(TAG, '자막 1 데이터를 불러오지 못했습니다:', e);
    } finally {
      S.track1Busy = false;
    }
  }

  /* 자막 1 을 그릴 데이터. 자막 2 와 같은 트랙이면 자막 2 데이터를 그대로 써서
     두 줄이 구조적으로 어긋날 수 없게 한다. 없으면 null (→ 미러링). */
  function cuesForLine1() {
    if (S.track1Id && S.track1Id === S.cuesId && S.cues) return S.cues;
    return S.cues1;
  }

  // 자막 1 을 유튜브 DOM 미러링 대신 받아 온 데이터로 그리는 중인가
  function usingCues1() {
    return !!cuesForLine1();
  }

  /* 언어 코드 비교: 정확히 같으면 2, 앞부분(en-US 의 en)만 같으면 1, 다르면 0.
     트랙은 'en-US', 번역 목록은 'en' 처럼 표기가 다를 때가 많다. */
  function langMatch(a, b) {
    if (!a || !b) return 0;
    const x = String(a).toLowerCase();
    const y = String(b).toLowerCase();
    if (x === y) return 2;
    return x.split('-')[0] === y.split('-')[0] ? 1 : 0;
  }

  function translationCode(lang) {
    const exact = S.translations.find(x => langMatch(x.code, lang) === 2);
    if (exact) return exact.code;
    const near = S.translations.find(x => langMatch(x.code, lang) === 1);
    return near ? near.code : '';
  }

  function langName(lang) {
    const tl = S.translations.find(x => langMatch(x.code, lang) === 2)
            || S.translations.find(x => langMatch(x.code, lang) === 1);
    return tl ? tl.name : lang;
  }

  /* 번역의 원본 트랙. 같은 언어로 '번역'하는 건 의미가 없어서(예: 한국어 자동 생성 →
     한국어 번역은 결국 자동 생성 자막이다) 목표와 다른 언어의 트랙을 고른다. */
  function translationBase(lang) {
    return S.tracks.find(t => t.translatable && !langMatch(t.lang, lang)) || null;
  }

  /* 팝업에서 정한 기본 언어를 이 영상의 트랙으로 옮긴다.
     순서: 일반 자막 → 자동 생성 자막 → 자동 번역. 뒤의 두 단계는 설정으로 끌 수 있고,
     해당하는 게 없으면 null (자막 2 를 표시하지 않음). */
  function resolveLang(lang) {
    const same = S.tracks
      .map(t => ({ t: t, m: langMatch(t.lang, lang) }))
      .filter(x => x.m > 0)
      .sort((a, b) => b.m - a.m);                 // 코드가 정확히 같은 트랙 먼저

    const manual = same.find(x => x.t.kind !== 'asr');
    if (manual) return { track: manual.t, tlang: null };

    if (cfg.fallbackAsr) {
      const asr = same.find(x => x.t.kind === 'asr');
      if (asr) return { track: asr.t, tlang: null };
    }

    if (cfg.fallbackTranslate) {
      const code = translationCode(lang);
      const base = translationBase(lang);
      if (code && base) return { track: base, tlang: code };
    }
    return null;
  }

  function resolvePref() {
    const p = S.pref;
    if (!p || !S.tracks.length) return null;
    if (p.type === 'lang') return resolveLang(p.lang);
    if (p.type === 'translate') {
      // 톱니바퀴에서 직접 고른 번역: 가능하면 다른 언어 원본, 없으면 예전처럼 아무 원본이나
      const base = translationBase(p.lang) || S.tracks.find(t => t.translatable) || S.tracks[0];
      return base ? { track: base, tlang: p.lang } : null;
    }
    const t = S.tracks.find(x => x.lang === p.lang && x.kind === (p.kind || ''))
           || S.tracks.find(x => x.lang === p.lang);
    return t ? { track: t, tlang: null } : null;
  }

  // 지금 실제로 고른 것(해석 결과)과 같은지 — 메뉴의 체크 표시용
  function isChosenTrack(t) {
    const r = resolvePref();
    return !!r && !r.tlang && r.track === t;
  }

  function isChosenTranslation(code) {
    const r = resolvePref();
    return !!r && !!r.tlang && langMatch(r.tlang, code) === 2;
  }

  function currentLabel() {
    const p = S.pref;
    if (!S.tracks.length) return T('noTracks');
    if (!p) return T('off');
    const r = resolvePref();
    if (!r) return langName(p.lang) + T('sfxMissing');
    if (r.tlang) return langName(r.tlang) + T('sfxTranslated');
    return r.track.name;
  }

  /* 톱니바퀴 '자막 2' 항목에 보일 값. 요청 제한으로 기다리는 중이면 그렇다고 알려 준다
     (아무 표시 없이 자막이 안 나오면 고장 난 것처럼 보이므로). */
  function itemLabel() {
    const base = currentLabel();
    if (!S.pref) return base;
    if (S.cues && !S.cues.own) return base;
    const left = S.cues ? S.cues.own.nextAt - Date.now() : blockedFor();
    if (left > 0) return base + T('sfxWait', Math.ceil(left / 1000));
    if (S.loading2) return base + T('sfxLoading');
    return base;
  }

  async function loadTrack2() {
    const token = ++S.token;
    const r = resolvePref();
    if (!r) {
      S.cues = null; S.cuesId = ''; S.track2Id = ''; S.diag.t2 = '';
      S.loading2 = false;
      deactivate();
      return;
    }

    // 자막 1 과 같은 트랙인지 가리는 데 쓴다
    const id = r.track.baseUrl + '|' + (r.tlang || '');
    S.track2Id = id;
    S.diag.t2 = trackDesc(r.track.lang, r.track.kind, r.tlang);
    S.loading2 = true;

    if (!readyToFetch()) {
      // 유튜브가 이번 영상의 자막을 받으면(관찰) 곧바로 다시 불린다.
      // 끝내 안 오면(유튜브 자막이 꺼져 있는 등) 잠시 뒤 그냥 시도한다.
      S.diag.error = '유튜브 자막 요청을 기다리는 중';
      clearTimeout(S.obsTimer);
      S.obsTimer = setTimeout(() => {
        if (token !== S.token) return;
        S.obsGiveUp = true;
        loadTrack2();
      }, 5000);
      return;
    }

    let cues = null;
    try {
      cues = await getCues(r.track.baseUrl, r.tlang, 't2');
      cues.asr = r.track.kind === 'asr' && !cues.own;   // 자동 생성이면 두 줄로 굴린다 (번역본 포함)
      S.diag.error = '';
    } catch (e) {
      S.diag.error = '자막 2 로드 실패: ' + errText(e);
      console.warn(TAG, '자막 2를 불러오지 못했습니다:', e);
      // 요청 제한 때문이면, 제한이 풀린 뒤 한 번 다시 시도한다
      // (그 사이 사용자가 다른 언어를 고르면 token 이 바뀌어 이 예약은 무시된다)
      const left = blockedFor();
      if (left > 0) {
        clearTimeout(S.retryTimer);
        S.retryTimer = setTimeout(() => { if (token === S.token) loadTrack2(); }, left + 1000);
      }
    }
    if (token !== S.token) return;

    // 요청 제한으로 다시 시도가 예약돼 있으면 '불러오는 중' 표시를 유지한다
    if (!cues) { S.cues = null; S.cuesId = ''; S.loading2 = !!blockedFor(); deactivate(); return; }
    S.loading2 = false;
    S.cues = cues;
    S.cuesId = id;     // 이 데이터가 어느 트랙 것인지 (자막 1 이 빌려 쓸 때 비교)
    activate();
  }

  /* ---------------- 오버레이 ---------------- */

  function ensureOverlay() {
    const p = playerEl();
    if (!p) return;
    if (!S.overlay) {
      const ov = mk('div', 'yds-overlay');
      const rows = mk('div', 'yds-rows');
      const l1 = mk('div', 'yds-line yds-line-1');
      const l2 = mk('div', 'yds-line yds-line-2');
      const t1 = mk('span', 'yds-text');
      const t2 = mk('span', 'yds-text');
      l1.appendChild(t1);
      l2.appendChild(t2);
      rows.append(l1, l2);
      ov.appendChild(rows);
      S.overlay = ov; S.line1 = l1; S.line2 = l2; S.txt1 = t1; S.txt2 = t2;
      S.fontPx = '';   // 새 오버레이에는 크기를 다시 써 줘야 한다
      applyStyleCfg();
    }
    if (S.overlay.parentNode !== p) p.appendChild(S.overlay);
  }

  function applyStyleCfg() {
    if (!S.overlay) return;
    S.overlay.dataset.layout = cfg.layout === 'side' ? 'side' : 'stacked';
  }

  function setLine(n, text) {
    const line = n === 1 ? S.line1 : S.line2;
    const span = n === 1 ? S.txt1 : S.txt2;
    if (!line) return;
    if (n === 1) {
      if (S.last1 === text) return;
      S.last1 = text;
    } else {
      if (S.last2 === text) return;
      S.last2 = text;
    }
    // 숨기는 일은 CSS(.yds-text:empty)에 맡긴다. 줄 상자를 없애 버리면
    // 좌우 배치에서 남은 한쪽이 가운데로 튄다.
    span.textContent = text;
  }

  function updateFont() {
    const p = playerEl();
    if (!p || !S.overlay) return;
    const h = p.clientHeight || 360;

    /* 유튜브 자막 크기를 '플레이어 높이 대비 비율'로 학습해 둔다.
       측정한 px 값을 그대로 쓰면, 자막이 없는 순간에는 .ytp-caption-segment 가
       사라져 추정값으로 떨어지기 때문에 자막이 뜰 때마다 글자 크기가 널뛴다.
       비율로 갖고 있으면 플레이어 크기가 바뀔 때만 값이 변한다. */
    const seg = p.querySelector('.ytp-caption-segment');
    if (seg) {
      const fs = parseFloat(getComputedStyle(seg).fontSize);
      if (fs > 0) {
        const r = fs / h;
        // 비율이 실제로 달라졌을 때만 기억한다 (다음 영상에서 첫 자막 전부터 쓰려고)
        if (!S.fontRatio || Math.abs(r - S.fontRatio) / r > 0.02) {
          S.fontRatio = r;
          saveCache();
        }
      }
    }

    const base = Math.max(12, Math.min(72, h * (S.fontRatio || 0.048)));
    const px = Math.round(cfg.small ? base * 0.76 : base) + 'px';
    if (px === S.fontPx) return;     // 1px 떨림까지 막는다
    S.fontPx = px;
    S.overlay.style.setProperty('--yds-fs', px);
  }

  /* ---------------- 자막 1 미러링 ---------------- */

  /* 컨트롤바의 자막 토글 버튼 상태.
     자막을 끄면 자막 1 뿐 아니라 자막 2 도 함께 사라지도록 이 값을 따른다.
     (버튼이 없거나 속성이 없으면 제약하지 않는다) */
  function nativeCaptionsOn() {
    const btn = S.ccBtn;
    if (!btn || !btn.isConnected) return true;
    return btn.getAttribute('aria-pressed') !== 'false';
  }

  function capContainer() {
    const p = playerEl();
    return p ? p.querySelector('.ytp-caption-window-container') : null;
  }

  function attachMirror() {
    const c = capContainer();
    if (!c) { detachMirror(); return; }
    if (S.capEl === c && S.capObs) return;
    detachMirror();
    S.capEl = c;
    S.capObs = new MutationObserver(syncLine1);
    S.capObs.observe(c, { childList: true, subtree: true, characterData: true });
    syncLine1();
  }

  function detachMirror() {
    if (S.capObs) { S.capObs.disconnect(); S.capObs = null; }
    S.capEl = null;
    setLine(1, '');   // 감시가 끊기면 남아 있던 자막 1이 화면에 고정되지 않도록
  }

  function syncLine1() {
    const c = S.capEl;
    if (!c) return;
    if (!nativeCaptionsOn()) { setLine(1, ''); return; }
    if (usingCues1()) return;   // 받아 온 데이터로 그리는 중이면 미러링하지 않는다
    let parts = Array.from(c.querySelectorAll('.caption-visual-line')).map(n => n.textContent);
    if (!parts.length) {
      parts = Array.from(c.querySelectorAll('.ytp-caption-segment')).map(n => n.textContent);
    }
    setLine(1, parts.join(' ').replace(/\s+/g, ' ').trim());
  }

  /* ---------------- 재생 동기화 ---------------- */

  function activate() {
    const p = playerEl();
    if (!p) return;
    ensureOverlay();
    p.classList.add('yds-active');
    attachMirror();
    updateFont();
    if (!S.raf) S.raf = requestAnimationFrame(loop);
  }

  function deactivate() {
    const p = playerEl();
    if (p) p.classList.remove('yds-active');
    if (S.raf) { cancelAnimationFrame(S.raf); S.raf = 0; }
    detachMirror();
    setLine(1, '');
    setLine(2, '');
  }

  function loop() {
    S.raf = requestAnimationFrame(loop);
    const p = playerEl();
    // 컨트롤바의 자막 버튼을 끄면 두 자막이 함께 꺼진다
    if (!nativeCaptionsOn()) { setLine(1, ''); setLine(2, ''); return; }
    if (!p || !S.cues) { setLine(2, ''); return; }
    if (p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting')) {
      setLine(2, '');
      return;
    }
    const v = p.querySelector('video');
    if (!v) { setLine(2, ''); return; }
    const t = v.currentTime;

    // 자막 1 도 자막 2 와 똑같은 방식(cueText: 한 줄씩/한 단어씩)으로 그린다.
    // 데이터가 없을 때만 미러링(syncLine1)이 자막 1 을 채운다.
    const src1 = cuesForLine1();
    if (src1) {
      if (src1 !== S.cues) translateAhead(src1, t);
      setLine(1, lineText(src1, t));
    }
    translateAhead(S.cues, t);
    setLine(2, lineText(S.cues, t));
  }

  /* ---------------- 설정 메뉴 ---------------- */

  function settingsMenu() {
    const p = playerEl();
    return p ? p.querySelector('.ytp-settings-menu') : null;
  }

  // 유튜브는 2025년경부터 패널을 .ytp-popup-content 래퍼 안에 넣는다.
  // 래퍼가 없던 구버전도 있으므로 둘 다 대응한다.
  function panelHost() {
    const menu = settingsMenu();
    if (!menu) return null;
    return menu.querySelector(':scope > .ytp-popup-content') || menu;
  }

  function ytPanels(host) {
    if (!host) return [];
    return Array.from(host.querySelectorAll(':scope > .ytp-panel'))
      .filter(p => !p.classList.contains('yds-panel'));
  }

  // 헤더가 없는 패널이 최상위 메뉴다
  function mainPanelMenu() {
    for (const pn of ytPanels(panelHost())) {
      if (pn.querySelector(':scope > .ytp-panel-header')) continue;
      const list = pn.querySelector(':scope > .ytp-panel-menu');
      if (list) return list;
    }
    return null;
  }

  /* '자막 2' 항목 이름. 유튜브 메뉴의 '자막' 항목 이름을 그대로 가져와 뒤에 ' 2' 를 더한다.
     유튜브 화면 언어가 영어면 'Subtitles/CC 2' 처럼 메뉴 언어와 저절로 맞는다.
     아직 '자막' 항목을 못 찾았으면 '자막 2'. */
  function name2() {
    return (S.capName || T('subtitles')) + ' 2';
  }

  /* '자막 2' 이름을 보여 주는 요소를 기억해 둔다. 처음 만들 때는 아직 문서에 없어서
     (이름을 알아낸 뒤에 메뉴에 넣는다) 문서에서 찾는 방식으로는 바꿀 수 없다. */
  function nameEl(el) {
    if (!el) return el;
    S.nameEls.add(el);
    // 새로 만든 패널·모바일 행이 옛것을 대신하므로, 지금 쓰는 것 말고는 정리한다
    const live = [S.item, S.mItem, S.panels.main];
    for (const old of S.nameEls) {
      if (old !== el && !old.isConnected && !live.some(r => r && r.contains(old))) S.nameEls.delete(old);
    }
    return el;
  }

  // '자막' 항목 이름이 바뀌면, 이미 만들어 둔 '자막 2' 이름도 바꾼다
  function setCapName(n) {
    // 'Subtitles/CC (1)' 처럼 트랙 수가 덧붙어 있으면 뗀다
    n = (n || '').replace(/\s*\(\d+\)\s*$/, '').trim();
    if (!n || n === S.capName) return;
    S.capName = n;
    for (const el of S.nameEls) el.textContent = name2();
  }

  // 컨트롤바 자막 버튼에서 '자막' 항목의 현지화된 이름을 알아낸다.
  // 현재 유튜브는 data-title-no-tooltip 에 순수한 이름("자막")을 담고 title 은 없다.
  // data-tooltip-title 은 "자막(c)" 처럼 단축키가 붙으므로 괄호를 떼어 낸다.
  function subtitleLabel() {
    const p = playerEl();
    if (!p) return '';
    const btn = p.querySelector('.ytp-subtitles-button');
    if (!btn) return '';
    const direct = btn.getAttribute('data-title-no-tooltip') || btn.getAttribute('title');
    if (direct) return direct.trim();
    const tip = btn.getAttribute('data-tooltip-title');
    return tip ? tip.replace(/\s*\([^)]*\)\s*$/, '').trim() : '';
  }

  function menuRow(opts) {
    const it = mk('div', 'ytp-menuitem' + (opts.extraClass ? ' ' + opts.extraClass : ''));
    it.setAttribute('role', opts.role || 'menuitem');
    if (opts.haspopup) it.setAttribute('aria-haspopup', 'true');
    if (opts.checked != null) it.setAttribute('aria-checked', opts.checked ? 'true' : 'false');

    /* .ytp-panel-menu 는 display:table, .ytp-menuitem 은 table-row 라서
       한 패널 안의 행들은 칸 수가 같아야 한다. 칸이 모자란 행은 배경(마우스 오버
       하이라이트)이 그 칸만큼만 칠해진다. 그래서 아이콘 칸은 아이콘이 있을 때만 만든다.
       (최상위 '자막 2' 항목은 유튜브 본메뉴에 들어가므로 아이콘을 갖고,
        우리 패널 안의 행들은 아이콘 없이 라벨+내용 두 칸으로 통일된다.) */
    const icon = opts.icon ? mk('div', 'ytp-menuitem-icon') : null;
    if (icon) icon.appendChild(opts.icon);
    const label = mk('div', 'ytp-menuitem-label', opts.label);
    const content = mk('div', 'ytp-menuitem-content');

    if (opts.toggle) {
      content.appendChild(mk('div', 'ytp-menuitem-toggle-checkbox'));
    } else {
      // value 가 빈 문자열이어도 자리를 만들어 둔다 (나중에 갱신해야 하므로)
      if (opts.value !== undefined) content.appendChild(mk('span', 'yds-value', opts.value));
      if (opts.haspopup) content.appendChild(iconArrow());
    }

    if (icon) it.appendChild(icon);
    it.append(label, content);

    if (opts.onSelect) {
      it.tabIndex = 0;
      const run = e => { e.preventDefault(); e.stopPropagation(); opts.onSelect(); };
      it.addEventListener('click', run);
      it.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') run(e);
      });
    }
    return it;
  }

  function sectionRow(text) {
    return menuRow({ label: text, role: 'presentation', extraClass: 'yds-section' });
  }

  /* 선택 표시는 그리지 않는다. 유튜브 CSS 가
     .ytp-menuitem[role=menuitemradio][aria-checked=true] .ytp-menuitem-label 에
     체크마크를 배경으로 그려 주므로 aria-checked 만 맞춰 주면 된다. */
  function langRow(name, checked, onSelect) {
    return menuRow({
      label: name,
      role: 'menuitemradio',
      checked: checked,
      onSelect: onSelect
    });
  }

  function panelSkeleton(title) {
    const panel = mk('div', 'ytp-panel yds-panel');
    const header = mk('div', 'ytp-panel-header');
    const back = mk('button', 'ytp-button ytp-panel-back-button');
    back.setAttribute('aria-label', T('back'));
    back.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      popPanel();
    });
    header.append(back, mk('span', 'ytp-panel-title', title));

    const list = mk('div', 'ytp-panel-menu');
    list.setAttribute('role', 'menu');
    const scroll = mk('div', 'yds-scroll');
    scroll.appendChild(list);

    panel.append(header, scroll);
    return panel;
  }

  function buildMainPanel() {
    const panel = panelSkeleton(name2());
    nameEl(panel.querySelector('.ytp-panel-title'));
    const list = panel.querySelector('.ytp-panel-menu');

    list.appendChild(menuRow({
      label: T('options'),
      haspopup: true,
      value: optionsSummary(),
      onSelect: () => pushPanel('opts')
    }));

    list.appendChild(sectionRow(T('language')));
    list.appendChild(langRow(T('off'), !S.pref, () => choose(null)));

    for (const t of S.tracks) {
      const on = isChosenTrack(t);
      list.appendChild(langRow(t.name, on, () => {
        choose({ type: 'track', lang: t.lang, kind: t.kind });
      }));
    }

    if (hasTranslation()) {
      const rr = resolvePref();
      const on = !!rr && !!rr.tlang;
      list.appendChild(menuRow({
        label: T('autoTranslate'),
        haspopup: true,
        value: on ? langName(rr.tlang) : '',
        onSelect: () => pushPanel('trans')
      }));
    }
    return panel;
  }

  function buildOptionsPanel() {
    const panel = panelSkeleton(T('options'));
    const list = panel.querySelector('.ytp-panel-menu');

    const setLayout = v => {
      cfg.layout = v;
      saveCfg();
      applyStyleCfg();
      rebuildPanels();
      updateItemLabel();
    };

    list.appendChild(sectionRow(T('layout')));
    list.appendChild(langRow(T('stacked'), cfg.layout !== 'side',
      () => setLayout('stacked')));
    list.appendChild(langRow(T('side'), cfg.layout === 'side',
      () => setLayout('side')));

    const setAsr = v => {
      cfg.asrMode = v;
      saveCfg();
      S.track1Key = '';      // 자막 1 을 새 방식으로 다시 준비한다
      rebuildPanels();
    };

    list.appendChild(sectionRow(T('unitBoth')));
    list.appendChild(langRow(T('byLine'), cfg.asrMode !== 'word',
      () => setAsr('line')));
    list.appendChild(langRow(T('byWord'), cfg.asrMode === 'word',
      () => setAsr('word')));

    list.appendChild(sectionRow(T('size')));
    list.appendChild(menuRow({
      label: T('smaller'),
      role: 'menuitemcheckbox',
      toggle: true,
      checked: cfg.small,
      onSelect: () => {
        cfg.small = !cfg.small;
        saveCfg();
        updateFont();
        rebuildPanels();
        updateItemLabel();
      }
    }));

    return panel;
  }

  function buildTransPanel() {
    const panel = panelSkeleton(T('autoTranslate'));
    const list = panel.querySelector('.ytp-panel-menu');
    for (const tl of S.translations) {
      const on = isChosenTranslation(tl.code);
      list.appendChild(langRow(tl.name, on, () => {
        choose({ type: 'translate', lang: tl.code });
      }));
    }
    return panel;
  }

  function rebuildPanels() {
    const openKey = S.stack.length ? S.stack[S.stack.length - 1] : null;
    for (const k of Object.keys(S.panels)) {
      const p = S.panels[k];
      if (p && p.parentNode) p.parentNode.removeChild(p);
    }
    S.panels = { main: buildMainPanel(), opts: buildOptionsPanel() };
    if (hasTranslation()) S.panels.trans = buildTransPanel();

    if (openKey) {
      if (S.panels[openKey]) showPanel(openKey);
      else { S.stack = []; restoreYT(); }
    }
  }

  /* ---------------- 패널 전환 ---------------- */

  function sizeMenu(panel) {
    const menu = settingsMenu();
    if (!menu) return;
    const p = playerEl();
    const scroll = panel.querySelector('.yds-scroll');
    const list = panel.querySelector('.ytp-panel-menu');
    const header = panel.querySelector('.ytp-panel-header');

    /* 1) 폭을 먼저 확정한다.
       높이를 먼저 재면 아직 좁은 폭(유튜브가 정해 둔 값) 기준이라, 헤더 제목이
       줄바꿈된 상태의 높이가 잡힌다. 그 뒤 폭이 넓어져 제목이 한 줄로 줄어도
       높이는 이미 적용된 뒤라서 패널 아래에 한 줄만큼 빈 칸이 남는다.

       width:auto 는 부모 폭에 갇히므로 max-content 로 재야 실제 필요한 폭이 나온다. */
    scroll.style.maxHeight = '';
    list.style.width = 'max-content';
    const maxW = Math.round((p ? p.clientWidth : 640) * 0.9);
    const natural = Math.ceil(list.getBoundingClientRect().width) + 12;  // 스크롤바 여유
    const w = Math.max(250, Math.min(natural, maxW));
    list.style.width = w + 'px';
    menu.style.width = w + 'px';

    // 2) 폭이 확정된 뒤에 높이를 잰다
    fitMenuHeight(panel);
  }

  /* 높이만 다시 맞춘다. 폭은 건드리지 않으므로 깜빡임이 없고,
     값이 실제로 달라질 때만 적용하므로 주기적으로 불러도 안전하다. */
  function fitMenuHeight(panel) {
    const menu = settingsMenu();
    if (!menu || !panel || !panel.parentNode) return;
    const p = playerEl();
    const scroll = panel.querySelector('.yds-scroll');
    const list = panel.querySelector('.ytp-panel-menu');
    const header = panel.querySelector('.ytp-panel-header');
    if (!scroll || !list) return;

    const maxH = Math.max(140, Math.round((p ? p.clientHeight : 480) * 0.65));
    const headerH = header ? header.offsetHeight : 0;
    const listH = Math.min(list.scrollHeight, Math.max(80, maxH - headerH));
    const h = (headerH + listH) + 'px';
    if (menu.style.height === h) return;
    scroll.style.maxHeight = listH + 'px';
    menu.style.height = h;
  }

  // 열려 있는 우리 패널의 높이가 어긋나 있으면 스스로 바로잡는다
  function refitOpenPanel() {
    if (!S.stack.length) return;
    fitMenuHeight(S.panels[S.stack[S.stack.length - 1]]);
  }

  function showPanel(key) {
    const host = panelHost();
    const panel = S.panels[key];
    if (!host || !panel) return;
    for (const k of Object.keys(S.panels)) {
      const p = S.panels[k];
      if (p && p.parentNode === host) p.style.display = 'none';
    }
    if (panel.parentNode !== host) host.appendChild(panel);
    panel.style.display = 'block';
    sizeMenu(panel);
  }

  function enterMenu() {
    const menu = settingsMenu();
    const host = panelHost();
    if (!menu || !host) return;
    if (!S.panels.main) rebuildPanels();
    S.savedSize = { w: menu.style.width, h: menu.style.height };
    for (const p of ytPanels(host)) {
      if (!('ydsDisp' in p.dataset)) p.dataset.ydsDisp = p.style.display;
      p.style.display = 'none';
    }
    S.stack = ['main'];
    showPanel('main');
  }

  function pushPanel(key) {
    if (!S.panels[key]) return;
    S.stack.push(key);
    showPanel(key);
  }

  function popPanel() {
    S.stack.pop();
    const top = S.stack[S.stack.length - 1];
    if (top) showPanel(top);
    else restoreYT();
  }

  function restoreYT() {
    S.stack = [];
    const menu = settingsMenu();
    const host = panelHost();
    if (!menu || !host) return;
    for (const k of Object.keys(S.panels)) {
      const p = S.panels[k];
      if (p && p.parentNode === host) p.style.display = 'none';
    }
    for (const p of ytPanels(host)) {
      if ('ydsDisp' in p.dataset) {
        p.style.display = p.dataset.ydsDisp;
        delete p.dataset.ydsDisp;
      }
    }
    if (S.savedSize) {
      menu.style.width = S.savedSize.w;
      menu.style.height = S.savedSize.h;
      S.savedSize = null;
    }
  }

  // 톱니바퀴 메뉴의 언어 선택은 현재 영상에만 적용한다.
  // 새 영상에 쓸 기본값은 팝업(확장 기능 아이콘)에서 바꾼다.
  function choose(pref) {
    S.pref = pref;
    restoreYT();
    rebuildPanels();
    updateItemLabel();
    loadTrack2();
  }

  /* ---------------- 최상위 메뉴 항목 주입 ---------------- */

  function buildTopItem() {
    const it = menuRow({
      label: name2(),
      haspopup: true,
      icon: icon2(),
      value: currentLabel(),
      extraClass: 'yds-menuitem',
      onSelect: enterMenu
    });
    nameEl(it.querySelector('.ytp-menuitem-label'));
    return it;
  }

  function updateItemLabel() {
    if (!S.item) return;
    const v = S.item.querySelector('.yds-value');
    if (v && v.textContent !== itemLabel()) v.textContent = itemLabel();
  }

  function injectMenuItem() {
    const list = mainPanelMenu();
    if (!list) { S.diag.injected = false; return; }
    if (!S.item) S.item = buildTopItem();

    const items = Array.from(list.querySelectorAll(':scope > .ytp-menuitem'))
      .filter(it => it !== S.item);
    const labelOf = it => {
      const l = it.querySelector('.ytp-menuitem-label');
      return l ? l.textContent.trim() : '';
    };
    const wanted = subtitleLabel();

    let anchor = wanted ? items.find(it => labelOf(it) === wanted) : null;
    if (!anchor) anchor = items.find(it => /자막|字幕|subtitle|caption|cc/i.test(labelOf(it)));
    // 메뉴에 실제로 보이는 이름을 쓴다. 버튼 툴팁은 영어에서 'Subtitles/closed captions'
    // 라서 메뉴의 'Subtitles/CC' 와 다르다.
    if (anchor) setCapName(labelOf(anchor));

    /* 유튜브는 메뉴를 만든 뒤에도 항목을 다시 구성한다. 그때 우리 항목이 뒤로
       밀리므로, 한 번 넣고 마는 대신 매번 '자막' 바로 다음인지 확인하고 옮긴다. */
    let changed = false;
    if (anchor) {
      if (S.item.previousElementSibling !== anchor) {
        anchor.insertAdjacentElement('afterend', S.item);
        changed = true;
      }
    } else if (S.item.parentNode !== list) {
      list.appendChild(S.item);
      changed = true;
    }

    S.diag.injected = true;
    S.diag.anchored = !!anchor;
    updateItemLabel();
    if (!changed) return;

    // 메뉴가 열려 있는 채로 항목이 추가·이동됐다면 높이를 다시 맞춘다
    const menu = settingsMenu();
    if (menu && getComputedStyle(menu).display !== 'none' && !S.stack.length) {
      const panel = list.parentNode;
      const h = list.scrollHeight;
      if (list.style.height) list.style.height = h + 'px';
      if (panel.style.height) panel.style.height = h + 'px';
      if (menu.style.height) menu.style.height = h + 'px';
    }
  }

  function watchSettingsButton() {
    const p = playerEl();
    if (!p) return;
    const btn = p.querySelector('.ytp-settings-button');
    if (!btn || btn.dataset.ydsWatched) return;
    btn.dataset.ydsWatched = '1';
    new MutationObserver(() => {
      if (btn.getAttribute('aria-expanded') !== 'true' && S.stack.length) restoreYT();
    }).observe(btn, { attributes: true, attributeFilter: ['aria-expanded'] });
  }

  /* ---------------- 모바일(m.youtube.com) 설정 창 ----------------

     모바일은 톱니바퀴를 누르면 아래에서 올라오는 창(bottom sheet)에
     <player-settings-menu> 가 뜨고, 그 안에 화질·속도·자막… 행이
     <yt-list-item-view-model> 로 들어 있다. 창은 열 때마다 새로 만들어진다.

     데스크톱과 같은 방식으로 한다.
     - '자막' 행을 본떠 '자막 2' 행을 만들고 바로 아래에 끼운다.
     - 누르면 같은 창 안에서 목록을 우리 패널로 바꿔 끼운다.
       (창 안에 있어야 테마·글꼴이 그대로 맞고, '창 바깥을 눌렀다'고
        판단돼 창이 닫히는 일도 없다) */

  function mSettingsMenu() {
    return document.querySelector('player-settings-menu');
  }

  function mIsMobile(p) {
    return location.hostname === 'm.youtube.com' ||
           !!(p && p.classList.contains('ytp-mweb-player'));
  }

  /* 유튜브 행을 본뜬다. 사용자 정의 요소(yt-list-item-view-model, c3-icon 등)를
     그대로 복제하면 유튜브 스크립트가 그 요소를 되살리면서 내용을 지우거나
     오류를 낼 수 있어서, 같은 클래스를 가진 평범한 div 로 바꿔 옮긴다.
     태그 이름으로 걸린 스타일은 빠지므로 표시 방식·크기만 계산값으로 옮겨 준다. */
  function mClone(node) {
    if (node.nodeType === 3) return document.createTextNode(node.nodeValue);
    if (node.nodeType !== 1) return null;
    const tag = node.localName;
    const custom = tag.indexOf('-') !== -1;
    let el;
    if (node.namespaceURI === SVG_NS) el = document.createElementNS(SVG_NS, tag);
    else el = document.createElement(custom ? 'div' : tag);
    for (const a of Array.from(node.attributes)) {
      if (a.name === 'id') continue;               // id 가 겹치지 않게
      try { el.setAttribute(a.name, a.value); } catch (e) {}
    }
    if (custom) {
      try {
        const cs = getComputedStyle(node);
        el.style.display = cs.display;
        if (tag === 'c3-icon') {
          el.style.width = cs.width;
          el.style.height = cs.height;
        }
      } catch (e) {}
    }
    for (const c of Array.from(node.childNodes)) {
      const k = mClone(c);
      if (k) el.appendChild(k);
    }
    return el;
  }

  function svg24(parts) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'display:block;width:100%;height:100%;pointer-events:none;';
    for (const p of parts) {
      const el = document.createElementNS(SVG_NS, p.tag || 'path');
      for (const k of Object.keys(p)) if (k !== 'tag') el.setAttribute(k, p[k]);
      svg.appendChild(el);
    }
    return svg;
  }

  const M_ICON = {
    subs: () => svg24([
      { tag: 'rect', x: 3, y: 10, width: 18, height: 2.6, rx: 1.3 },
      { tag: 'rect', x: 6, y: 15, width: 12, height: 2.6, rx: 1.3, opacity: 0.6 }
    ]),
    check: () => svg24([{ d: 'M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z' }]),
    back: () => svg24([{ d: 'M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z' }])
  };

  // 컨트롤바 자막 버튼의 이름("자막 사용 설정됨")이 '자막' 행 제목으로 시작한다
  function mFindCaptionRow(menu) {
    // role="menuitem" 은 위쪽 이동형 행(화질·속도·자막…)에만 붙는다.
    // 스위치 행은 listitem, 아래쪽 버튼 행은 presentation 이다.
    const rows = Array.from(menu.querySelectorAll('yt-list-item-view-model[role="menuitem"]'));
    const titleOf = r => {
      const t = r.querySelector('.ytListItemViewModelTitle');
      return t ? t.textContent.trim() : '';
    };
    const cc = S.ccBtn
      ? (S.ccBtn.getAttribute('aria-label') || S.ccBtn.getAttribute('title') || '')
      : '';
    let best = null;
    for (const r of rows) {
      const t = titleOf(r);
      if (t && cc.indexOf(t) === 0 && (!best || t.length > titleOf(best).length)) best = r;
    }
    if (!best) best = rows.find(r => /자막|字幕|caption|subtitle|\bcc\b/i.test(titleOf(r))) || null;
    return { anchor: best, rows: rows };
  }

  /* 본뜬 행(S.mTpl)을 복사해 내용을 채운다.
     o: { title, value, chevron, radio, checked, icon, onSelect } */
  function mRow(o) {
    const row = S.mTpl.cloneNode(true);    // 이미 평범한 div 라 cloneNode 가 안전하다
    row.classList.add('yds-mrow');
    row.setAttribute('role', o.radio ? 'menuitemradio' : 'menuitem');
    if (o.radio) row.setAttribute('aria-checked', o.checked ? 'true' : 'false');
    else row.removeAttribute('aria-checked');
    row.tabIndex = 0;

    const title = row.querySelector('.ytListItemViewModelTitle');
    if (title) title.textContent = o.title;

    const val = row.querySelector('.ytListItemViewModelSelectionText');
    if (val) {
      if (o.value != null) { val.textContent = o.value; val.classList.add('yds-mvalue'); }
      else val.remove();
    }

    const chev = row.querySelector('.ytListItemViewModelChevronIcon');
    if (chev && !o.chevron) chev.remove();

    // 앞쪽 아이콘 자리: 지정한 아이콘, 또는 선택된 항목의 체크 표시 (자리는 늘 남겨 줄을 맞춘다)
    const shape = row.querySelector('.ytListItemViewModelImage .ytSpecIconShapeHost')
               || row.querySelector('.ytListItemViewModelImage');
    if (shape) {
      shape.textContent = '';
      const icon = o.icon ? o.icon() : (o.radio && o.checked ? M_ICON.check() : null);
      if (icon) {
        const w = document.createElement('div');
        w.style.cssText = 'width:100%;height:100%;display:block;fill:currentcolor;';
        w.appendChild(icon);
        shape.appendChild(w);
      }
    }

    if (o.onSelect) {
      const run = e => { e.preventDefault(); e.stopPropagation(); o.onSelect(); };
      row.addEventListener('click', run);
      row.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') run(e);
      });
    }
    return row;
  }

  function mSection(text) {
    const d = mk('div', 'yds-msection', text);
    d.setAttribute('role', 'presentation');
    return d;
  }

  // 값이 실제로 바뀔 때만 쓴다. 문서 변화를 지켜보는 관찰자가 우리 쓰기에도 반응하므로,
  // 매번 쓰면 '쓰기 → 반응 → 쓰기'가 끝없이 돈다.
  function mSetText(el, text) {
    if (el && el.textContent !== text) el.textContent = text;
  }

  function mUpdateItemLabel() {
    if (!S.mItem) return;
    mSetText(S.mItem.querySelector('.yds-mvalue'), itemLabel());
  }

  function injectMobileItem() {
    const menu = mSettingsMenu();

    // 설정 창이 닫혔으면 (창과 함께 사라진) 우리 패널 기록도 정리한다
    if (!menu) {
      if (S.mPanel) S.mPanel = null;
      return;
    }
    if (S.mPanel && S.mPanel.menu !== menu) mClosePanel();

    const found = mFindCaptionRow(menu);

    /* '자막' 행이 보일 때만 끼운다. 유튜브는 '자막'을 누르면 같은 창 안의 내용을
       언어 목록으로 다시 그리는데, 이때 우리 행이 남아 있거나(유튜브가 다시 그려도
       우리가 넣은 행은 지우지 않는다) 목록 끝에 붙으면 유튜브 항목들 사이에 끼어
       다른 항목이 선택되는 원인이 될 수 있다. 그래서 기준 행이 없으면 즉시 뺀다. */
    if (!found.anchor) {
      if (S.mItem && S.mItem.parentNode) S.mItem.parentNode.removeChild(S.mItem);
      return;
    }
    const src = found.anchor;
    const srcTitle = src.querySelector('.ytListItemViewModelTitle');
    if (srcTitle) setCapName(srcTitle.textContent);

    // 창은 열 때마다 새로 만들어지므로, 우리 행이 이 창에 없으면 새 본을 떠서 다시 만든다
    if (!S.mItem || !menu.contains(S.mItem)) {
      S.mTpl = mClone(src);
      S.mItem = mRow({
        title: name2(),
        value: currentLabel(),
        chevron: true,
        icon: M_ICON.subs,
        onSelect: mOpen
      });
      S.mItem.classList.add('yds-mitem');
      nameEl(S.mItem.querySelector('.ytListItemViewModelTitle'));
    }

    if (S.mItem.previousElementSibling !== found.anchor) {
      found.anchor.insertAdjacentElement('afterend', S.mItem);
    }

    S.diag.injected = true;
    S.diag.anchored = true;
    mUpdateItemLabel();
  }

  /* 창이 뜨는 순간 바로 끼우기 위해 문서 변화를 지켜본다 (모바일에서만).
     변화가 잦아도 한 프레임에 한 번만 확인한다. */
  function installMobileWatcher() {
    if (S.mWatch || !document.body) return;
    S.mWatch = true;
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        try { injectMobileItem(); } catch (e) {}
      });
    }).observe(document.body, { childList: true, subtree: true });
  }

  /* ---- 우리 패널 (설정 창 안에서 목록을 바꿔 끼운다) ---- */

  function mOpen() {
    const menu = mSettingsMenu();
    if (!menu || !S.mTpl) return;
    mClosePanel();

    const panel = mk('div', 'yds-mpanel');
    const head = mk('div', 'yds-mhead');
    const back = mk('button', 'yds-mbackbtn');
    back.type = 'button';
    back.setAttribute('aria-label', T('back'));
    back.appendChild(M_ICON.back());
    back.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); mPop(); });
    const title = mk('span', 'yds-mtitle');
    head.append(back, title);
    const list = mk('div', 'yds-mlist');
    list.setAttribute('role', 'menu');
    panel.append(head, list);

    // 머리줄 글자색은 유튜브 행 제목에서 가져온다 (창 자체에는 색이 없을 수도 있어서)
    const sample = menu.querySelector('.ytListItemViewModelTitle');
    if (sample) {
      try { panel.style.color = getComputedStyle(sample).color; } catch (e) {}
    }

    // 목록은 설정 창 내용 칸의 최대 높이 안에서만 스크롤되게 한다
    const cw = menu.closest('.ytSpecBottomSheetLayoutContentWrapper');
    let maxH = cw ? parseFloat(getComputedStyle(cw).maxHeight) : NaN;
    if (!isFinite(maxH) || maxH <= 0) maxH = Math.round(window.innerHeight * 0.6);

    S.mPanel = {
      menu: menu, panel: panel, title: title, list: list, head: head,
      prevDisplay: menu.style.display, stack: ['main'], maxH: maxH
    };
    menu.style.display = 'none';
    menu.insertAdjacentElement('afterend', panel);
    mRender();
  }

  function mClosePanel() {
    const P = S.mPanel;
    if (!P) return;
    S.mPanel = null;
    if (P.panel.parentNode) P.panel.parentNode.removeChild(P.panel);
    if (P.menu) P.menu.style.display = P.prevDisplay || '';
    mUpdateItemLabel();
  }

  function mPush(key) {
    if (!S.mPanel) return;
    S.mPanel.stack.push(key);
    mRender();
  }

  function mPop() {
    const P = S.mPanel;
    if (!P) return;
    P.stack.pop();
    if (P.stack.length) mRender();
    else mClosePanel();
  }

  // 톱니바퀴 메뉴의 언어 선택은 현재 영상에만 적용한다 (데스크톱과 같음)
  function mChoose(pref) {
    S.pref = pref;
    mClosePanel();
    loadTrack2();
  }

  function mRender() {
    const P = S.mPanel;
    if (!P) return;
    const key = P.stack[P.stack.length - 1];
    P.title.textContent = key === 'opts' ? T('options') : (key === 'trans' ? T('autoTranslate') : name2());
    const L = P.list;
    L.textContent = '';

    if (key === 'main') {
      L.appendChild(mRow({
        title: T('options'),
        value: optionsSummary(),
        chevron: true,
        onSelect: () => mPush('opts')
      }));
      L.appendChild(mSection(T('language')));
      L.appendChild(mRow({ title: T('off'), radio: true, checked: !S.pref,
                           onSelect: () => mChoose(null) }));
      for (const t of S.tracks) {
        const on = isChosenTrack(t);
        L.appendChild(mRow({ title: t.name, radio: true, checked: on,
          onSelect: () => mChoose({ type: 'track', lang: t.lang, kind: t.kind }) }));
      }
      if (hasTranslation()) {
        const rr = resolvePref();
        const on = !!rr && !!rr.tlang;
        L.appendChild(mRow({
          title: T('autoTranslate'),
          value: on ? langName(rr.tlang) : '',
          chevron: true,
          onSelect: () => mPush('trans')
        }));
      }
    } else if (key === 'opts') {
      const setAndRedraw = fn => () => { fn(); saveCfg(); mRender(); };
      L.appendChild(mSection(T('layout')));
      L.appendChild(mRow({ title: T('stacked'), radio: true, checked: cfg.layout !== 'side',
        onSelect: setAndRedraw(() => { cfg.layout = 'stacked'; applyStyleCfg(); }) }));
      L.appendChild(mRow({ title: T('side'), radio: true, checked: cfg.layout === 'side',
        onSelect: setAndRedraw(() => { cfg.layout = 'side'; applyStyleCfg(); }) }));
      L.appendChild(mSection(T('unitBoth')));
      L.appendChild(mRow({ title: T('byLine'), radio: true, checked: cfg.asrMode !== 'word',
        onSelect: setAndRedraw(() => { cfg.asrMode = 'line'; S.track1Key = ''; }) }));
      L.appendChild(mRow({ title: T('byWord'), radio: true, checked: cfg.asrMode === 'word',
        onSelect: setAndRedraw(() => { cfg.asrMode = 'word'; S.track1Key = ''; }) }));
      L.appendChild(mSection(T('size')));
      L.appendChild(mRow({ title: T('smaller'), value: cfg.small ? T('on') : T('offState'),
        onSelect: setAndRedraw(() => { cfg.small = !cfg.small; updateFont(); }) }));
    } else if (key === 'trans') {
      for (const tl of S.translations) {
        const on = isChosenTranslation(tl.code);
        L.appendChild(mRow({ title: tl.name, radio: true, checked: on,
          onSelect: () => mChoose({ type: 'translate', lang: tl.code }) }));
      }
    }

    L.style.maxHeight = Math.max(120, P.maxH - P.head.offsetHeight) + 'px';
    L.scrollTop = 0;
  }

  /* ---------------- 주기적 점검 ---------------- */

  function videoId() {
    const p = rawPlayer();
    try {
      if (p && typeof p.getVideoData === 'function') {
        const d = p.getVideoData();
        if (d && d.video_id) return String(d.video_id);
      }
    } catch (e) {}
    try {
      return new URL(location.href).searchParams.get('v');
    } catch (e) {
      return null;
    }
  }

  /* 점검 중 예외가 나면 그 회차의 나머지 작업이 조용히 건너뛰어진다.
     원격에서는 이걸 알 방법이 없으므로 내용을 남겨 둔다. */
  function housekeeping() {
    try {
      housekeepingStep();
    } catch (e) {
      const where = (e && e.stack) ? String(e.stack).split('\n').slice(0, 2).join(' | ') : '';
      S.diag.exception = errText(e) + (where ? ' @ ' + where : '');
      console.warn(TAG, '점검 중 예외:', e);
      try { publishState(); } catch (x) {}
    }
  }

  function housekeepingStep() {
    const p = playerEl();
    if (!p) { publishState(); return; }

    const vid = videoId();
    if (vid && vid !== S.videoId) {
      S.videoId = vid;
      S.pref = cfg.defaultPref;   // 새 영상은 팝업에서 정한 기본 언어로 시작한다
      S.observedUrl = S.obsByVideo.get(vid) || null;
      S.ourUrls.clear();
      S.cueCache.clear();
      S.observeRetries = 3;
      S.blockedUntil = 0;
      S.blockLevel = 0;
      S.obsGiveUp = false;
      clearTimeout(S.obsTimer);
      clearTimeout(S.retryTimer);
      S.loading2 = false;
      // 지난 영상의 진단 기록이 남아 헷갈리지 않게
      S.diag.reqParams = ''; S.diag.via = ''; S.diag.format = ''; S.diag.error = ''; S.diag.tr = '';
      S.diag.observed = S.observedUrl ? paramNames(S.observedUrl) : '';
      S.cues = null;
      S.cues1 = null;
      S.track1Key = '';
      S.last1 = null;
      S.last2 = null;
      deactivate();
      readTracks();
      rebuildPanels();
      updateItemLabel();
      loadTrack2();
    } else if (!S.tracks.length) {
      // 플레이어 응답은 늦게 준비되는 경우가 있어 계속 다시 시도한다
      if (readTracks()) {
        rebuildPanels();
        updateItemLabel();
        loadTrack2();
      }
    }

    /* 자막 토글 버튼.
       데스크톱은 플레이어 안 컨트롤바에 있지만, 모바일(m.youtube.com)은
       플레이어 바깥 상단 컨트롤에 있어서 문서 전체에서 찾아야 한다.
       두 쪽 다 aria-pressed 로 켜짐/꺼짐을 알린다. */
    S.ccBtn = p.querySelector('.ytp-subtitles-button')
           || document.querySelector('.ytmClosedCaptioningButtonButton');
    const mobile = mIsMobile(p);
    S.diag.platform = mobile ? '모바일' : '데스크톱';
    if (mobile) {
      installMobileWatcher();
      injectMobileItem();
    } else {
      watchSettingsButton();
      injectMenuItem();
      refitOpenPanel();
    }
    loadTrack1();

    if (p.classList.contains('yds-active')) {
      ensureOverlay();
      attachMirror();
      updateFont();
    }
    publishState();
  }

  /* ---------------- 시작 ---------------- */

  Promise.all([loadCfg(), loadCache()]).then(() => {
    applyStyleCfg();
    installRequestWatcher();
    housekeeping();
    setInterval(housekeeping, 500);

    // 톱니바퀴를 누르는 순간(유튜브가 메뉴 크기를 재기 전에) 항목을 끼워 넣는다
    document.addEventListener('click', e => {
      const t = e.target;
      if (t && t.closest && t.closest('.ytp-settings-button')) injectMenuItem();
    }, true);

    document.addEventListener('yt-navigate-finish', () => setTimeout(housekeeping, 200), true);
  });
})();
