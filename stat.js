/* 정적 페이지(/p/{상품ID}/ · /browse/**) 방문자 통계 — 2026-12-12 추가
   구글 검색으로 /p/ 스텁에 바로 들어와 사진·품번만 보고 카카오톡으로 문의하는 손님도
   메인(index.html)과 똑같이 방문자·유입경로·지역·시간별 본 상품 통계에 남기게 한다.

   - 저장: MantleDB(https://mantledb.sh) 익명 JSON 저장소의 원자적 증가(increment).
       누적 namespace '<사이트별>'            path 's' · visitors, p{상품번호}, src_*, loc_*
       오늘 namespace '<사이트별>-dYYYYMMDD'   path 's' (같은 필드) · path 'l' {HHMMSS_랜덤4: 상품번호}
     namespace 는 이 사이트 index.html 의 STAT_NS 와 같은 값이다(사이트마다 따로 집계).
   - index.html 과 같은 sessionStorage 키(vv_visit·vv_loc·vv_p_{상품번호})를 쓴다.
     그래서 /p/ → 메인(#/p/…)으로 이어 보거나 메인 → /p/ 로 가도 한 방문·한 상품 조회는 한 번만 센다.
   - ?admin=1 (지은님 본인 확인용) 화면은 세지 않는다.
   - 검색·미리보기 크롤러와 자동화 브라우저는 세지 않는다(index.html 과 같은 목록).
   - API 실패·지연이 손님 브라우징을 막지 않도록 모든 요청은 비동기이고 실패는 조용히 무시한다.
*/
(function () {
  'use strict';
  var API = 'https://mantledb.sh/v2';
  var NS = 'creme-stat-k91x';
  var DAYKEY = (function () { try { return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, ''); } catch (e) { return ''; } })();
  var NSD = NS + '-d' + DAYKEY;
  var BOT_RE = /bot\b|crawl|spider|slurp|mediapartners|adsbot|bingpreview|yandex|baidu|duckduckbot|yeti|daumoa|daumcrawler|facebookexternalhit|kakaotalk-scrap|lighthouse|headlesschrome|phantomjs|puppeteer|playwright|google-inspectiontool|storebot-google|googleother|apis-google|feedfetcher-google|python-requests|go-http-client|google-read-aloud|duplexweb-google|google\s*web\s*light|google-safety|google-cloudvertexbot|page\s*speed|gtmetrix|pingdom|uptimerobot|gptbot|oai-searchbot|chatgpt-user|claudebot|anthropic-ai|perplexitybot|bytespider|semrush|ahrefs|mj12bot|dotbot|petalbot|applebot|amazonbot|meta-externalagent|node-fetch|axios|curl|wget|httpie|scrapy|selenium|webdriver/i;
  var BOT = (function () {
    try {
      if (navigator.webdriver === true) return true;
      if (window._phantom || window.callPhantom || window.__nightmare || window.__playwright) return true;
      return BOT_RE.test(String(navigator.userAgent || ''));
    } catch (e) { return false; }
  })();
  /* 2026-12-12 지은님: ?notrack=1 또는 vv_notrack 플래그가 있으면 통계를 아예 보내지 않는다 */
  var NOTRACK = (function () {
    try {
      if (/(^|[?&])notrack=1(&|$)/.test(String(location.search || ''))) { try { sessionStorage.setItem('vv_notrack', '1'); } catch (e) {} return true; }
      if (/(^|[?&#])notrack=1(&|$)/.test(String(location.hash || ''))) { try { sessionStorage.setItem('vv_notrack', '1'); } catch (e) {} return true; }
      if (localStorage.getItem('vv_notrack') === '1') return true;
      if (sessionStorage.getItem('vv_notrack') === '1') return true;
    } catch (e) {}
    return false;
  })();
  var LIVE = (function () {
    try {
      if (NOTRACK) return false;
      if (BOT) return false;
      if (location.protocol !== 'http:' && location.protocol !== 'https:') return false;
      return !/^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])$/.test(location.hostname);
    } catch (e) { return false; }
  })();
  var ADMIN = (function () {
    try { return /(^|[?&])admin=1(&|$)/.test(String(location.search || '')); } catch (e) { return false; }
  })();

  /* ---------------- 상품번호(품번) — 메인 통계의 p{상품번호} 와 같은 값 ---------------- */
  function productCode() {
    try {    
      var mv = document.querySelector('meta[name="vivid:no"]');
          if (mv) { var vv = String(mv.getAttribute('content') || '').trim(); if (vv) return vv; }

      var ths = document.querySelectorAll('th'), i, th, td;
      for (i = 0; i < ths.length; i++) {
        th = ths[i];
        if (String(th.textContent || '').replace(/\s+/g, '') === '상품번호') {
          td = th.nextElementSibling;
          if (td) {
            var v = String(td.textContent || '').replace(/\s+/g, '');
            if (v) return v;
          }
        }
      }
      /* 혹시 표가 없으면 제목의 "No.504493" 또는 주소의 /p/{id}/ 에서 */
      var m = /No\.([0-9A-Za-z_-]+)/.exec(String(document.title || ''));
      if (m) return m[1];
      m = /\/p\/([^\/]+)\//.exec(String(location.pathname || ''));
      return m ? decodeURIComponent(m[1]) : '';
    } catch (e) { return ''; }
  }

  /* ---------------- 세션 표시 ---------------- */
  function ssGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function ssSet(k) { try { sessionStorage.setItem(k, '1'); } catch (e) {} }

  /* ---------------- 저장(증가) ---------------- */
  function post(url, body, method) {
    try {
      return fetch(url, { method: method || 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}), cache: 'no-store', keepalive: true });
    } catch (e) { return Promise.reject(e); }
  }
  /* 오늘 첫 기록은 항목이 없어(404) 빈 항목을 만든 뒤 다시 센다.
     빈 항목 만들기({})는 기존 값을 덮으므로 increment 는 한 번에 하나씩 큐로 보낸다. */
  var Q = Promise.resolve(), READY = {};
  function inc(ns, field) {
    if (!LIVE || !field || !ns) return Promise.resolve();
    var url = API + '/increment/' + encodeURIComponent(ns) + '/s';
    var body = { key: field, by: 1 };
    function fire() {
      return post(url, body).then(function (r) {
        if (r && r.status === 404) {
          return post(API + '/' + encodeURIComponent(ns) + '/s', {}).then(function () { return post(url, body); });
        }
        return r;
      }).then(function (r) {
        if (r && r.ok) READY[ns] = true;
        return r;
      }).catch(function () {});
    }
    if (READY[ns]) return fire();
    Q = Q.then(fire, fire);
    return Q;
  }
  /* 시간별 본 상품 — 오늘 namespace 의 'l' 에 {HHMMSS_랜덤4: 상품번호} 한 칸을 PATCH 로 병합 */
  var LQ = Promise.resolve(), LREADY = {};
  function stamp(code) {
    if (!LIVE || !code || !DAYKEY) return Promise.resolve();
    var kst = new Date(Date.now() + 9 * 3600 * 1000);
    function p2(n) { return (n < 10 ? '0' : '') + n; }
    var tm = p2(kst.getUTCHours()) + p2(kst.getUTCMinutes()) + p2(kst.getUTCSeconds());
    var rnd = ('0000' + Math.floor(Math.random() * 10000)).slice(-4);
    var body = {};
    body[tm + '_' + rnd] = String(code);
    var url = API + '/' + encodeURIComponent(NSD) + '/l';
    function patch() { return post(url, body, 'PATCH'); }
    function fire() {
      return patch().then(function (r) {
        if (r && r.status === 404) {
          return post(url, {}).then(function () { return patch(); });
        }
        return r;
      }).then(function (r) {
        if (r && r.ok) LREADY[NSD] = true;
        return r;
      }).catch(function () {});
    }
    if (LREADY[NSD]) return fire();
    LQ = LQ.then(fire, fire);
    return LQ;
  }

  /* ---------------- 유입 경로 (세션당 1번) ---------------- */
  function q(name) {
    try {
      var m = new RegExp('[?&]' + name + '=([^&#]*)').exec(location.search || '');
      return m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : '';
    } catch (e) { return ''; }
  }
  function srcSlug(v, max){
    return String(v || '').toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9]/g, '').slice(0, max || 24);
  }
  /* ?from=insta · ?utm_source=kakao 같은 지정값을 표준 키로 바꾼다.
     ① 플랫폼 이름은 고정 키, ② ig_·insta_·instagram: 처럼 앞에 인스타를 붙이면 뒤를 계정 이름으로,
     ③ 그 밖의 이름표는 그대로 인스타 계정 이름표로 본다(지은님이 계정마다 링크에 다는 이름).
     한글만 있는 이름표처럼 키로 쓸 글자가 없으면 기타. */
  function srcNorm(v){
    var raw = String(v || '').trim();
    if(!raw) return '';
    var flat = raw.toLowerCase().replace(/[\s._-]+/g, '');
    if(/^(insta|instagram|ig|instastory|instareels|reel|reels|릴스|인스타|인스타그램)$/.test(flat)) return 'insta';
    if(/^(kakao|kakaotalk|kakaostory|katalk|카톡|카카오|카카오톡)$/.test(flat)) return 'kakao';
    if(/^(naver|naverblog|blognaver|네이버|네이버블로그)$/.test(flat)) return 'naver';
    if(/^(google|googlesearch|구글)$/.test(flat)) return 'google';
    if(/^(linktree|linktr|링크트리)$/.test(flat)) return 'linktree';
    if(/^(linkfly|링크플라이)$/.test(flat)) return 'linkfly';
    if(/^(direct|directlink|직접|직접접속)$/.test(flat)) return 'direct';
    var m = /^(?:insta|instagram|ig)[\s._:-]+(.+)$/.exec(raw.toLowerCase());
    if(m && srcSlug(m[1])) return 'ig_' + srcSlug(m[1]);
    var s = srcSlug(raw);
    if(s) return 'ig_' + s;
    return 'etc';
  }
  /* 이전 페이지 도메인으로 유입 경로를 판별한다. */
  function srcHost(h){
    h = String(h || '').toLowerCase();
    if(!h) return '';
    if(/(^|\.)instagram\.com$|(^|\.)instagr\.am$|(^|\.)ig\.me$/.test(h)) return 'insta';
    if(/(^|\.)kakao\.com$|(^|\.)kakao\.co\.kr$|(^|\.)kakaocorp\.com$|(^|\.)kakao\.link$|(^|\.)kakaotalk\.com$/.test(h)) return 'kakao';
    if(/(^|\.)naver\.com$|(^|\.)naver\.me$|(^|\.)naver\.co\.kr$/.test(h)) return 'naver';
    if(/(^|\.)google\.com$|(^|\.)google\.co\.kr$|(^|\.)googleusercontent\.com$|(^|\.)google\.([a-z]{2,3}\.[a-z]{2})$/.test(h)) return 'google';
    if(/(^|\.)linktr\.ee$|(^|\.)linktree\.com$/.test(h)) return 'linktree';
    if(/(^|\.)linkfly\.to$/.test(h)) return 'linkfly';
    return '';
  }
  function srcTag() {
    var out = '';
    var v = q('from') || q('utm_source');
    if (v) out = srcNorm(v);
    if (!out) {
      var ua = '';
      try { ua = navigator.userAgent || ''; } catch (e) {}
      if (/Instagram/i.test(ua)) out = 'insta';
      else if (/KAKAOTALK/i.test(ua)) out = 'kakao';
      else if (/NAVER/i.test(ua)) out = 'naver';
    }
    if (!out) {
      var ref = '';
      try { ref = document.referrer || ''; } catch (e) {}
      var rh = '';
      if (ref) rh = String(ref).replace(/^[a-z]+:\/\//i, '').split('/')[0].split('?')[0].toLowerCase();
      if (!rh) out = 'direct';
      else out = srcHost(rh) || ((rh === String(location.hostname || '').toLowerCase()) ? 'direct' : 'etc');
    }
    return 'src_' + (out || 'etc');
  }

  /* ---------------- 접속 지역 (시/도 단위, 세션당 1번) ---------------- */
  function geoFetch(url) {
    return new Promise(function (resolve) {
      var done = false, tid = null, ctl = null;
      function fin(v) {
        if (done) return;
        done = true;
        try { clearTimeout(tid); } catch (e) {}
        resolve(v);
      }
      try {
        tid = setTimeout(function () { fin(null); try { if (ctl) ctl.abort(); } catch (e) {} }, 3000);
        var opt = { cache: 'no-store' };
        if (typeof AbortController === 'function') { ctl = new AbortController(); opt.signal = ctl.signal; }
        fetch(url, opt).then(function (r) { return (r && r.ok) ? r.json() : null; })
          .then(function (j) { fin(j); }).catch(function () { fin(null); });
      } catch (e) { fin(null); }
    });
  }
  function locNorm(s) {
    s = String(s || '').toLowerCase();
    if (!s) return '';
    var rules = [
      ['loc_seoul', /seoul|서울/], ['loc_busan', /busan|pusan|부산/], ['loc_daegu', /daegu|taegu|대구/],
      ['loc_incheon', /incheon|inchon|인천/], ['loc_gwangju', /gwangju|kwangju|광주/], ['loc_daejeon', /daejeon|taejon|대전/],
      ['loc_ulsan', /ulsan|울산/], ['loc_sejong', /sejong|세종/], ['loc_gyeonggi', /gyeonggi|kyonggi|경기/],
      ['loc_gangwon', /gangwon|kangwon|강원/], ['loc_chungbuk', /chungcheongbuk|chungbuk|chungchongbuk|충청북|충북/],
      ['loc_chungnam', /chungcheongnam|chungnam|chungchongnam|충청남|충남/], ['loc_jeonbuk', /jeollabuk|jeonbuk|chollabuk|전라북|전북/],
      ['loc_jeonnam', /jeollanam|jeonnam|chollanam|전라남|전남/], ['loc_gyeongbuk', /gyeongsangbuk|gyeongbuk|kyongsangbuk|경상북|경북/],
      ['loc_gyeongnam', /gyeongsangnam|gyeongnam|kyongsangnam|경상남|경남/], ['loc_jeju', /jeju|cheju|제주/]
    ];
    for (var i = 0; i < rules.length; i++) { if (rules[i][1].test(s)) return rules[i][0]; }
    return '';
  }
  function locKey(d) {
    if (!d) return '';
    var cc = String(d.country_code || d.country || '').toUpperCase();
    var isKR = (cc === 'KR' || cc === 'KOR' || cc === 'SOUTH KOREA' || cc === 'KOREA, REPUBLIC OF');
    if (cc && !isKR) return 'loc_abroad';
    var k = locNorm(d.region) || locNorm(d.region_name) || locNorm(d.area) || locNorm(d.city);
    if (k) return k;
    return isKR ? 'loc_kr_etc' : '';
  }
  function locOnce() {
    if (!LIVE) return;
    if (ssGet('vv_loc')) return;
    ssSet('vv_loc');
    geoFetch('https://ipapi.co/json/').then(function (d) {
      if (d && (d.country_code || d.region || d.city)) return d;
      return geoFetch('https://get.geojs.io/v1/ip/geo.json');
    }).then(function (d) {
      var k = locKey(d);
      if (!k) return;
      inc(NS, k);
      inc(NSD, k);
    }).catch(function () {});
  }

  /* ---------------- 방문 1회 · 상품 조회 1회 (세션당) ---------------- */
  function visitOnce() {
    if (!LIVE) return;
    if (ssGet('vv_visit')) return;
    ssSet('vv_visit');
    inc(NS, 'visitors');
    inc(NSD, 'visitors');
    var src = srcTag();
    inc(NS, src);
    inc(NSD, src);
    locOnce();
  }
  function productOnce(code) {
    if (!LIVE || !code) return;
    var flag = 'vv_p_' + code;
    if (ssGet(flag)) return;
    ssSet(flag);
    var field = 'p' + String(code).replace(/[^0-9A-Za-z_-]/g, '');
    inc(NS, field);
    inc(NSD, field);
    stamp(code);
  }

  var CODE = productCode();
  /* 검증·디버깅용 상태(쓰기 없음) */
  try { window.__VIVID_STAT = { ns: NS, live: LIVE, bot: BOT, admin: ADMIN, code: CODE }; } catch (e) {}

  if (ADMIN) return;          /* 지은님 본인 확인용 화면은 세지 않는다 */
  if (!LIVE) return;
  visitOnce();
  if (CODE) productOnce(CODE);
})();
