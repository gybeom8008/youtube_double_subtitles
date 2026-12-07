/* ---------------------------------------------------------------
   YouTube 이중 자막 — 페이지 쪽 중계 스크립트 (world: MAIN)

   크롬(크롬북 포함)의 콘텐츠 스크립트는 페이지와 분리된 공간(isolated world)에서
   돌아서, 유튜브 플레이어의 메서드(getPlayerResponse 등)나 페이지 변수
   (ytInitialPlayerResponse)를 볼 수 없다. Firefox 는 wrappedJSObject 로 들여다볼 수
   있지만 크롬에는 그런 통로가 없다.

   그래서 이 스크립트를 페이지 쪽에서 돌리고, 콘텐츠 스크립트와는 document 의
   CustomEvent 로 주고받는다. dispatchEvent 는 동기로 실행되므로, 콘텐츠 스크립트가
   'yds:call' 을 보내면 돌아오기 전에 이쪽 처리와 'yds:ret' 응답까지 끝난다.
   세계 사이에서는 객체가 제대로 건너가지 않아 내용은 JSON 문자열로 주고받는다.

   Firefox 에서도 실려 있지만, 그쪽 콘텐츠 스크립트는 wrappedJSObject 를 쓰므로
   이 스크립트를 부르지 않는다.
   --------------------------------------------------------------- */
(() => {
  'use strict';
  if (window.__ydsBridge) return;
  window.__ydsBridge = true;

  const CALL = 'yds:call';
  const RET = 'yds:ret';
  const FETCHED = 'yds:fetched';
  const API = ['getPlayerResponse', 'getOption', 'getVideoData'];

  const player = () => document.getElementById('movie_player');

  // 콘텐츠 스크립트는 자막 정보만 쓴다. 플레이어 응답 전체는 수백 KB 라
  // 0.5초마다 문자열로 바꾸면 무거워서 captions 만 넘긴다.
  const prune = pr => (pr && typeof pr === 'object') ? { captions: pr.captions || null } : pr;

  function handle(req) {
    const p = player();
    switch (req.op) {
      case 'ping':
        return { ok: true };
      case 'api': {
        // 메서드별 typeof (플레이어가 없으면 null)
        if (!p) return { player: false };
        const types = {};
        for (const name of API) {
          try { types[name] = typeof p[name]; } catch (e) { types[name] = 'error'; }
        }
        return { player: true, types: types };
      }
      case 'call': {
        if (API.indexOf(req.method) === -1) return { error: 'unsupported' };
        if (!p || typeof p[req.method] !== 'function') return { error: 'missing' };
        let v = p[req.method].apply(p, req.args || []);
        if (req.method === 'getPlayerResponse') v = prune(v);
        else if (req.method === 'getVideoData') v = v ? { video_id: v.video_id } : v;
        return { value: v === undefined ? null : v, undef: v === undefined };
      }
      case 'initPR': {
        const v = window.ytInitialPlayerResponse;
        return {
          state: v === null ? 'null' : (v === undefined ? 'undefined' : 'object'),
          value: req.full ? prune(v) : null
        };
      }
      case 'fetch':
        doFetch(req.id, req.url);
        return { started: true };
      default:
        return { error: 'unknown op' };
    }
  }

  /* 유튜브 자신의 fetch 로 받아 온다. 페이지와 똑같은 출처·쿠키로 나간다. */
  async function doFetch(id, url) {
    let out;
    try {
      const res = await fetch(url, { credentials: 'include' });
      out = { id: id, ok: res.ok, status: res.status, body: res.ok ? await res.text() : '' };
    } catch (e) {
      out = { id: id, error: String((e && e.message) || e) };
    }
    document.dispatchEvent(new CustomEvent(FETCHED, { detail: JSON.stringify(out) }));
  }

  document.addEventListener(CALL, e => {
    let out;
    try {
      const req = JSON.parse(String(e.detail));
      out = handle(req);
    } catch (err) {
      out = { error: String((err && err.message) || err) };
    }
    let text;
    try { text = JSON.stringify(out); } catch (err) { text = JSON.stringify({ error: 'serialize' }); }
    document.dispatchEvent(new CustomEvent(RET, { detail: text }));
  });
})();
