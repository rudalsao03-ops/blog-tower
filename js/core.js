/* ═══════════════════════════════════════════════════════════
   core.js — 데이터 수집 · 파싱 · 채점 엔진 (DOM 비의존)
   ═══════════════════════════════════════════════════════════ */
(function (w) {
  'use strict';
  const BT = w.BT = w.BT || {};

  /* ───────────── 유틸 ───────────── */
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const round = n => Math.round(n);
  BT.clamp = clamp;
  BT.fmt = n => (n == null ? '-' : Number(n).toLocaleString('ko-KR'));
  BT.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  BT.days = (a, b) => Math.round((a - b) / 86400000);
  BT.ymd = d => {
    const x = new Date(d);
    return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
  };
  BT.niceDate = d => {
    const x = new Date(d);
    return (x.getMonth() + 1) + '월 ' + x.getDate() + '일';
  };
  // 네이버 발행시각은 KST(+09:00) 기준 — 브라우저 시간대와 무관하게 한국 시각으로 읽는다
  const KST = 9 * 3600 * 1000;
  BT.kst = ts => new Date(new Date(ts).getTime() + KST);
  BT.ymdKst = ts => {
    const x = BT.kst(ts);
    return x.getUTCFullYear() + '-' + String(x.getUTCMonth() + 1).padStart(2, '0') + '-' + String(x.getUTCDate()).padStart(2, '0');
  };
  BT.hmKst = ts => {
    const x = BT.kst(ts);
    const h = x.getUTCHours(), m = x.getUTCMinutes();
    return (h < 12 ? '오전 ' : '오후 ') + ((h % 12) || 12) + ':' + String(m).padStart(2, '0');
  };

  /* ───────────── 입력 해석 ───────────── */
  BT.parseBlogInput = function (raw) {
    let s = String(raw || '').trim();
    if (!s) return null;
    const bid = s.match(/[?&]blogId=([A-Za-z0-9_\-]+)/i);
    if (bid) return bid[1];
    s = s.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
    let m = s.match(/^(?:m\.)?blog\.naver\.com\/([A-Za-z0-9_\-]+)/i);
    if (m) return m[1];
    m = s.match(/^([A-Za-z0-9_\-]+)\.blog\.me/i);
    if (m) return m[1];
    m = s.match(/^rss\.blog\.naver\.com\/([A-Za-z0-9_\-]+)/i);
    if (m) return m[1];
    m = s.match(/^([A-Za-z0-9_\-]{2,30})$/);
    if (m) return m[1];
    return null;
  };
  BT.rssUrl = id => 'https://rss.blog.naver.com/' + encodeURIComponent(id) + '.xml';

  /* ───────────── 캐시 ───────────── */
  const CACHE_TTL = 30 * 60 * 1000;
  function cacheGet(id) {
    try {
      const raw = localStorage.getItem('bt.feed.' + id);
      if (!raw) return null;
      const o = JSON.parse(raw);
      if (!o || !o.ts || Date.now() - o.ts > CACHE_TTL) return null;
      return o;
    } catch (e) { return null; }
  }
  function cacheSet(id, data) {
    try {
      const o = Object.assign({ ts: Date.now() }, data);
      localStorage.setItem('bt.feed.' + id, JSON.stringify(o));
      const keys = Object.keys(localStorage).filter(k => k.startsWith('bt.feed.'));
      if (keys.length > 20) {
        keys.map(k => { try { return [k, JSON.parse(localStorage.getItem(k)).ts || 0]; } catch (e) { return [k, 0]; } })
          .sort((a, b) => a[1] - b[1]).slice(0, keys.length - 20).forEach(p => localStorage.removeItem(p[0]));
      }
    } catch (e) { /* 용량 초과 등은 조용히 무시 */ }
  }
  BT.clearFeedCache = function () {
    Object.keys(localStorage).filter(k => k.startsWith('bt.feed.')).forEach(k => localStorage.removeItem(k));
  };

  /* ───────────── RSS 파싱 ───────────── */
  function stripHtml(html) {
    if (!html) return '';
    const s = String(html)
      .replace(/<img[^>]*alt=["']([^"']+)["'][^>]*>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h\d)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      .replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n');
    return s.trim();
  }
  BT.stripHtml = stripHtml;

  function mkPost(o) {
    const date = o.date ? new Date(o.date) : null;
    const tags = (o.tags || [])
      .reduce((acc, t) => acc.concat(String(t).split(',')), [])
      .map(t => t.trim()).filter(Boolean);
    return {
      id: o.id || o.link || o.title,
      title: (o.title || '').trim(),
      link: o.link || '',
      date: date && !isNaN(date) ? date.toISOString() : null,
      desc: o.desc || '',
      category: (o.category || '').trim(),
      tags: tags
    };
  }

  BT.parseRssXml = function (text) {
    if (!text || text.length < 40) throw new Error('빈 XML');
    let doc = new DOMParser().parseFromString(text, 'text/xml');
    if (doc.querySelector('parsererror') && !/xmlns:activity/.test(text)) {
      doc = new DOMParser().parseFromString(
        text.replace(/<rss\b/, '<rss xmlns:activity="http://activitystrea.ms/spec/1.0/"'), 'text/xml');
      if (doc.querySelector('parsererror') && !/<rss\b/.test(text)) {
        doc = new DOMParser().parseFromString(
          '<rss xmlns:activity="http://activitystrea.ms/spec/1.0/"><channel>' + text.replace(/<\/?(rss|channel)[^>]*>/g, '') + '</channel></rss>', 'text/xml');
      }
    }
    const perr = doc.querySelector('parsererror');
    if (perr) throw new Error('XML 형식 오류');
    const ch = doc.querySelector('channel');
    if (!ch) throw new Error('channel 없음');
    const pick = (el, tag) => { const n = el.querySelector(tag); return n ? (n.textContent || '').trim() : ''; };
    const meta = {
      title: pick(ch, 'title'),
      link: pick(ch, 'link'),
      desc: pick(ch, 'description'),
      id: ''
    };
    const m = meta.link.match(/blog\.naver\.com\/([A-Za-z0-9_\-]+)/i);
    if (m) meta.id = m[1];
    const posts = [];
    Array.prototype.forEach.call(ch.querySelectorAll('item'), it => {
      const cats = Array.prototype.map.call(it.querySelectorAll('category'), c => (c.textContent || '').trim());
      const tagEls = Array.prototype.map.call(it.querySelectorAll('tag'), c => (c.textContent || '').trim());
      const tags = (tagEls.length ? tagEls : cats.slice(1));
      const guid = pick(it, 'guid');
      posts.push(mkPost({
        id: guid || pick(it, 'link') || pick(it, 'title'),
        title: pick(it, 'title'),
        link: pick(it, 'link'),
        date: pick(it, 'pubDate'),
        desc: stripHtml(pick(it, 'description')),
        category: cats[0] || '',
        tags: tags
      }));
    });
    if (!posts.length) throw new Error('item 없음');
    return { meta: meta, posts: posts };
  };

  BT.parseRss2Json = function (obj) {
    if (!obj || obj.status !== 'ok' || !obj.feed) throw new Error(obj && obj.message ? obj.message : 'rss2json 응답 이상');
    const f = obj.feed;
    const meta = { title: f.title || '', link: f.link || '', desc: stripHtml(f.description || ''), id: '' };
    const m = (f.link || '').match(/blog\.naver\.com\/([A-Za-z0-9_\-]+)/i);
    if (m) meta.id = m[1];
    const posts = (obj.items || []).map(it => mkPost({
      id: it.guid || it.link || it.title,
      title: it.title,
      link: it.link,
      date: it.pubDate,
      desc: stripHtml(it.description || it.content || ''),
      category: (it.categories && it.categories[0]) || '',
      tags: it.categories || []
    }));
    if (!posts.length) throw new Error('item 없음');
    return { meta: meta, posts: posts };
  };

  /* ───────────── 수집 파이프라인 ───────────── */
  function withTimeout(promise, ms) {
    return new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('timeout')), ms);
      promise.then(v => { clearTimeout(t); res(v); }, e => { clearTimeout(t); rej(e); });
    });
  }
  async function tryFetch(url, ms) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms || 9000);
    try {
      const r = await fetch(url, { signal: ctl.signal, mode: 'cors', cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.text();
    } finally { clearTimeout(timer); }
  }

  const XML_SOURCES = [
    { name: '직접', kind: 'xml', url: u => u },
    { name: 'allorigins', kind: 'xml', url: u => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u) },
    { name: 'codetabs', kind: 'xml', url: u => 'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(u) }
  ];
  const JSON_SOURCE = { name: 'rss2json', kind: 'rss2json', url: u => 'https://api.rss2json.com/v1/api.json?rss_url=' + encodeURIComponent(u) + '&count=50' };

  // 기본 Worker (Cloudflare Workers · todaylog-api). 설정에서 'off'면 공개 프록시로 폴백합니다.
  BT.DEFAULT_WORKER_URL = 'https://todaylog-api.1029z.workers.dev';
  BT.workerUrl = function () {
    const saved = (localStorage.getItem('bt.workerUrl') || '').trim();
    if (saved === 'off') return '';
    return (saved || BT.DEFAULT_WORKER_URL).replace(/\/+$/, '');
  };

  BT.fetchFeed = async function (id, opts) {
    opts = opts || {};
    const worker = BT.workerUrl();
    const cached = opts.noCache ? null : cacheGet(id);
    if (cached && cached.posts && cached.posts.length) {
      return { posts: hydrate(cached.posts), meta: cached.meta, source: '캐시(' + (cached.source || '이전 조회') + ')', id: id };
    }
    const url = BT.rssUrl(id);
    const xmlList = XML_SOURCES.slice();
    if (worker) xmlList.unshift({ name: 'Worker', kind: 'xml', url: u => worker + '/rss?url=' + encodeURIComponent(u) });

    const errors = [];
    let xmlHit = null, jsonHit = null;

    const attempt = async (s) => {
      try {
        const body = await withTimeout(tryFetch(s.url(url), 9000), 11000);
        let parsed;
        if (s.kind === 'rss2json') {
          let j; try { j = JSON.parse(body); } catch (e) { throw new Error('JSON 아님'); }
          parsed = BT.parseRss2Json(j);
        } else {
          if (/^\s*\{/.test(body)) {
            try { parsed = BT.parseRss2Json(JSON.parse(body)); } catch (e) { throw new Error('XML 아님'); }
          } else {
            parsed = BT.parseRssXml(body);
          }
        }
        if (!parsed.posts.length) throw new Error('글 0건');
        if (!parsed.meta.id) parsed.meta.id = id;
        return { source: s.name, parsed: parsed, kind: s.kind };
      } catch (e) {
        errors.push(s.name + ': ' + ((e && e.message) || '실패'));
        if (opts.onProgress && !xmlHit && !jsonHit) opts.onProgress(s.name, errors);
        return null;
      }
    };

    let pendingXml = xmlList.length;
    const xmlTasks = xmlList.map(s => attempt(s).then(r => {
      pendingXml--;
      if (r && r.kind === 'xml' && !xmlHit) xmlHit = r;
      return r;
    }));
    const jsonTask = attempt(JSON_SOURCE).then(r => { if (r) jsonHit = r; return r; });

    await new Promise(resolve => {
      let left = xmlList.length;
      xmlTasks.forEach(p => p.then(() => { left--; if (xmlHit || left === 0) resolve(); }));
      jsonTask.then(() => { if (left === 0) resolve(); });
    });

    let win = xmlHit;
    if (!win) { await jsonTask; win = jsonHit; }
    if (!win) {
      const err = new Error('RSS를 가져오지 못했습니다.');
      err.detail = errors;
      throw err;
    }
    cacheSet(id, { posts: win.parsed.posts, meta: win.parsed.meta, source: win.source });
    return { posts: hydrate(win.parsed.posts), meta: win.parsed.meta, source: win.source, id: id };
  };

  function hydrate(posts) {
    return posts.map(p => Object.assign({}, p, { date: p.date ? new Date(p.date).toISOString() : null }));
  }

  /* ───────────── 한국어 토큰화 ───────────── */
  const STOP = new Set(('그리고 하지만 그래서 그러나 또한 이거 저거 그것 이것 우리 여러분 정말 너무 매우 조금 아주 많은 있는 없는 한다 했다 합니다 입니다 이다 경우 때문 때 더 잘 안 못 약 개 곳 명 원 년 월 일 시 분 초 등 및 위해 대한 통해 위해선 이란 이라는 라는 이라 그냥 다만 즉 또 왜냐하면 이제 지금 오늘 어제 내일 블로그 글 포스팅 기록 안녕하세요 반갑습니다 생각 합니다 같아요 같습니다 것이 수 등등 정도 반면 특히 가장 최근 바로 여기 저기 어떤 어떻게 무엇 누구 언제 어디 만원 억원 개월 시간 퍼센트 프로 년도 네이버 댓글 구독 공유 스크랩 정보 정리 내용 관련 소개 있어요 없어요 있습니다 없습니다 요즘 먼저 없음 보기 제일 하나 한눈 좋아요 그런 이런 저런 사람들 정도로').split(/\s+/));

  BT.tokens = function (text) {
    const out = [];
    const cleaned = String(text || '')
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/g, ' ');
    const matches = cleaned.match(/[가-힣]{2,10}|[A-Za-z]{3,20}/g) || [];
    for (let t of matches) {
      t = t.replace(/(으로|에서|에게|부터|까지|보다|처럼|라고|이라는|이라|이며|하고|한테|께서|이다)$/u, '');
      t = t.replace(/(은|는|이|가|을|를|의|에|와|과|도|만|로|써|서)$/u, '');
      if (t.length < 2) continue;
      if (STOP.has(t)) continue;
      if (/^\d+$/.test(t)) continue;
      if (/^(년|월|일|개|곳|명|원|때|수|것|등)$/.test(t)) continue;
      out.push(t);
    }
    return out;
  };

  const INTENT = ['방법', '정리', '총정리', '순위', '비교', '후기', '이유', '차이', '얼마', '추천', '체크', '가이드', '기준', '조건', '신청', '계산', '정답', '원인', '해결', '준비', '일정', '자격', '주의', '장단점', 'vs', 'VS', '어떻게', '무엇', '왜'];
  const POWER = ['최초', '역대', '완벽', '충격', '논란', '결국', '진짜', '실화', '주의', '필독', '긴급', '공개', '뜻밖', '반전'];
  const SEP = /[｜|·•/:\-–—]/;
  const YEAR = /(19|20)\d{2}/;
  const NUM = /\d/;

  /* ───────────── 축 만들기 ───────────── */
  const W_AXES = { rhythm: 0.20, structure: 0.22, consistency: 0.15, intent: 0.17, tagging: 0.12, depth: 0.14 };
  BT.W_AXES = W_AXES;

  function axis(key, name, items, note, fix) {
    const score = clamp(round(items.reduce((a, it) => a + it.got, 0)), 0, 100);
    return { key: key, name: name, score: score, items: items, note: note, fix: fix };
  }
  function item(got, max, text, detail) {
    const g = clamp(round(got), 0, max);
    return { got: g, max: max, text: text, detail: detail || '', lost: max - g };
  }
  // 축에서 가장 크게 잃은 항목 / 가장 잘한 항목
  function worstItem(ax) {
    return ax.items.slice().sort((a, b) => b.lost - a.lost)[0];
  }
  function bestItem(ax) {
    return ax.items.slice().sort((a, b) => (b.got / b.max) - (a.got / a.max))[0];
  }
  BT.worstItem = worstItem;
  BT.bestItem = bestItem;

  /* ───────────── 분석 ───────────── */
  BT.analyze = function (feed) {
    const posts = (feed.posts || []).slice().sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
    const n = posts.length;
    const now = Date.now();
    const dates = posts.map(p => p.date ? new Date(p.date) : null).filter(Boolean);
    const latest = dates.length ? Math.max.apply(null, dates.map(d => d.getTime())) : now;
    const earliest = dates.length ? Math.min.apply(null, dates.map(d => d.getTime())) : now;
    const spanDays = Math.max(1, Math.round((latest - earliest) / 86400000) + 1);
    const perWeek = n / Math.max(spanDays / 7, 1);

    const byDay = {};
    posts.forEach(p => { if (!p.date) return; const k = BT.ymdKst(p.date); byDay[k] = (byDay[k] || 0) + 1; });
    const activeDays = Object.keys(byDay).length;
    const concurrency = activeDays / spanDays;

    // 히트맵: 최근 12주(84일), 월요일 시작
    const kstNow = BT.kst(now);
    const today = new Date(Date.UTC(kstNow.getUTCFullYear(), kstNow.getUTCMonth(), kstNow.getUTCDate()));
    const dowRaw = (today.getUTCDay() + 6) % 7; // 월=0
    const endOfWeek = new Date(today.getTime() + (6 - dowRaw) * 86400000);
    const startGrid = new Date(endOfWeek.getTime() - (12 * 7 - 1) * 86400000);
    const heat = [];
    for (let i = 0; i < 84; i++) {
      const d = new Date(startGrid.getTime() + i * 86400000);
      const k = d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
      heat.push({ date: k, day: d, count: byDay[k] || 0, future: d.getTime() > today.getTime() });
    }
    // 연속 발행일 (최근부터)
    let streak = 0;
    for (let i = 0; i < 60; i++) {
      const d = new Date(Date.now() - i * 86400000 + KST);
      const k = d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
      if (byDay[k]) streak++; else if (i > 0) break;
    }

    // 카테고리
    const catCount = {};
    posts.forEach(p => { if (p.category) catCount[p.category] = (catCount[p.category] || 0) + 1; });
    const cats = Object.keys(catCount).sort((a, b) => catCount[b] - catCount[a]);
    const topCatShare = n ? (catCount[cats[0]] || 0) / n : 0;

    // 제목 신호
    let hasNum = 0, hasYear = 0, hasSep = 0, hasIntent = 0, lenSum = 0, hasPower = 0;
    posts.forEach(p => {
      const t = p.title || '';
      if (NUM.test(t)) hasNum++;
      if (YEAR.test(t)) hasYear++;
      if (SEP.test(t)) hasSep++;
      if (INTENT.some(k => t.includes(k)) || /\?$/.test(t.trim())) hasIntent++;
      if (POWER.some(k => t.includes(k))) hasPower++;
      lenSum += t.length;
    });
    const pct = v => n ? Math.round((v / n) * 100) : 0;
    const titleStats = {
      n: n, num: pct(hasNum), year: pct(hasYear), sep: pct(hasSep), intent: pct(hasIntent), power: pct(hasPower),
      avgLen: n ? Math.round(lenSum / n) : 0
    };

    // 태그
    const tagSet = new Set();
    let tagSum = 0, tagged = 0;
    posts.forEach(p => { if (p.tags && p.tags.length) { tagged++; p.tags.forEach(t => tagSet.add(t)); tagSum += p.tags.length; } });
    const tagStats = { total: tagSet.size, perPost: n ? +(tagSum / n).toFixed(1) : 0, taggedPct: pct(tagged), available: (n ? tagSum / n : 0) > 1.2 };

    // 키워드
    const kw = BT.extractKeywords(posts);

    // 콘텐츠 깊이
    const descLens = posts.map(p => (p.desc || '').length).filter(l => l > 0);
    const avgDesc = descLens.length ? Math.round(descLens.reduce((a, b) => a + b, 0) / descLens.length) : 0;
    const longDescPct = n ? Math.round(posts.filter(p => (p.desc || '').length > 300).length / n * 100) : 0;
    const headingRich = n ? posts.filter(p => /(^|\s)(■|▶|◆|●|\d+[.)]\s|#)/.test(p.desc || '')).length / n : 0;

    /* ── 6축: 항목별 가점/감점이 그대로 보이도록 ── */
    const axes = [
      axis('rhythm', '발행 리듬', [
        item(clamp(perWeek * 12, 0, 70), 70,
          '주 ' + perWeek.toFixed(1) + '회 발행',
          perWeek >= 2 ? '정보성 블로그 권장선(주 2회) 이상을 지키고 있습니다.'
            : perWeek >= 1 ? '권장선(주 2회)의 절반 수준입니다. 다음 글까지의 간격이 길어집니다.'
              : '주 1회도 못 미칩니다. 검색 로봇이 블로그를 다시 찾는 주기가 길어집니다.'),
        item(clamp(concurrency * 45, 0, 30), 30,
          spanDays + '일 중 ' + activeDays + '일에 발행(' + Math.round(concurrency * 100) + '%)',
          activeDays <= 1 ? '한 날에 몰아 올린 흔적이 큽니다.' : '발행한 날과 쉰 날이 섞여 있습니다.')
      ], '주 ' + perWeek.toFixed(1) + '회 · ' + activeDays + '일 발행/' + spanDays + '일',
        perWeek < 2
          ? '주 2회(예: 화·금) 같은 고정 요일을 정해 올리세요. 최근 22편이 6주 안에 쌓이면 발행 리듬 점수가 60점대까지 오릅니다.'
          : '지금 주기(주 ' + perWeek.toFixed(1) + '회)를 유지하고, 요일을 흔들지 않는 편이 좋습니다.'),

      axis('structure', '제목 구조', [
        item(clamp(titleStats.num * 0.28, 0, 28), 28,
          '제목에 숫자 ' + titleStats.num + '%',
          titleStats.num >= 75 ? '수치가 고루 들어가 목록에서 눈에 잘 띕니다.' : '숫자가 있는 제목이 클릭률에서 유리합니다(권장 75% 이상).'),
        item(clamp(titleStats.year * 0.20, 0, 20), 20,
          '연도 표기 ' + titleStats.year + '%',
          titleStats.year >= 70 ? '최신 정보라는 신호가 충분합니다.' : '“2026” 같은 연도가 들어가면 최신성 신호가 생깁니다.'),
        item(clamp(titleStats.sep * 0.16, 0, 16), 16,
          '구분자(｜·:) 사용 ' + titleStats.sep + '%',
          titleStats.sep >= 70 ? '주제와 핵심이 한눈에 나뉩니다.' : '구분자가 없으면 검색어 매칭이 흐려집니다.'),
        item(clamp(titleStats.intent * 0.22, 0, 22), 22,
          '탐색 단어 포함 ' + titleStats.intent + '%',
          titleStats.intent >= 80 ? '검색 의도 단어가 거의 모든 글에 들어가 있습니다.' : '탐색 단어가 80%를 넘어야 검색 유입형 제목이 됩니다.'),
        item(titleStats.avgLen >= 18 && titleStats.avgLen <= 45 ? 14 : titleStats.avgLen > 45 ? 4 : 6, 14,
          '평균 제목 ' + titleStats.avgLen + '자',
          titleStats.avgLen > 45 ? '45자를 넘으면 모바일 목록에서 뒤쪽이 잘립니다.' : titleStats.avgLen < 18 ? '18자보다 짧아 검색어를 담기 어렵습니다.' : '18~45자 구간으로 적정합니다.')
      ], '평균 ' + titleStats.avgLen + '자 · 숫자 ' + titleStats.num + '%',
        titleStats.avgLen > 45
          ? '제목을 40자 안쪽으로 줄이고, 잘라도 뜻이 통하도록 “주제｜핵심 숫자” 구조로 다시 쓰세요.'
          : titleStats.intent < 50
            ? '제목 끝에 “정리·비교·방법·얼마” 같은 탐색 단어를 붙이면 검색 유입 제목이 됩니다.'
            : '제목에 숫자와 연도를 함께 넣는 비율을 70%까지 올려 보세요.'),

      axis('consistency', '주제 일관성', [
        item(clamp(topCatShare * 70, 0, 70), 70,
          cats[0] ? '최다 카테고리 “' + cats[0] + '” ' + Math.round(topCatShare * 100) + '%' : '카테고리 정보 없음',
          topCatShare >= 0.6 ? '한 주제에 집중돼 있어 블로그 성격이 분명합니다.' : '주제가 여러 갈래로 흩어져 있습니다.'),
        item(clamp(kw.overlap * 30, 0, 30), 30,
          '키워드 연결 ' + kw.links.length + '쌍',
          kw.links.length >= 20 ? '키워드들이 서로 촘촘하게 이어져 주제 응집력이 높습니다.' : '키워드 사이 연결이 적어 주제 축이 약합니다.')
      ], cats[0] ? '최다 카테고리 ' + Math.round(topCatShare * 100) + '%' : '카테고리 정보 없음',
        '잘 먹히는 주제 2~3개를 축으로 삼고, 그 밖의 글은 카테고리를 따로 나눠 섞이지 않게 하세요.'),

      axis('intent', '검색 의도', [
        item(clamp(titleStats.intent * 0.62, 0, 62), 62, '탐색 단어 ' + titleStats.intent + '%',
          titleStats.intent >= 80 ? '검색으로 들어오는 글의 비중이 높습니다.' : '탐색 단어가 80% 이상이어야 검색 유입이 꾸준합니다.'),
        item(clamp(titleStats.num * 0.24, 0, 24), 24, '숫자 ' + titleStats.num + '%',
          titleStats.num >= 75 ? '수치가 들어간 제목이 대부분입니다.' : '수치가 들어간 제목은 검색 결과에서 클릭이 늘어납니다.'),
        item(clamp(titleStats.year * 0.14, 0, 14), 14, '연도 ' + titleStats.year + '%',
          titleStats.year >= 70 ? '연도가 고루 들어가 있습니다.' : '연도는 최신성 판단에 쓰입니다.')
      ], '탐색형 제목 ' + titleStats.intent + '%',
        '제목을 “무엇이 궁금한지” 형태로 바꾸세요. 예: “연봉 순위” → “2026 대기업 연봉 순위, 얼마일까?”'),

      tagStats.available
        ? axis('tagging', '태그·카테고리', [
          item(tagStats.perPost >= 5 && tagStats.perPost <= 14 ? 45 : tagStats.perPost > 14 ? 34 : tagStats.perPost >= 3 ? 30 : 14, 45,
            '글당 태그 ' + tagStats.perPost + '개',
            tagStats.perPost >= 5 ? '권장 범위(5~10개) 안입니다.' : '태그가 적어 주제 신호가 약합니다.'),
          item(clamp(tagStats.total * 0.55, 0, 25), 25, '태그 ' + tagStats.total + '종', '태그 종류가 많을수록 주제 지도가 넓어집니다.'),
          item(clamp(tagStats.taggedPct * 0.25, 0, 25), 25, '태그 있는 글 ' + tagStats.taggedPct + '%', '태그를 빠뜨린 글이 있으면 주제 신호가 끊깁니다.')
        ], '태그 ' + tagStats.total + '종 · 글당 ' + tagStats.perPost + '개',
          '글마다 태그 5~10개를 같은 세트로 붙이세요. 상위 노출 글의 태그를 복사해 쓰는 게 가장 빠릅니다.')
        : axis('tagging', '태그·카테고리', [
          item(36, 36, '카테고리 ' + cats.length + '개', '이 경로에서는 네이버 태그를 읽지 못해 카테고리로 대체했습니다.'),
          item(clamp(cats.length * 7, 0, 24), 24, '카테고리 분류 폭', '카테고리가 세분화돼 있으면 주제 신호가 살아납니다.'),
          item(clamp(topCatShare * 28, 0, 28), 28, '최다 카테고리 집중도 ' + Math.round(topCatShare * 100) + '%', '한 카테고리에 글을 모으면 주제가 분명해집니다.'),
          item(clamp(tagStats.taggedPct * 0.12, 0, 12), 12, '분류된 글 ' + tagStats.taggedPct + '%', '카테고리를 비워 둔 글이 있으면 분류가 흐려집니다.')
        ], '태그 미수집 · 카테고리 ' + cats.length + '개로 대체',
          'RSS 원문을 직접 붙여넣으면 태그까지 정확히 채점합니다. 글마다 태그 5~10개를 붙이는 습관을 들이세요.'),

      axis('depth', '콘텐츠 깊이', [
        item(clamp(avgDesc / 6.5, 0, 56), 56, '요약 평균 ' + avgDesc + '자',
          avgDesc >= 300 ? 'RSS 요약만으로도 내용이 읽힙니다.' : '요약이 짧아 본문 구조를 가늠하기 어렵습니다.'),
        item(clamp(longDescPct * 0.34, 0, 34), 34, '요약 300자 이상 ' + longDescPct + '%', '300자 이상 글이 많을수록 본문이 두툼합니다.'),
        item(clamp(headingRich * 10, 0, 10), 10, '소제목·기호 사용 ' + Math.round(headingRich * 100) + '%', '소제목이 있으면 모바일에서 읽기 편합니다.')
      ], '요약 평균 ' + avgDesc + '자',
        '첫 문단에 결론을 쓰고 ■ 소제목으로 3~4개 구간을 나누세요. 본문 1,200자 이상이 검색 노출에 유리합니다.')
    ];

    const total = clamp(round(axes.reduce((a, x) => a + x.score * W_AXES[x.key], 0)), 0, 100);
    const grade = total >= 85 ? 'S' : total >= 72 ? 'A' : total >= 58 ? 'B' : total >= 44 ? 'C' : 'D';

    // 글별 제목 점수
    const kws = kw.top.slice(0, 8).map(k => k.word);
    const scored = posts.map(p => {
      const s = BT.titleScore(p.title, kws);
      return { post: p, score: s.score, reasons: s.reasons, badges: BT.titleBrief(p.title, kws) };
    }).sort((a, b) => b.score - a.score);

    const golden = BT.goldenTime(posts);

    const out = {
      id: feed.id || (feed.meta && feed.meta.id) || '',
      meta: feed.meta || {},
      source: feed.source || '',
      posts: posts,
      count: n,
      spanDays: spanDays,
      perWeek: +perWeek.toFixed(1),
      activeDays: activeDays,
      concurrency: +concurrency.toFixed(2),
      streak: streak,
      latest: latest,
      earliest: earliest,
      byDay: byDay,
      heat: heat,
      cats: cats,
      catCount: catCount,
      topCatShare: topCatShare,
      titleStats: titleStats,
      tagStats: tagStats,
      avgDesc: avgDesc,
      longDescPct: longDescPct,
      keywords: kw,
      axes: axes,
      total: total,
      grade: grade,
      scored: scored,
      golden: golden
    };
    out.diag = BT.diagnose(out);
    return out;
  };

  /* ───────────── 골든타임(요일·시간대) ───────────── */
  BT.goldenTime = function (posts) {
    const DOW = ['일', '월', '화', '수', '목', '금', '토'];
    const ORDER = [1, 2, 3, 4, 5, 6, 0]; // 월~일
    const SLOTS = [
      { key: 'dawn', name: '새벽', range: '00–06시', from: 0, to: 6 },
      { key: 'morning', name: '오전', range: '06–12시', from: 6, to: 12 },
      { key: 'afternoon', name: '오후', range: '12–18시', from: 12, to: 18 },
      { key: 'evening', name: '저녁', range: '18–24시', from: 18, to: 24 }
    ];
    const dow = {};
    ORDER.forEach(d => { dow[d] = 0; });
    const slots = {}; SLOTS.forEach(s => { slots[s.key] = 0; });
    const hours = new Array(24).fill(0);
    const combo = {};
    let timed = 0;
    (posts || []).forEach(p => {
      if (!p.date) return;
      const d = BT.kst(p.date);
      const dw = d.getUTCDay(), h = d.getUTCHours();
      timed++;
      dow[dw] = (dow[dw] || 0) + 1;
      hours[h]++;
      const s = SLOTS.find(x => h >= x.from && h < x.to);
      if (s) { slots[s.key]++; combo[dw + ':' + s.key] = (combo[dw + ':' + s.key] || 0) + 1; }
    });
    const dowList = ORDER.map(d => ({ day: d, label: DOW[d], n: dow[d] || 0 }));
    const slotList = SLOTS.map(s => ({ key: s.key, name: s.name, range: s.range, n: slots[s.key] || 0 }));
    let best = null;
    Object.keys(combo).forEach(k => {
      const parts = k.split(':');
      const dw = Number(parts[0]);
      const sl = SLOTS.find(x => x.key === parts[1]);
      if (!best || combo[k] > best.n) best = { day: dw, label: DOW[dw], slot: sl.name, range: sl.range, n: combo[k] };
    });
    const bestDow = dowList.slice().sort((a, b) => b.n - a.n)[0] || null;
    const bestSlot = slotList.slice().sort((a, b) => b.n - a.n)[0] || null;
    let topHour = -1, topHourN = 0;
    hours.forEach((v, h) => { if (v > topHourN) { topHourN = v; topHour = h; } });
    const enough = timed >= 6;
    let note;
    if (!timed) note = '이 RSS에는 발행 시각이 없어 요일·시간대를 계산하지 못했습니다.';
    else if (!enough) note = '발행 시각이 있는 글이 ' + timed + '편뿐이라 참고용입니다. 글이 쌓이면 정확해집니다.';
    else if (best && best.n >= 3) note = best.label + '요일 ' + best.slot + '(' + best.range + ')에 ' + best.n + '편 — 가장 꾸준한 발행 시간대입니다.';
    else note = '발행 시간대가 고르게 흩어져 있습니다. 요일·시간을 하나로 고정하면 단골 독자가 붙습니다.';
    return {
      timed: timed, enough: enough, dow: dowList, slots: slotList, hours: hours,
      best: best, bestDow: bestDow, bestSlot: bestSlot,
      topHour: topHour >= 0 ? topHour : null, topHourN: topHourN, note: note
    };
  };

  /* ───────────── 종합 진단 코멘트 ───────────── */
  BT.diagnose = function (a) {
    const axes = a.axes;
    const losses = axes.map(x => ({ ax: x, loss: (100 - x.score) * W_AXES[x.key] })).sort((p, q) => q.loss - p.loss);
    const wins = axes.slice().sort((p, q) => q.score - p.score);

    const weakPhrase = {
      rhythm: () => a.perWeek >= 2
        ? '주 ' + a.perWeek.toFixed(1) + '회 올리지만 ' + a.spanDays + '일 중 ' + a.activeDays + '일에만 발행해 리듬이 고르지 않습니다'
        : '주 ' + a.perWeek.toFixed(1) + '회로 권장(주 2회)보다 뜸합니다',
      structure: () => a.titleStats.avgLen > 45
        ? '평균 제목이 ' + a.titleStats.avgLen + '자로 길어 목록에서 뒷부분이 잘립니다'
        : a.titleStats.avgLen < 18
          ? '평균 제목이 ' + a.titleStats.avgLen + '자로 짧아 핵심 검색어를 담기 어렵습니다'
          : '탐색 단어 ' + a.titleStats.intent + '%·구분자 ' + a.titleStats.sep + '%로 제목 신호가 아직 약합니다',
      consistency: () => a.cats[0] ? '최다 카테고리 비중이 ' + Math.round(a.topCatShare * 100) + '%로 주제가 흩어져 있습니다' : '카테고리 정보가 없어 주제 축이 보이지 않습니다',
      intent: () => '탐색 단어가 ' + a.titleStats.intent + '% — 모든 글에 “정리·비교·얼마” 같은 검색 단어를 넣으면 더 올라갑니다',
      tagging: () => a.tagStats.available ? '글당 태그가 ' + a.tagStats.perPost + '개로 적습니다' : '태그를 읽지 못해 카테고리 ' + a.cats.length + '개로 대신 재고 있습니다',
      depth: () => 'RSS 요약 평균이 ' + a.avgDesc + '자로 짧아 본문이 얇게 보입니다'
    };
    const goodPhrase = {
      rhythm: () => '주 ' + a.perWeek.toFixed(1) + '회 발행으로 ' + a.activeDays + '일에 걸쳐 꾸준히 쌓였습니다',
      structure: () => '제목에 숫자 ' + a.titleStats.num + '%, 연도 ' + a.titleStats.year + '% — 검색 목록에서 눈에 잘 띕니다',
      consistency: () => a.cats[0] ? '최다 카테고리 “' + a.cats[0] + '”가 ' + Math.round(a.topCatShare * 100) + '%로 주제가 흔들리지 않습니다' : '카테고리 ' + a.cats.length + '개로 글을 나눠 두었습니다',
      intent: () => '제목 ' + a.titleStats.intent + '%가 탐색 단어를 포함해 검색 유입에 유리합니다',
      tagging: () => a.tagStats.available ? '태그 ' + a.tagStats.total + '종·글당 ' + a.tagStats.perPost + '개로 주제 신호가 촘촘합니다' : '카테고리를 ' + a.cats.length + '개로 나눠 주제 축을 만들었습니다',
      depth: () => '요약 평균 ' + a.avgDesc + '자로 RSS만 봐도 내용이 읽힙니다'
    };

    const top = losses.slice(0, 2).map(o => ({
      name: o.ax.name, key: o.ax.key, score: o.ax.score, loss: Math.round(o.loss),
      text: weakPhrase[o.ax.key] ? weakPhrase[o.ax.key]() : o.ax.note,
      fix: o.ax.fix
    }));
    const good = wins.slice(0, 2).map(o => ({
      name: o.name, key: o.key, score: o.score,
      text: goodPhrase[o.key] ? goodPhrase[o.key]() : o.note
    }));
    const headline = a.total >= 72
      ? '지금 구조는 상위 노출을 노릴 만한 상태입니다. 아래 두 곳만 다듬으면 점수가 더 오릅니다.'
      : a.total >= 58
        ? '기본기는 갖췄지만 격차가 벌어지는 지점이 분명합니다. 아래 두 가지부터 손보세요.'
        : '지금은 노출이 어려운 구조입니다. 처방 순서대로 하나씩만 바꿔도 다음 진단에서 달라집니다.';
    return { top: top, good: good, headline: headline };
  };

  /* ───────────── 키워드 추출 ───────────── */
  BT.extractKeywords = function (posts, limit) {
    limit = limit || 42;
    const stat = {};
    const bags = [];
    const addTo = (word, pts, bag) => {
      if (!word) return;
      const o = stat[word] || (stat[word] = { word: word, score: 0, docs: 0, title: 0, prefix: 0, tag: 0 });
      o.score += pts;
      bag.add(word);
    };
    posts.forEach(p => {
      const bag = new Set();
      BT.tokens(p.title).forEach(t => addTo(t, 3, bag));
      (p.tags || []).forEach(t => BT.tokens(t).forEach(wd => addTo(wd, 1.8, bag)));
      BT.tokens(p.category || '').forEach(t => addTo(t, 1.4, bag));
      BT.tokens((p.desc || '').slice(0, 400)).forEach(t => addTo(t, 1, bag));
      bags.push(bag);
    });

    const arr = Object.keys(stat).map(k => stat[k])
      .sort((a, b) => b.score - a.score).slice(0, 140);

    posts.forEach((p, i) => {
      const bag = bags[i];
      const head = (p.title || '').slice(0, 14);
      const titleToks = new Set(BT.tokens(p.title));
      const tagToks = new Set((p.tags || []).reduce((acc, t) => acc.concat(BT.tokens(t)), []));
      arr.forEach(o => {
        if (bag.has(o.word)) o.docs++;
        if (titleToks.has(o.word)) o.title++;
        if (head.includes(o.word)) o.prefix++;
        if (tagToks.has(o.word)) o.tag++;
      });
    });

    let top = arr.filter(o => o.score >= 3 && o.word.length >= 2 && o.docs >= 2).slice(0, limit);
    if (top.length < 8) top = arr.filter(o => o.score >= 2 && o.word.length >= 2).slice(0, limit);
    top.forEach(o => { if (!o.docs) o.docs = 1; });

    const nodes = top.slice(0, 28);
    const links = [];
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        let co = 0;
        bags.forEach(b => { if (b.has(nodes[i].word) && b.has(nodes[j].word)) co++; });
        if (co >= 2) links.push({ a: i, b: j, w: co });
      }
    }
    links.sort((a, b) => b.w - a.w);
    const overlap = Math.min(1, links.length / 30);

    return { top: top, all: top, links: links.slice(0, 70), overlap: overlap };
  };

  /* ───────────── 제목 점수 ───────────── */
  BT.titleScore = function (title, keywords) {
    title = String(title || '').trim();
    keywords = (keywords || []).filter(Boolean);
    const reasons = [];
    let s = 0;
    const L = title.length;
    if (!L) return { score: 0, reasons: [{ ok: false, text: '제목이 비어 있음' }] };

    if (L >= 18 && L <= 42) { s += 20; reasons.push({ ok: true, text: '길이 ' + L + '자 — 검색결과에서 잘리지 않는 구간' }); }
    else if (L < 18) { s += 10; reasons.push({ ok: false, text: '길이 ' + L + '자 — 18~42자로 늘리면 유리' }); }
    else { s += 6; reasons.push({ ok: false, text: '길이 ' + L + '자 — 42자 초과분은 목록에서 잘림' }); }

    const hit = keywords.find(k => title.includes(k));
    const headHit = keywords.find(k => title.slice(0, 16).includes(k));
    if (headHit) { s += 18; reasons.push({ ok: true, text: '핵심 키워드 “' + headHit + '” 앞배치' }); }
    else if (hit) { s += 11; reasons.push({ ok: false, text: '키워드 “' + hit + '”가 뒤쪽 — 앞 16자로 이동 권장' }); }
    else if (keywords.length) { s += 2; reasons.push({ ok: false, text: '목표 키워드가 제목에 없음' }); }

    if (NUM.test(title)) { s += 13; reasons.push({ ok: true, text: '숫자 포함 — 클릭률 상승 신호' }); }
    else reasons.push({ ok: false, text: '숫자 없음 — “3가지·2026” 같은 수치 추가' });

    if (YEAR.test(title)) { s += 11; reasons.push({ ok: true, text: '연도 포함 — 최신성 신호' }); }
    else reasons.push({ ok: false, text: '연도 없음 — 최신 정보임을 표시' });

    if (SEP.test(title)) { s += 9; reasons.push({ ok: true, text: '구분자(｜·:) 사용 — 정보 구조 명확' }); }
    else reasons.push({ ok: false, text: '구분자 없음 — “주제｜핵심” 형태 권장' });

    if (INTENT.some(k => title.includes(k)) || /\?/.test(title)) { s += 14; reasons.push({ ok: true, text: '탐색 의도 단어 포함 — 검색 유입형' }); }
    else reasons.push({ ok: false, text: '탐색 의도 단어 없음 — 방법·순위·비교·얼마 등 추가' });

    if (POWER.some(k => title.includes(k))) { s += 5; reasons.push({ ok: true, text: '후킹 단어 포함' }); }
    if (/[!]{2,}|[ㅋ]{3,}|[ㅎ]{3,}/.test(title)) { s -= 8; reasons.push({ ok: false, text: '느낌표·자모 반복 — 신뢰도 하락' }); }

    return { score: clamp(round(s), 0, 100), reasons: reasons };
  };

  // 글 목록용 짧은 근거 배지
  BT.titleBrief = function (title, keywords) {
    title = String(title || '').trim();
    const L = title.length;
    const b = [];
    b.push(L >= 18 && L <= 42 ? { ok: true, t: '길이 ' + L + '자' } : { ok: false, t: L + '자 · ' + (L < 18 ? '짧음' : '길다') });
    const kws = (keywords || []).filter(Boolean);
    const head = kws.find(k => title.slice(0, 16).includes(k));
    const hit = kws.find(k => title.includes(k));
    if (head) b.push({ ok: true, t: '키워드 앞배치' });
    else if (hit) b.push({ ok: false, t: '키워드 뒤쪽' });
    if (NUM.test(title)) b.push({ ok: true, t: '숫자' }); else b.push({ ok: false, t: '숫자 없음' });
    if (YEAR.test(title)) b.push({ ok: true, t: '연도' }); else b.push({ ok: false, t: '연도 없음' });
    if (SEP.test(title)) b.push({ ok: true, t: '구분자' }); else b.push({ ok: false, t: '구분자 없음' });
    if (INTENT.some(k => title.includes(k)) || /\?/.test(title)) b.push({ ok: true, t: '탐색어' });
    else b.push({ ok: false, t: '탐색어 없음' });
    return b;
  };

  /* ───────────── 원고 스캔 ───────────── */
  const HYPE = ['최고', '최강', '최저가', '100%', '완벽', '무조건', '유일', '전무', '대박', '역대급', '국내 최초', '세계 최초', '확실', '보장', '부작용 없음', '만능', '완치', '1위 보장', '전액 환불', '원금 보장'];
  const SPAM = ['클릭', '지금 바로 확인', '여기서 확인', '선착순', '마감 임박', '카톡', '텔레그램', '오픈채팅'];

  BT.scanManuscript = function (title, keywordRaw, body) {
    title = String(title || '').trim();
    body = String(body || '');
    const kws = BT.tokens(keywordRaw).concat(String(keywordRaw || '').split(/[,\s]+/).map(s => s.trim()).filter(s => s.length >= 2 && !/^\d+$/.test(s)));
    const keywords = Array.from(new Set(kws)).filter(k => k.length >= 2).slice(0, 8);

    const chars = body.replace(/\s/g, '').length;
    const lines = body.split(/\n+/).map(s => s.trim()).filter(Boolean);
    const paras = body.split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);
    const paraCount = paras.length || (body.trim() ? 1 : 0);
    const sentences = body.split(/[.!?。！？\n]+/).map(s => s.trim()).filter(s => s.length > 1);
    const avgPara = paraCount ? Math.round(chars / paraCount) : 0;
    const avgSentence = sentences.length ? Math.round(chars / sentences.length) : 0;
    const links = (body.match(/https?:\/\//g) || []).length;
    const imgs = (body.match(/<img|!\[|\]\(http/g) || []).length;
    const headings = lines.filter(l => /^(■|▶|◆|●|\d+[.)]\s|\[|#)/.test(l)).length;

    const kwHits = {};
    keywords.forEach(k => {
      const re = new RegExp(k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
      kwHits[k] = (body.match(re) || []).length + (title.includes(k) ? 1 : 0);
    });
    const totalKwHits = Object.values(kwHits).reduce((a, b) => a + b, 0);
    const density = chars ? +(totalKwHits / (chars / 100)).toFixed(2) : 0;

    const sentCount = {};
    sentences.forEach(s => { const k = s.replace(/\s+/g, ' ').slice(0, 24); if (k.length > 8) sentCount[k] = (sentCount[k] || 0) + 1; });
    const repeats = Object.values(sentCount).filter(v => v >= 3).length;

    const hypeHits = HYPE.filter(wd => body.includes(wd) || title.includes(wd));
    const spamHits = SPAM.filter(wd => body.includes(wd) || title.includes(wd));
    const extLinks = links;

    const ts = BT.titleScore(title, keywords);
    const titleScore = ts.score;

    let bodyScore = 0;
    if (chars >= 1200) bodyScore += 26; else if (chars >= 800) bodyScore += 21; else if (chars >= 400) bodyScore += 13; else if (chars >= 150) bodyScore += 7;
    if (paraCount >= 5) bodyScore += 16; else if (paraCount >= 3) bodyScore += 11; else if (paraCount >= 2) bodyScore += 6;
    if (avgPara > 0 && avgPara <= 320) bodyScore += 14; else if (avgPara <= 480) bodyScore += 8;
    if (headings >= 2) bodyScore += 12; else if (headings === 1) bodyScore += 7;
    if (imgs >= 2) bodyScore += 10; else if (imgs === 1) bodyScore += 5;
    if (totalKwHits >= 3) bodyScore += 12; else if (totalKwHits >= 1) bodyScore += 6;
    if (density > 0 && density <= 3) bodyScore += 10; else if (density <= 5) bodyScore += 4;
    bodyScore = clamp(bodyScore, 0, 100);

    let riskPenalty = 0;
    riskPenalty += clamp(repeats * 6, 0, 18);
    riskPenalty += clamp(hypeHits.length * 2.5, 0, 15);
    if (extLinks > 6) riskPenalty += 14; else if (extLinks > 3) riskPenalty += 7;
    if (density > 6) riskPenalty += 12; else if (density > 4.5) riskPenalty += 6;
    if (spamHits.length) riskPenalty += 5;
    if (avgPara > 520) riskPenalty += 4;
    if (title.length > 60) riskPenalty += 4;

    const total = clamp(round(titleScore * 0.45 + bodyScore * 0.42 + (100 - clamp(riskPenalty * 2.2, 0, 100)) * 0.13), 0, 100);
    const grade = total >= 85 ? 'S' : total >= 72 ? 'A' : total >= 58 ? 'B' : total >= 44 ? 'C' : 'D';
    const verdict = total >= 85 ? '발행해도 좋습니다. 구조가 안정적입니다.'
      : total >= 72 ? '한두 곳만 다듬으면 상위 노출을 노릴 만합니다.'
        : total >= 58 ? '기본은 갖췄습니다. 제목·소제목·문단 호흡을 보강하세요.'
          : total >= 44 ? '검색 유입이 약해질 구조입니다. 제목과 첫 문단부터 손보세요.'
            : '이대로 올리면 노출이 어렵습니다. 아래 위험 신호부터 해결하세요.';

    const risks = [];
    if (density > 4.5) risks.push({ lvl: 'danger', t: '키워드 과다 반복', d: '100자당 ' + density + '회 — 네이버가 어뷰징으로 보는 대표 패턴입니다.', fix: '핵심 키워드는 100자당 1~2회, 나머지는 동의어·문장으로 풀어 쓰세요.' });
    else if (density > 3) risks.push({ lvl: 'warn', t: '키워드 밀도 높음', d: '100자당 ' + density + '회 — 아직 허용 범위지만 상단에 몰려 있습니다.', fix: '첫 3문단의 반복을 줄이고 소제목으로 분산하세요.' });
    else if (totalKwHits > 0) risks.push({ lvl: 'ok', t: '키워드 밀도 양호', d: '100자당 ' + density + '회.', fix: '지금 리듬을 유지하세요.' });
    else risks.push({ lvl: 'warn', t: '키워드 미검출', d: '목표 키워드가 본문·제목에서 거의 보이지 않습니다.', fix: '제목과 첫 문단, 소제목 1곳에 자연스럽게 넣으세요.' });

    if (repeats) risks.push({ lvl: 'danger', t: '같은 문장 반복 ' + repeats + '건', d: '동일 문장이 3회 이상 반복 — 복붙·중복 문서로 판정될 수 있습니다.', fix: '반복 문장을 지우거나 표현을 바꿔 한 번만 쓰세요.' });
    if (hypeHits.length) risks.push({ lvl: hypeHits.length >= 3 ? 'danger' : 'warn', t: '과장·단정 표현 ' + hypeHits.length + '건', d: hypeHits.slice(0, 6).join(', ') + ' — 광고·과장 표시 기준에 걸릴 수 있습니다.', fix: '수치·출처로 바꾸고 “보장·100%·최고”는 빼세요.' });
    if (extLinks > 6) risks.push({ lvl: 'danger', t: '외부 링크 ' + extLinks + '개', d: '본문 대비 외부 링크가 과다 — 스팸 판정 위험.', fix: '3개 이하로 줄이고, 출처는 하단에 모아 주세요.' });
    else if (extLinks > 3) risks.push({ lvl: 'warn', t: '외부 링크 ' + extLinks + '개', d: '권장(3개 이하)을 넘었습니다.', fix: '핵심 출처만 남기세요.' });
    if (avgPara > 520) risks.push({ lvl: 'warn', t: '문단 호흡 김', d: '문단 평균 ' + avgPara + '자 — 모바일에서 벽처럼 보입니다.', fix: '3~4문장마다 줄바꿈하세요.' });
    if (spamHits.length) risks.push({ lvl: 'warn', t: '유도·연락 표현', d: spamHits.join(', ') + ' — 상업적 유도 문구로 보일 수 있습니다.', fix: '이벤트·문의 안내는 하단으로 옮기고 1회만 쓰세요.' });
    if (title.length > 60) risks.push({ lvl: 'warn', t: '제목 60자 초과', d: '검색결과에서 잘려 클릭률이 떨어집니다.', fix: '42자 이내로 줄이세요.' });
    if (chars < 400 && body.trim()) risks.push({ lvl: 'warn', t: '본문 ' + chars + '자', d: '정보성 글 기준으로 짧습니다.', fix: '800자 이상 + 소제목 2개를 권장합니다.' });

    const bars = [
      { name: '제목 구조', score: titleScore },
      { name: '본문 구성', score: bodyScore },
      { name: '안전도', score: 100 - clamp(round(riskPenalty * 2.2), 0, 100) }
    ];

    return {
      title: title, keywords: keywords, chars: chars, paraCount: paraCount, avgPara: avgPara,
      avgSentence: avgSentence, links: links, imgs: imgs, headings: headings,
      kwHits: kwHits, density: density, repeats: repeats, hype: hypeHits, spam: spamHits,
      titleScore: titleScore, bodyScore: bodyScore, riskPenalty: riskPenalty,
      bars: bars, risks: risks, total: total, grade: grade, verdict: verdict, titleReasons: ts.reasons
    };
  };

  /* ───────────── 제목 변주 ───────────── */
  BT.titleVariants = function (title, keyword) {
    const kwRaw = String(keyword || '').split(/[,\s]+/).filter(Boolean)[0] || '';
    let seed = kwRaw;
    if (!seed) {
      const t = String(title || '');
      const m = t.match(/^([가-힣A-Za-z0-9]{2,12})/);
      seed = m ? m[1] : '주제';
    }
    const year = new Date().getFullYear();
    const n = 5;
    return [
      { type: '숫자형', hint: '수치로 약속', items: [seed + ' 총정리 ' + n + '가지｜' + year + ' 최신 기준', seed + ', 숫자 ' + n + '개로 끝내는 정리', year + ' ' + seed + ' 핵심 ' + n + '가지 (표로 정리)'] },
      { type: '비교형', hint: 'A vs B', items: [seed + ' A vs B｜뭐가 다를까 ' + year + ' 기준', seed + ' 비교표 — 결론부터 말하면', seed + ', 이 선택지만 알면 됩니다 (' + year + ')'] },
      { type: '체크리스트형', hint: '확인 목록', items: [seed + ' 체크리스트 ' + n + '개｜' + year + '판', seed + ' 전에 꼭 확인할 7가지', seed + ' 준비물·조건 체크리스트'] },
      { type: '질문형', hint: '검색 질문 그대로', items: [seed + ' 얼마일까? ' + year + ' 기준 정리', seed + ', 왜 이렇게 다를까?', seed + ' 어떻게 고를까? 기준 3가지'] },
      { type: '결론선행형', hint: '답부터 제시', items: [seed + ' 결론부터: ' + n + '개만 기억하세요', seed + ' 정답은 하나입니다｜' + year + ' 정리', seed + ', 이 ' + n + '가지만 보면 됩니다'] }
    ];
  };

  /* ───────────── 롱테일 ───────────── */
  const MODS = ['방법', '순위', '추천', '비교', '후기', '정리', '총정리', '2026', '초보', '조건', '신청', '자격', '비용', '얼마', '계산', '차이', '장단점', '주의사항', '꿀팁', '체크리스트', '일정', '기준', '실제', '총정리 표'];
  BT.longtail = function (seed) {
    seed = String(seed || '').trim();
    if (!seed) return [];
    return MODS.map(m => (/^\d{4}$/.test(m) ? m + ' ' + seed : seed + ' ' + m));
  };

  /* ───────────── 포화도 ───────────── */
  BT.saturation = function (volume, docs) {
    volume = Number(volume) || 0; docs = Number(docs) || 0;
    if (volume <= 0 || docs <= 0) return null;
    const ratio = volume / docs;
    let idx = Math.round(50 + 33 * Math.log10(ratio / 0.02));
    idx = clamp(idx, 2, 98);
    let grade, color, advice;
    if (volume < 200) { grade = '수요 부족'; color = 'mid'; advice = '월 검색량이 200 미만입니다. 롱테일을 더 길게(지역·상황·대상) 붙이거나 다른 시드를 고르세요.'; }
    else if (ratio >= 0.05) { grade = '블루오션'; color = 'blue'; advice = '검색량 대비 문서가 적습니다. 지금 바로 상위 노출을 노릴 만한 구간입니다.'; }
    else if (ratio >= 0.01) { grade = '경쟁 보통'; color = 'mid'; advice = '상위 10개 블로그의 제목·구성을 먼저 확인하고, 각도를 좁혀 들어가세요.'; }
    else { grade = '레드오션'; color = 'red'; advice = '문서수가 압도적입니다. 단독으로는 어렵고 “브랜드+조건” 롱테일로 우회하세요.'; }
    return { volume: volume, docs: docs, ratio: ratio, index: idx, grade: grade, color: color, advice: advice };
  };

  /* ───────────── 요약 문장 ───────────── */
  BT.summary = function (a) {
    const out = [];
    out.push('최근 ' + a.count + '편이 ' + a.spanDays + '일에 걸쳐 발행됐고, 주 ' + a.perWeek + '회 리듬입니다.');
    if (a.titleStats.intent >= 50) out.push('제목의 ' + a.titleStats.intent + '%가 탐색 의도 단어를 포함합니다.');
    else out.push('탐색 의도 단어가 ' + a.titleStats.intent + '%뿐입니다 — “방법·순위·비교·얼마”를 제목에 넣으세요.');
    if (!a.tagStats.available) out.push('이 경로에서는 네이버 태그를 읽지 못해 태그 축을 카테고리로 대체했습니다. RSS XML을 직접 붙여넣으면 태그까지 정확히 반영됩니다.');
    else if (a.tagStats.perPost < 3) out.push('글당 태그가 ' + a.tagStats.perPost + '개로 적습니다. 5~10개로 늘리면 주제 신호가 강해집니다.');
    if (a.keywords.top.length) out.push('가장 강한 키워드는 “' + a.keywords.top[0].word + '” (' + a.keywords.top[0].score.toFixed(0) + '점).');
    return out;
  };

  // 클립보드용 진단 요약
  BT.summaryText = function (a) {
    const L = [];
    L.push('[오늘의기록 · 블로그 관제탑] 진단 결과');
    L.push((a.meta.title || a.id) + ' (blog.naver.com/' + a.id + ')');
    L.push('총점 ' + a.total + '/100 (' + a.grade + '등급) · 최근 ' + a.count + '편 · ' + a.spanDays + '일 · 주 ' + a.perWeek + '회 발행');
    L.push('');
    L.push('■ 6축 건강도');
    a.axes.forEach(x => L.push('· ' + x.name + ' ' + x.score + ' — ' + x.note));
    L.push('');
    L.push('■ 아쉬운 점');
    a.diag.top.forEach((x, i) => L.push((i + 1) + '. ' + x.name + ' ' + x.score + '점: ' + x.text));
    L.push('처방: ' + (a.diag.top[0] ? a.diag.top[0].fix : ''));
    L.push('');
    L.push('■ 강점');
    a.diag.good.forEach((x, i) => L.push((i + 1) + '. ' + x.name + ' ' + x.score + '점: ' + x.text));
    if (a.golden && a.golden.enough) {
      L.push('');
      L.push('■ 골든타임');
      L.push('· ' + a.golden.note);
    }
    L.push('');
    L.push('진단일 ' + BT.ymd(Date.now()) + ' · 공개 RSS 기반 자동 진단');
    return L.join('\n');
  };

})(window);
