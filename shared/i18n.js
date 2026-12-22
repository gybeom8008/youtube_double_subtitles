/* ---------------------------------------------------------------
   YouTube 이중 자막 — 화면에 보이는 문구 (한국어 / 영어)

   콘텐츠 스크립트(톱니바퀴 메뉴)와 팝업(설정창)이 함께 쓴다.
   - 톱니바퀴 메뉴: 유튜브 표시 언어 (<html lang>)
   - 설정창: 브라우저 언어
   한국어가 아니면 모두 영어로 보여 준다. 언어를 더하려면 표를 하나 추가하고
   pick() 이 그 이름을 돌려주게 하면 된다.

   진단 보고서와 콘솔 경고는 개발용이라 한국어 그대로다.
   --------------------------------------------------------------- */
var YDS_I18N = {
  pick(lang) {
    return /^ko(?:[-_]|$)/i.test(lang || '') ? 'ko' : 'en';
  },

  ko: {
    // 메뉴·설정창 공통
    off: '사용 안함',
    layout: '배치',
    stacked: '위아래',
    side: '좌우',
    unit: '표시 단위',
    byLine: '한 줄씩',
    byWord: '한 단어씩',
    smaller: '자막 크기 줄이기',

    // 톱니바퀴 메뉴
    subtitles: '자막',
    back: '뒤로',
    options: '표시 옵션',
    language: '언어',
    autoTranslate: '자동 번역',
    unitBoth: '표시 단위 (자막 1·2 공통)',
    size: '자막 크기',
    on: '켜짐',
    offState: '꺼짐',
    noTracks: '자막 없음',
    sfxSmall: ' · 작게',
    sfxMissing: ' (이 영상에 없음)',
    sfxTranslated: ' (번역)',
    sfxWait: ' · {n}초 후',
    sfxLoading: ' · 불러오는 중',

    // 설정창
    title: 'YouTube 이중 자막',
    defaultLang: '기본 자막 2 언어',
    fbAsr: '일반 자막이 없으면 자동 생성 자막으로',
    fbTrans: '일반·자동 생성 자막 없으면 자동 번역으로',
    unitHint: '자막 1·2 에 똑같이 적용됩니다.',
    showDiag: '상태 보기',
    hideDiag: '상태 숨기기',
    noPerm: '유튜브에 접근할 권한이 없어 자막을 내려받지 못합니다.',
    grant: '권한 허용하기',
    copyDiag: '진단 정보 복사',
    diagTextLabel: '진단 정보 (자동 복사가 안 되면 여기서 직접 복사)',
    copied: '복사했습니다.',
    copyManually: '아래 글을 길게 눌러 전체 선택 후 복사하세요.',
    langsHere: '이 영상에 자막이 있는 언어',
    langsOther: '그 밖의 언어',
    notInList: ' (목록에 없음)',
    noteOpenVideo: '유튜브 영상 페이지를 열면 언어 목록이 채워집니다.',
    noteNoTracks: '이 영상에서 사용할 수 있는 자막을 찾지 못했습니다.',

    // 설정창의 '상태 보기'
    dPerm: '호스트 권한', dPermYes: '허용됨', dPermNo: '없음',
    dState: '상태', dNever: '유튜브 영상 페이지를 연 적이 없습니다',
    dPlayer: '플레이어', dPlayerYes: '감지됨', dPlayerNo: '없음',
    dItem: "'자막 2' 항목", dItemYes: '삽입됨', dItemNo: '삽입 안 됨',
    dPos: '항목 위치', dPosYes: "'자막' 바로 아래", dPosNo: '맨 끝 (기준 못 찾음)',
    dTracks: '자막 트랙', dCount: '{n}개',
    dSource: '읽은 경로', dResponse: '플레이어 응답', dException: '스크립트 예외',
    dTrack1: '자막 1 소스', dCues: '자막 2 줄수', dLines: '{n}줄',
    dFormat: '자막 형식', dVia: '요청 경로', dViaPage: '페이지 fetch', dViaExt: '확장 fetch',
    dOurParams: '우리 요청 파라미터', dYtParams: '유튜브 요청 파라미터', dYtOnly: '유튜브에만 있는 것',
    dYtReq: '유튜브 요청', dYtReqNone: '아직 못 봄 (자막을 한 번 켜 보세요)',
    dActive: '이중 자막', dActiveYes: '켜짐 (두 줄 표시)', dActiveNo: '꺼짐',
    dVideo: '영상 ID', dError: '오류', dUpdated: '갱신'
  },

  en: {
    off: 'Off',
    layout: 'Layout',
    stacked: 'Stacked',
    side: 'Side by side',
    unit: 'Display mode',
    byLine: 'Line by line',
    byWord: 'Word by word',
    smaller: 'Smaller subtitles',

    subtitles: 'Subtitles',
    back: 'Back',
    options: 'Display options',
    language: 'Language',
    autoTranslate: 'Auto-translate',
    unitBoth: 'Display mode (both subtitles)',
    size: 'Subtitle size',
    on: 'On',
    offState: 'Off',
    noTracks: 'Unavailable',
    sfxSmall: ' · Small',
    sfxMissing: ' (not in this video)',
    sfxTranslated: ' (translated)',
    sfxWait: ' · retry in {n}s',
    sfxLoading: ' · Loading',

    title: 'YouTube Dual Subtitles',
    defaultLang: 'Default language for Subtitles 2',
    fbAsr: 'If unavailable, use auto-generated subtitles',
    fbTrans: 'If neither is available, use auto-translation',
    unitHint: 'Applies to both subtitles.',
    showDiag: 'Show status',
    hideDiag: 'Hide status',
    noPerm: "Subtitles can't be loaded without permission to access YouTube.",
    grant: 'Grant permission',
    copyDiag: 'Copy diagnostics',
    diagTextLabel: 'Diagnostics (copy from here if automatic copying fails)',
    copied: 'Copied.',
    copyManually: 'Select all of the text below and copy it.',
    langsHere: 'Available in this video',
    langsOther: 'Other languages',
    notInList: ' (not in list)',
    noteOpenVideo: 'Open a YouTube video to fill in the language list.',
    noteNoTracks: 'No subtitles were found for this video.',

    dPerm: 'Host permission', dPermYes: 'Granted', dPermNo: 'Missing',
    dState: 'Status', dNever: 'No YouTube video has been opened yet',
    dPlayer: 'Player', dPlayerYes: 'Detected', dPlayerNo: 'Not found',
    dItem: 'Subtitles 2 item', dItemYes: 'Added', dItemNo: 'Not added',
    dPos: 'Item position', dPosYes: 'Right below Subtitles', dPosNo: 'At the end (Subtitles not found)',
    dTracks: 'Subtitle tracks', dCount: '{n}',
    dSource: 'Read from', dResponse: 'Player response', dException: 'Script exception',
    dTrack1: 'Subtitles 1 source', dCues: 'Subtitles 2 lines', dLines: '{n}',
    dFormat: 'Subtitle format', dVia: 'Requested via', dViaPage: 'page fetch', dViaExt: 'extension fetch',
    dOurParams: 'Our request params', dYtParams: "YouTube's request params", dYtOnly: 'Only in YouTube',
    dYtReq: "YouTube's request", dYtReqNone: 'Not seen yet (try turning subtitles on)',
    dActive: 'Dual subtitles', dActiveYes: 'On (two lines)', dActiveNo: 'Off',
    dVideo: 'Video ID', dError: 'Error', dUpdated: 'Updated'
  },

  /* 콘텐츠 스크립트가 남긴 진단 문장(한국어)을 '상태 보기'에 영어로 보여 줄 때 쓴다.
     보고서에는 원문을 그대로 넣으므로, 여기에 없는 문장은 한국어로 보일 뿐이다. */
  diagEn: [
    [/데스크톱/g, 'Desktop'],
    [/모바일/g, 'Mobile'],
    [/자막 목록 있음/g, 'Track list found'],
    [/응답은 있으나 자막 목록 없음/g, 'Response has no track list'],
    [/플레이어 없음/g, 'No player'],
    [/getPlayerResponse 없음/g, 'getPlayerResponse missing'],
    [/getPlayerResponse 가 null/g, 'getPlayerResponse is null'],
    [/getPlayerResponse 호출 오류/g, 'getPlayerResponse failed'],
    [/이 영상에 자막 트랙이 없습니다/g, 'This video has no subtitle tracks'],
    [/자막 목록 파싱 실패/g, 'Could not parse the track list'],
    [/유튜브 자막 요청을 기다리는 중/g, "Waiting for YouTube's subtitle request"],
    [/자막 2 로드 실패/g, 'Could not load Subtitles 2'],
    [/요청 제한으로 대기 중 \((\d+)초 남음\)/g, 'Rate limited ($1s left)'],
    [/빈 응답/g, 'Empty response'],
    [/내용 없음/g, 'no content'],
    [/\((\d+)자, 시작 /g, '($1 chars, starts with '],
    [/응답 시간 초과/g, 'timed out'],
    [/페이지 fetch 사용 불가/g, 'page fetch unavailable'],
    [/XML 파싱 실패/g, 'could not parse XML'],
    [/트랙 못 찾음 · 유튜브 화면 그대로/g, "Track not found · mirroring YouTube's subtitles"],
    [/재시도 중 \((\d+)회\)/g, 'retrying ($1)'],
    [/(\d+)줄/g, '$1 lines']
  ]
};
