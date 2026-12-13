/* ═══════════════════════════════════════════════════════════
   app.js — 화면 · 상태 · 이벤트
   ═══════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const BT = window.BT;
  const $ = s => document.querySelector(s);
  const $$ = s => Array.prototype.slice.call(document.querySelectorAll(s));
  const esc = BT.esc;

  /* ─────────── 저장소 ─────────── */
  const CFG_KEY = 'bt.config';
  const defaultCfg = () => ({ lock: false, codes: [], workerUrl: '' });
  function cfgLoad() {
    try {
      const o = JSON.parse(localStorage.getItem(CFG_KEY) || '{}');
      return Object.assign(defaultCfg(), o);
    } catch (e) { return defaultCfg(); }
  }
  function cfgSave(c) {
    try { localStorage.setItem(CFG_KEY, JSON.stringify(c)); } catch (e) { }
    if (c.workerUrl) localStorage.setItem('bt.workerUrl', c.workerUrl);
    else localStorage.setItem('bt.workerUrl', 'off');
  }
  let CFG = cfgLoad();

  const state = {
    scan: null,
    battle: [],
    galaxy: null,
    admin: false,
    unlocked: false
  };

  /* ─────────── 토스트/모달 ─────────── */
  let toastTimer = 0;
  function toast(msg, kind) {
    const wrap = $('#toastWrap');
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transform = 'translateY(6px)'; el.style.transition = 'opacity .2s,transform .2s'; }, 1900);
    setTimeout(() => el.remove(), 2300);
  }
  function confirmModal(title, body) {
    return new Promise(resolve => {
      const m = $('#modal');
      $('#modalTitle').textContent = title;
      $('#modalBody').innerHTML = body;
      m.classList.remove('hidden');
      const done = v => { m.classList.add('hidden'); $('#modalOk').onclick = null; $('#modalCancel').onclick = null; resolve(v); };
      $('#modalOk').onclick = () => done(true);
      $('#modalCancel').onclick = () => done(false);
    });
  }
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast('복사됨 · ' + (text.length > 34 ? text.slice(0, 34) + '…' : text), 'ok');
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.left = '-9999px';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast('복사됨', 'ok'); } catch (e2) { toast('복사 실패 — 길게 눌러 선택하세요', 'err'); }
      ta.remove();
    }
  }
  function copyPlain(text) {
    return new Promise(res => {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => res(true), () => res(false));
      } else res(false);
    });
  }

  /* ─────────── 탭 ─────────── */
  function switchTab(name) {
    $$('.tab').forEach(b => {
      const on = b.dataset.tab === name;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $$('.panel').forEach(p => p.classList.toggle('active', p.id === 'tab-' + name));
    if (state.galaxy) {
      if (name === 'scan') state.galaxy.show(); else state.galaxy.hide();
    }
    if (name === 'battle' && !$('#battleInputs').children.length) initBattleRows();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
  $$('.tab').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));
  $('#btnSettings').addEventListener('click', () => switchTab('settings'));

  /* ─────────── 상태 배너 ─────────── */
  function setStatus(el, html, kind) {
    const box = typeof el === 'string' ? $(el) : el;
    if (!html) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    box.className = 'scan-status ' + (kind || '');
    box.innerHTML = html;
    box.classList.remove('hidden');
  }
  function loading(btn, on) {
    btn.classList.toggle('loading', !!on);
    btn.disabled = !!on;
  }
  function spinner(txt) { return '<span class="spin-mini"></span><span>' + esc(txt) + '</span>'; }

  /* ══════════════════════════════════════
     1. X-Ray 진단
     ══════════════════════════════════════ */
  const scanForm = $('#scanForm');
  scanForm.addEventListener('submit', e => {
    e.preventDefault();
    runScan($('#blogInput').value);
  });
  $$('[data-example]').forEach(b => b.addEventListener('click', () => {
    $('#blogInput').value = b.dataset.example;
    $('#btnRssRaw').href = BT.rssUrl(b.dataset.example);
    runScan(b.dataset.example);
  }));
  $('#blogInput').addEventListener('input', () => {
    const id = BT.parseBlogInput($('#blogInput').value);
    if (id) $('#btnRssRaw').href = BT.rssUrl(id);
  });
  $('#btnPaste').addEventListener('click', () => {
    const box = $('#pasteBox');
    box.classList.toggle('hidden');
    if (!box.classList.contains('hidden')) $('#pasteXml').focus();
  });
  $('#btnPasteClose').addEventListener('click', () => $('#pasteBox').classList.add('hidden'));
  $('#btnPasteRun').addEventListener('click', () => {
    const xml = $('#pasteXml').value.trim();
    if (!xml) { toast('XML을 붙여넣어 주세요', 'err'); return; }
    const id = BT.parseBlogInput($('#blogInput').value) || 'pasted';
    runScan(id, xml);
  });

  async function runScan(raw, xml) {
    const id = BT.parseBlogInput(raw);
    if (!id) { toast('블로그 ID 또는 주소를 확인해 주세요', 'err'); $('#blogInput').focus(); return; }
    $('#blogInput').value = raw;
    $('#btnRssRaw').href = BT.rssUrl(id);
    $('#scanEmpty') && ($('#scanEmpty').style.display = 'none');
    $('#scanResult').innerHTML = '';
    const btn = $('#scanBtn');
    loading(btn, true);
    setStatus('#scanStatus', spinner('RSS 신호 수신 중… (' + id + ')'), '');
    try {
      let feed;
      if (xml) {
        setStatus('#scanStatus', spinner(xml.length > 60 ? 'XML 해석 중… (' + BT.fmt(xml.length) + '자)' : 'XML 해석 중…'), '');
        const parsed = BT.parseRssXml(xml.includes('<rss') || xml.includes('<channel') ? xml : '<rss><channel>' + xml + '</channel></rss>');
        if (!parsed.meta.id) parsed.meta.id = id;
        feed = { posts: parsed.posts, meta: parsed.meta, source: '직접 붙여넣기', id: id };
      } else {
        feed = await BT.fetchFeed(id, {
          onProgress: (name, errs) => {
            setStatus('#scanStatus', spinner(name + ' 실패 → 다음 경로 시도 중… (' + errs.length + '회 시도)'), '');
          }
        });
      }
      const a = BT.analyze(feed);
      state.scan = a;
      renderScan(a);
      setStatus('#scanStatus', '✅ <b>' + esc(a.meta.title || a.id) + '</b> · ' + a.count + '편 수신 · 경로: ' + esc(feed.source) + ' · 30분 캐시' +
        (a.tagStats.available ? '' : ' · 태그 미수집(XML 붙여넣기로 보완)'), 'ok');
      renderKeywordTable();
      toast('진단 완료 · 총점 ' + a.total + ' (' + a.grade + ')', 'ok');
    } catch (err) {
      const detail = err && err.detail ? '<div class="tiny" style="margin-top:6px;opacity:.75">' + err.detail.map(esc).join('<br>') + '</div>' : '';
      setStatus('#scanStatus',
        '⚠️ <b>RSS를 가져오지 못했습니다.</b> 브라우저·프록시 차단이거나, ID 오타·비공개/휴면 블로그일 수 있습니다.<br>' +
        '<span class="tiny">아래 <b>XML 직접 붙여넣기</b>로 바로 진단할 수 있어요 — <a href="' + esc(BT.rssUrl(id)) + '" target="_blank" rel="noopener">RSS 원문 열기</a> → Ctrl+A → 복사 → 붙여넣기.</span>' + detail, 'error');
      $('#pasteBox').classList.remove('hidden');
    } finally {
      loading(btn, false);
    }
  }

  function ring(total, size) {
    const C0 = 2 * Math.PI * 50;
    return '<div class="score-ring">' +
      '<svg viewBox="0 0 120 120"><defs><linearGradient id="gradScore" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4fd6ff"/><stop offset="1" stop-color="#9d7cff"/></linearGradient></defs>' +
      '<circle class="track" cx="60" cy="60" r="50"/>' +
      '<circle class="bar" cx="60" cy="60" r="50" stroke-dasharray="' + C0.toFixed(1) + '" stroke-dashoffset="' + C0.toFixed(1) + '" data-target="' + (C0 * (1 - total / 100)).toFixed(1) + '" style="stroke:url(#gradScore)"/></svg>' +
      '<div class="num">' + total + '<small>/100</small></div></div>';
  }
  function animateRing(scope) {
    $$('.score-ring .bar, .dial .bar').forEach(c => {
      const t = c.getAttribute('data-target');
      if (t == null) return;
      requestAnimationFrame(() => { c.style.strokeDashoffset = t; });
    });
  }
  function gradeColor(g) {
    return g === 'S' ? '#7dffb2' : g === 'A' ? '#4fd6ff' : g === 'B' ? '#ffd166' : g === 'C' ? '#ff9d5c' : '#ff6b8a';
  }
  function meterClass(v) { return v >= 70 ? 'good' : v >= 45 ? '' : v >= 28 ? 'warn' : 'bad'; }

  function renderScan(a) {
    const labels = a.axes.map(x => x.name);
    const vals = a.axes.map(x => x.score);
    const radar = BT.charts.radarSVG([{ name: a.meta.title || a.id, values: vals, color: '#4fd6ff' }], labels);
    const top5 = a.scored.slice(0, 5);
    const low5 = a.scored.slice(-5).reverse();

    const byDay = a.byDay;
    const dowNames = ['일', '월', '화', '수', '목', '금', '토'];
    const dowCount = [0, 0, 0, 0, 0, 0, 0];
    Object.keys(byDay).forEach(k => { const d = new Date(k + 'T00:00:00'); dowCount[d.getDay()] += byDay[k]; });
    const bestDow = dowCount.indexOf(Math.max.apply(null, dowCount));
    // 연속 발행일 (최근부터)
    let streak = 0;
    const cur = new Date(a.latest); cur.setHours(0, 0, 0, 0);
    for (let i = 0; i < 60; i++) {
      const k = BT.ymd(new Date(cur.getTime() - i * 86400000));
      if (byDay[k]) streak++; else if (i > 0) break;
    }
    const avgGapH = a.count > 1 ? Math.round(a.spanDays * 24 / (a.count - 1)) : 0;

    const sig = [
      { t: '숫자 포함', v: a.titleStats.num, d: '제목에 숫자가 있으면 목록에서 눈에 먼저 들어옵니다. 30% 이상이면 좋은 신호.' },
      { t: '연도 포함', v: a.titleStats.year, d: '“2026” 같은 연도는 최신 정보 신호입니다. 정보성 글은 30% 이상 권장.' },
      { t: '구분자 사용', v: a.titleStats.sep, d: '｜ · : 등으로 주제와 핵심을 나누면 검색어 매칭이 또렷해집니다.' },
      { t: '탐색 의도', v: a.titleStats.intent, d: '방법·순위·비교·얼마·이유 같은 단어가 검색 유입형 제목의 핵심입니다.' }
    ];

    const html = '' +
      '<div class="card">' +
      '<div class="hero">' +
      '<div class="who">' +
      '<h3>' + esc(a.meta.title || a.id) + '</h3>' +
      '<div class="id">blog.naver.com/' + esc(a.id) + '</div>' +
      '<div class="badges">' +
      '<span class="badge violet">주 ' + a.perWeek + '회 발행</span>' +
      '<span class="badge">최근 ' + a.count + '편 · ' + a.spanDays + '일</span>' +
      '<span class="badge">평균 제목 ' + a.titleStats.avgLen + '자</span>' +
      '<span class="badge">' + (a.tagStats.available ? '태그 ' + a.tagStats.total + '종' : '카테고리 ' + a.cats.length + '개') + '</span>' +
      '<span class="badge green">등급 ' + a.grade + '</span>' +
      '</div></div>' +
      '<div class="score-big">' + ring(a.total) +
      '<button class="btn primary sm" id="btnReport">📸 리포트 PNG</button>' +
      '</div></div>' +
      '<p class="small dim" style="margin:14px 0 0;line-height:1.75">' + BT.summary(a).map(esc).join(' ') + '</p>' +
      '</div>' +

      '<div class="grid-2">' +
      '<div class="card"><div class="card-head"><h3>6축 건강도</h3><span class="dim tiny">' + a.total + ' / 100</span></div>' +
      '<div class="radar-wrap">' + radar + '</div>' +
      '<div class="axes">' + a.axes.map(x =>
        '<div class="axis-row"><span class="name" title="' + esc(x.note) + '">' + esc(x.name) + '</span>' +
        '<span class="meter ' + meterClass(x.score) + '"><i style="width:' + x.score + '%"></i></span>' +
        '<span class="val">' + x.score + '</span></div>').join('') +
      '</div></div>' +

      '<div class="card"><div class="card-head"><h3>제목 체질 4대 신호</h3><span class="dim tiny">최근 ' + a.count + '편</span></div>' +
      '<div class="signals">' + sig.map(s =>
        '<div class="signal"><div class="top"><span class="t">' + s.t + '</span><span class="p" style="color:' + (s.v >= 50 ? '#7dffb2' : s.v >= 30 ? '#ffd166' : '#8b98bd') + '">' + s.v + '%</span></div>' +
        '<span class="meter ' + meterClass(s.v) + '"><i style="width:' + s.v + '%"></i></span>' +
        '<div class="m">' + s.d + '</div></div>').join('') +
      '</div>' +
      '<div class="divider"></div>' +
      '<div class="row" style="justify-content:space-between"><span class="dim tiny">평균 제목 길이</span><b>' + a.titleStats.avgLen + '자</b></div>' +
      '<div class="row" style="justify-content:space-between;margin-top:6px"><span class="dim tiny">후킹 단어 사용</span><b>' + a.titleStats.power + '%</b></div>' +
      '<div class="row" style="justify-content:space-between;margin-top:6px"><span class="dim tiny">최다 카테고리</span><b style="max-width:60%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(a.cats[0] || '-') + '</b></div>' +
      '</div></div>' +

      '<div class="card"><div class="card-head"><h3>발행 리듬 · 12주 히트맵</h3><span class="dim tiny">최근 12주 · 최대 4편/일</span></div>' +
      '<div class="heat-flex">' +
      '<div class="heatwrap">' + BT.charts.heatmapSVG(a.heat) + '</div>' +
      '<div class="heat-stats">' +
      '<div class="hs"><span>평균 발행 간격</span><b>' + (avgGapH >= 24 ? (avgGapH / 24).toFixed(1) + '일' : avgGapH + '시간') + '</b></div>' +
      '<div class="hs"><span>발행한 날</span><b>' + a.activeDays + ' / ' + a.spanDays + '일</b></div>' +
      '<div class="hs"><span>최다 요일</span><b>' + dowNames[bestDow] + '요일</b></div>' +
      '<div class="hs"><span>연속 발행</span><b style="color:' + (streak >= 3 ? '#7dffb2' : 'inherit') + '">' + streak + '일</b></div>' +
      '<div class="heat-scale"><span class="dim tiny">적음</span><i style="background:#0d1428"></i><i style="background:#1c4a66"></i><i style="background:#2f7fa8"></i><i style="background:#4fd6ff"></i><i style="background:linear-gradient(135deg,#7dffb2,#9d7cff)"></i><span class="dim tiny">많음</span></div>' +
      '</div>' +
      '</div>' +
      '<p class="dim tiny" style="margin-top:10px">네이버 RSS는 최근 22편까지만 제공합니다. 히트맵은 수집된 기간만 채워집니다.</p>' +
      '</div>' +

      '<div class="grid-2">' +
      '<div class="card"><div class="card-head"><h3>제목 점수 TOP 5</h3></div><div class="postlist">' +
      top5.map((s, i) => postRow(s, i + 1)).join('') + '</div></div>' +
      '<div class="card"><div class="card-head"><h3>개선 우선순위 5</h3></div><div class="postlist">' +
      low5.map((s, i) => postRow(s, i + 1)).join('') + '</div></div>' +
      '</div>' +

      '<div class="card"><div class="card-head"><h3>인터랙티브 키워드 은하수</h3><span class="dim tiny">끌어서 이동 · 클릭하면 블루오션 랩으로</span></div>' +
      '<div class="galaxy-box">' +
      '<canvas id="galaxyCanvas" aria-label="키워드 은하수"></canvas>' +
      '<div class="galaxy-hud">NODES <b id="gNodes">0</b> · LINKS <b id="gLinks">0</b></div>' +
      '<div class="galaxy-tip" id="galaxyTip"></div>' +
      '</div>' +
      '<div class="chip-cloud" style="margin-top:12px">' + a.keywords.top.slice(0, 14).map(k =>
        '<span class="kchip" data-kw="' + esc(k.word) + '">' + esc(k.word) + ' <b style="color:#4fd6ff">' + k.score.toFixed(0) + '</b></span>').join('') + '</div>' +
      '</div>';

    $('#scanResult').innerHTML = html;
    animateRing();
    $('#btnReport').addEventListener('click', saveReport);
    initGalaxy(a);
    $$('#scanResult .kchip').forEach(c => c.addEventListener('click', () => {
      $('#ltSeed').value = c.dataset.kw;
      switchTab('keyword');
      runLongtail();
    }));
  }

  function postRow(s, rank) {
    const cls = s.score >= 70 ? 'hi' : s.score >= 45 ? 'mid' : 'lo';
    return '<div class="postrow"><span class="rank">' + rank + '</span>' +
      '<span class="ti"><a href="' + esc(s.post.link) + '" target="_blank" rel="noopener" title="' + esc(s.post.title) + '">' + esc(s.post.title) + '</a></span>' +
      '<span class="sc ' + cls + '">' + s.score + '</span></div>';
  }

  async function saveReport() {
    const a = state.scan;
    if (!a) return;
    const btn = $('#btnReport');
    const old = btn.textContent;
    btn.textContent = '생성 중…';
    try {
      const blob = await BT.charts.reportPNG(a);
      BT.charts.downloadBlob(blob, 'blog-tower-' + a.id + '-' + BT.ymd(Date.now()).replace(/-/g, '') + '.png');
      toast('리포트 카드 저장됨', 'ok');
    } catch (e) {
      toast('이미지 생성 실패: ' + e.message, 'err');
    } finally { btn.textContent = old; }
  }

  function initGalaxy(a) {
    const cv = $('#galaxyCanvas');
    if (!cv) return;
    if (state.galaxy) { state.galaxy.hide(); state.galaxy.destroy(); state.galaxy = null; }
    const g = BT.charts.Galaxy(cv, $('#galaxyTip'));
    g.setData(a.keywords.top, a.keywords.links);
    g.onPick(word => {
      $('#ltSeed').value = word;
      switchTab('keyword');
      runLongtail();
    });
    state.galaxy = g;
    const hidden = document.hidden;
    if (!hidden) g.show();
    $('#gNodes').textContent = Math.min(a.keywords.top.length, 28);
    $('#gLinks').textContent = a.keywords.links.length;
  }
  document.addEventListener('visibilitychange', () => {
    if (!state.galaxy) return;
    if (document.hidden) state.galaxy.hide();
    else if ($('#tab-scan').classList.contains('active')) state.galaxy.show();
  });

  /* ══════════════════════════════════════
     2. 경쟁 DNA 배틀
     ══════════════════════════════════════ */
  function battleRowHTML(i, val, removable) {
    return '<div class="battle-row' + (i === 0 ? ' mine' : '') + '">' +
      '<span class="idx">' + (i === 0 ? '나' : i) + '</span>' +
      '<input type="text" data-bidx="' + i + '" placeholder="' + (i === 0 ? '내 블로그 ID' : '경쟁 블로그 ID ' + i) + '" value="' + esc(val || '') + '" spellcheck="false">' +
      (removable ? '<button class="btn ghost sm" data-del="' + i + '" title="삭제">✕</button>' : '<span style="width:38px"></span>') +
      '</div>';
  }
  function initBattleRows() {
    const mine = state.scan ? state.scan.id : '';
    $('#battleInputs').innerHTML = battleRowHTML(0, mine, false) + battleRowHTML(1, '', true);
    bindBattleRows();
  }
  function bindBattleRows() {
    $$('#battleInputs [data-del]').forEach(b => b.addEventListener('click', () => {
      b.closest('.battle-row').remove();
      renumberBattle();
    }));
  }
  function renumberBattle() {
    $$('#battleInputs .battle-row').forEach((row, i) => {
      row.classList.toggle('mine', i === 0);
      row.querySelector('.idx').textContent = i === 0 ? '나' : String(i);
      const inp = row.querySelector('input');
      inp.dataset.bidx = i;
      inp.placeholder = i === 0 ? '내 블로그 ID' : '경쟁 블로그 ID ' + i;
    });
  }
  $('#battleAdd').addEventListener('click', () => {
    const n = $$('#battleInputs .battle-row').length;
    if (n >= 4) { toast('경쟁 블로그는 최대 3곳까지', 'err'); return; }
    const div = document.createElement('div');
    div.innerHTML = battleRowHTML(n, '', true);
    $('#battleInputs').appendChild(div.firstChild);
    bindBattleRows();
  });
  $('#battleFromScan').addEventListener('click', () => {
    if (!state.scan) { toast('먼저 X-Ray 진단을 해 주세요', 'err'); return; }
    const inp = $('#battleInputs .battle-row input');
    if (inp) { inp.value = state.scan.id; toast('진단한 블로그를 불러왔습니다'); }
  });

  $('#battleRun').addEventListener('click', async () => {
    const inputs = $$('#battleInputs input');
    if (!inputs.length || !BT.parseBlogInput(inputs[0].value)) { toast('먼저 “내 블로그 ID”를 입력해 주세요', 'err'); if (inputs[0]) inputs[0].focus(); return; }
    const ids = inputs.map(i => BT.parseBlogInput(i.value)).filter(Boolean);
    if (ids.length < 2) { toast('경쟁 블로그를 최소 1곳 입력해 주세요', 'err'); return; }
    const uniq = Array.from(new Set(ids));
    const btn = $('#battleRun');
    loading(btn, true);
    $('#battleResult').innerHTML = '';
    const results = [];
    try {
      for (let i = 0; i < uniq.length; i++) {
        setStatus('#battleStatus', spinner((i + 1) + '/' + uniq.length + ' · ' + uniq[i] + ' RSS 수신 중…'));
        try {
          const feed = await BT.fetchFeed(uniq[i]);
          results.push(BT.analyze(feed));
        } catch (e) {
          results.push({ error: true, id: uniq[i], message: e.message, detail: e.detail });
        }
      }
      const ok = results.filter(r => !r.error);
      if (ok.length < 2) throw new Error('두 곳 이상 조회에 성공해야 비교할 수 있습니다.');
      state.battle = ok;
      renderBattle(ok);
      setStatus('#battleStatus', '✅ ' + ok.length + '곳 비교 완료' + (results.some(r => r.error) ? ' · 실패: ' + results.filter(r => r.error).map(r => r.id).join(', ') : ''), 'ok');
    } catch (e) {
      setStatus('#battleStatus', '⚠️ ' + esc(e.message) + '<div class="tiny" style="margin-top:5px;opacity:.8">' + results.filter(r => r.error).map(r => esc(r.id) + ': ' + esc(r.message)).join('<br>') + '</div>', 'error');
    } finally {
      loading(btn, false);
    }
  });

  function renderBattle(list) {
    const labels = list[0].axes.map(x => x.name);
    const series = list.map((b, i) => ({ name: b.meta.title || b.id, values: b.axes.map(x => x.score), color: BT.charts.PALETTE[i % 5] }));
    const radar = BT.charts.radarSVG(series, labels);

    const rows = list[0].axes.map((ax, ai) => {
      const mineV = list[0].axes[ai].score;
      const rivals = list.slice(1).map(b => b.axes[ai].score);
      const best = Math.max.apply(null, rivals);
      const win = mineV > best ? 'win' : mineV === best ? 'tie' : 'lose';
      const delta = mineV - best;
      return '<tr><td>' + esc(ax.name) + '</td>' +
        list.map(b => '<td class="n' + (b.axes[ai].score === Math.max.apply(null, list.map(x => x.axes[ai].score)) ? ' lead' : '') + '">' + b.axes[ai].score + '</td>').join('') +
        '<td><span class="win-badge ' + win + '">' + (win === 'win' ? '승 +' + delta : win === 'tie' ? '동률' : '패 ' + delta) + '</span></td></tr>';
    }).join('');

    const totalRow = '<tr><td><b>종합</b></td>' +
      list.map(b => '<td class="n' + (b.total === Math.max.apply(null, list.map(x => x.total)) ? ' lead' : '') + '"><b>' + b.total + '</b></td>').join('') +
      '<td><span class="win-badge ' + (list[0].total >= Math.max.apply(null, list.slice(1).map(b => b.total)) ? 'win' : 'lose') + '">' + (list[0].total - Math.max.apply(null, list.slice(1).map(b => b.total)) >= 0 ? '+' : '') + (list[0].total - Math.max.apply(null, list.slice(1).map(b => b.total))) + '</span></td></tr>';

    const sentences = [];
    list.slice(1).forEach(r => {
      const dp = (list[0].perWeek - r.perWeek);
      if (Math.abs(dp) >= 0.8) sentences.push({ pos: dp > 0, txt: '발행 리듬: 나 주 ' + list[0].perWeek.toFixed(1) + '회 vs <b>' + esc(r.id) + '</b> 주 ' + r.perWeek.toFixed(1) + '회 — ' + Math.abs(dp).toFixed(1) + '회 차이' });
      list[0].axes.forEach((ax, ai) => {
        const d = ax.score - r.axes[ai].score;
        if (Math.abs(d) >= 9) sentences.push({ pos: d > 0, txt: d > 0 ? '나는 <b>' + esc(ax.name) + '</b>에서 ' + d + '점 우위.' : '<b>' + esc(r.id) + '</b> — ' + esc(ax.name) + '에서 ' + Math.abs(d) + '점 앞섬.' });
      });
    });
    const uniqS = [];
    const seen = new Set();
    sentences.forEach(s => { if (!seen.has(s.txt) && uniqS.length < 6) { seen.add(s.txt); uniqS.push(s); } });

    const cards = list.map((b, i) =>
      '<div class="battle-row" style="grid-template-columns:auto 1fr;cursor:default">' +
      '<span class="idx" style="background:' + BT.charts.PALETTE[i % 5] + '22;color:' + BT.charts.PALETTE[i % 5] + '">' + (i === 0 ? '나' : i) + '</span>' +
      '<div><b style="font-size:12.5px">' + esc(b.meta.title || b.id) + '</b><div class="dim tiny">주 ' + b.perWeek + '회 · ' + b.count + '편 · 총점 ' + b.total + ' (' + b.grade + ')</div></div>' +
      '</div>').join('');

    $('#battleResult').innerHTML = '' +
      '<div class="grid-2">' +
      '<div class="card"><div class="card-head"><h3>레이더 오버레이</h3></div>' + radar +
      '<div class="legend">' + series.map(s => '<span><i style="background:' + s.color + '"></i>' + esc(s.name) + '</span>').join('') + '</div></div>' +
      '<div class="card"><div class="card-head"><h3>항목별 승패</h3></div>' +
      '<div style="overflow-x:auto"><table class="battle-table"><thead><tr><th>항목</th>' +
      list.map((b, i) => '<th style="color:' + BT.charts.PALETTE[i % 5] + '">' + esc(b.id || ('B' + (i + 1))) + '</th>').join('') +
      '<th>나 vs 최강</th></tr></thead><tbody>' + rows + totalRow + '</tbody></table></div>' +
      '<div class="divider"></div>' + cards +
      '</div></div>' +
      '<div class="card"><div class="card-head"><h3>격차 요약</h3><span class="dim tiny">' + uniqS.length + '건</span></div>' +
      '<div class="gap-sentences">' + (uniqS.length ? uniqS.map(s => '<div class="gap-s ' + (s.pos ? 'pos' : 'neg') + '">' + s.txt + '</div>').join('') :
        '<div class="gap-s">눈에 띄는 격차가 없습니다 — 거의 같은 DNA입니다.</div>') +
      '</div></div>';
    animateRing();
  }

  /* ══════════════════════════════════════
     3. 원고 X-Ray
     ══════════════════════════════════════ */
  const WR = { title: $('#wTitle'), kw: $('#wKeyword'), body: $('#wBody') };
  let wTimer = 0, vTimer = 0;

  function sample() {
    WR.title.value = '2027 최저임금 10,700원, 물가보다 많이 올랐을까?｜월급 223만6300원·실수령액 정리';
    WR.kw.value = '최저임금, 2027 최저임금';
    WR.body.value = '2027년 최저임금이 시급 10,700원으로 확정됐습니다. 알바생과 사장님 모두에게 영향이 큰 숫자라서, 월급으로 바꾸면 얼마인지부터 정리했습니다.\n\n' +
      '■ 월급으로 환산하면\n주 40시간 기준 월 2,236,300원입니다. 주휴수당이 포함된 금액이고, 4대보험을 빼면 실수령은 약 201만원 수준입니다.\n\n' +
      '■ 물가와 비교하면\n2011년부터 2025년까지 15년 중 최저임금 인상률이 물가 상승률보다 낮았던 해는 2021·2022·2025년 세 번입니다. “많이 올랐다”는 체감과 통계는 다를 수 있다는 뜻입니다.\n\n' +
      '■ 알바생이 확인할 것\n시급이 10,700원보다 낮다면 다음 달 급여명세서부터 인상 여부를 확인하세요. 주휴수당·야간수당은 별도로 붙습니다.';
    renderWrite(); scheduleVariants();
  }
  WR.title.addEventListener('input', () => { scheduleWrite(); scheduleVariants(); });
  WR.kw.addEventListener('input', () => { scheduleWrite(); scheduleVariants(); });
  WR.body.addEventListener('input', scheduleWrite);
  $('#wSample').addEventListener('click', sample);
  $('#wClear').addEventListener('click', () => { WR.title.value = ''; WR.kw.value = ''; WR.body.value = ''; renderWrite(); scheduleVariants(); });

  function scheduleWrite() { clearTimeout(wTimer); wTimer = setTimeout(renderWrite, 160); }
  function scheduleVariants() { clearTimeout(vTimer); vTimer = setTimeout(renderVariants, 220); }

  function renderWrite() {
    const blank = !WR.title.value.trim() && !WR.body.value.trim();
    if (blank) {
      $('#wCount').textContent = '0자 · 0문단';
      $('#wScore').textContent = '0';
      $('#wGrade').textContent = '—';
      $('#wGrade').style.color = 'inherit';
      $('#wVerdict').textContent = '제목과 본문을 입력하면 실시간으로 채점합니다.';
      const C0b = 2 * Math.PI * 50;
      const bb = $('#wDialBar');
      bb.setAttribute('stroke-dasharray', C0b.toFixed(1));
      bb.style.strokeDashoffset = C0b.toFixed(1);
      $('#wBars').innerHTML = '';
      $('#wRisks').innerHTML = '<div class="risk ok"><span class="lvl">대기</span><div><b>본문을 붙여넣으면 위험 신호를 스캔합니다</b><div class="dim tiny">키워드 과다 반복 · 과장 표현 · 외부 링크 · 문단 호흡 · 중복 문장</div></div></div>';
      return;
    }
    const r = BT.scanManuscript(WR.title.value, WR.kw.value, WR.body.value);
    $('#wCount').textContent = BT.fmt(r.chars) + '자 · ' + r.paraCount + '문단' + (WR.body.value ? ' · 문단 평균 ' + r.avgPara + '자' : '');
    $('#wScore').textContent = r.total;
    $('#wGrade').textContent = r.grade === 'D' && !WR.title.value && !WR.body.value ? '—' : '등급 ' + r.grade;
    $('#wGrade').style.color = gradeColor(r.grade);
    $('#wVerdict').textContent = r.verdict;
    const C0 = 2 * Math.PI * 50;
    const bar = $('#wDialBar');
    bar.setAttribute('stroke-dasharray', C0.toFixed(1));
    bar.style.strokeDashoffset = (C0 * (1 - r.total / 100)).toFixed(1);
    bar.style.stroke = r.total >= 72 ? 'url(#gradDial)' : r.total >= 45 ? '#ffd166' : '#ff6b8a';
    $('#wBars').innerHTML = r.bars.map(b =>
      '<div class="axis-row"><span class="name">' + b.name + '</span><span class="meter ' + meterClass(b.score) + '"><i style="width:' + b.score + '%"></i></span><span class="val">' + b.score + '</span></div>').join('') +
      '<div class="axis-row"><span class="name">키워드 밀도</span><span class="meter ' + (r.density > 4.5 ? 'bad' : r.density > 3 ? 'warn' : 'good') + '"><i style="width:' + Math.min(100, r.density * 16) + '%"></i></span><span class="val">' + r.density + '</span></div>';
    $('#wRisks').innerHTML = r.risks.slice(0, 6).map(x =>
      '<div class="risk ' + x.lvl + '"><span class="lvl">' + (x.lvl === 'danger' ? '위험' : x.lvl === 'warn' ? '주의' : '양호') + '</span>' +
      '<div><b>' + esc(x.t) + '</b><div class="dim tiny">' + esc(x.d) + '</div><div class="fix">→ ' + esc(x.fix) + '</div></div></div>').join('');
  }

  function renderVariants() {
    const groups = BT.titleVariants(WR.title.value, WR.kw.value);
    $('#variants').innerHTML = groups.map(g =>
      g.items.slice(0, 2).map(t =>
        '<div class="variant" data-copy="' + esc(t) + '"><div class="k">' + g.type + ' · ' + g.hint + '</div>' +
        '<div class="t">' + esc(t) + '</div><div class="cp">눌러서 복사</div></div>').join('')).join('');
    $$('#variants .variant').forEach(v => v.addEventListener('click', () => copy(v.dataset.copy)));
  }

  /* ══════════════════════════════════════
     4. 키워드 블루오션
     ══════════════════════════════════════ */
  function renderKeywordTable() {
    const a = state.scan;
    const box = $('#kwTable');
    if (!a) return;
    const q = ($('#kwSearch').value || '').trim();
    const list = a.keywords.top.filter(k => !q || k.word.includes(q));
    if (!list.length) { box.innerHTML = '<p class="dim small">해당 키워드가 없습니다.</p>'; return; }
    box.innerHTML = '<table class="kwt"><thead><tr><th>키워드</th><th>점수</th><th>글 수</th><th>제목 등장</th><th>앞배치</th><th>판정</th></tr></thead><tbody>' +
      list.slice(0, 40).map(k => {
        const titleRate = a.count ? Math.round(k.title / a.count * 100) : 0;
        const prefixRate = a.count ? Math.round(k.prefix / a.count * 100) : 0;
        const verdict = prefixRate >= 25 ? ['blue', '주력 후보'] : prefixRate >= 10 ? ['mid', '보조 축'] : ['red', '제목 뒤쪽'];
        return '<tr><td><b>' + esc(k.word) + '</b></td><td>' + k.score.toFixed(0) + '</td><td>' + k.docs + '</td><td>' + titleRate + '%</td><td>' + prefixRate + '%</td>' +
          '<td><span class="kw-pill ' + verdict[0] + '">' + verdict[1] + '</span></td></tr>';
      }).join('') + '</tbody></table>' +
      '<p class="dim tiny" style="margin-top:10px">앞배치 = 제목 첫 14자 안에 들어간 비율. 25% 이상이면 주력 후보, 10% 이상이면 보조 축입니다.</p>';
  }
  $('#kwSearch').addEventListener('input', renderKeywordTable);
  $('#kwFromScan').addEventListener('click', () => {
    if (!state.scan) { toast('먼저 X-Ray 진단을 해 주세요', 'err'); return; }
    renderKeywordTable();
    toast('진단 결과의 키워드를 불러왔습니다', 'ok');
  });

  function runLongtail() {
    const seed = $('#ltSeed').value.trim();
    const out = BT.longtail(seed);
    if (!out.length) { $('#ltResult').innerHTML = '<p class="dim small">시드 키워드를 입력하세요.</p>'; return; }
    $('#ltResult').innerHTML = out.map(k => '<span class="kchip" data-copy="' + esc(k) + '">' + esc(k) + '</span>').join('') +
      '<span class="kchip" data-copy="' + esc(out.join('\n')) + '" style="border-color:rgba(125,255,178,.4);color:#b8ffd4">⧉ 전체 복사</span>';
    $$('#ltResult .kchip').forEach(c => c.addEventListener('click', () => copy(c.dataset.copy)));
  }
  $('#ltRun').addEventListener('click', runLongtail);
  $('#ltSeed').addEventListener('keydown', e => { if (e.key === 'Enter') runLongtail(); });

  function runSat() {
    const r = BT.saturation($('#svVolume').value, $('#svDocs').value);
    const box = $('#svResult');
    if (!r) { box.innerHTML = '<p class="dim small">검색량과 문서수를 입력하면 계산됩니다.</p>'; return; }
    const pos = Math.max(3, Math.min(97, r.index));
    box.innerHTML = '<div class="row" style="justify-content:space-between"><b style="font-size:15px;color:' + (r.color === 'blue' ? '#7dffb2' : r.color === 'mid' ? '#ffd166' : '#ff6b8a') + '">' + r.grade + '</b>' +
      '<span class="dim tiny">지수 ' + r.index + ' · 비율 ' + (r.ratio * 100).toFixed(2) + '%</span></div>' +
      '<div class="sv-gauge"><i style="left:' + pos + '%"></i></div>' +
      '<p class="small" style="margin:8px 0 0;color:#c8d6f5">' + esc(r.advice) + '</p>';
  }
  ['#svVolume', '#svDocs'].forEach(s => $(s).addEventListener('input', runSat));

  /* ══════════════════════════════════════
     5. 게이트 · 관리자 · 설정
     ══════════════════════════════════════ */
  function lockChip() {
    const chip = $('#lockChip');
    const on = !!CFG.lock;
    chip.textContent = on ? '🔐 승인 코드 잠금' : '🔓 테스트 모드';
    chip.classList.toggle('locked', on);
    $('#lockToggle').checked = on;
    $('#modeChip').textContent = on ? '잠금' : '공개';
    $('#modeChip').style.color = on ? '#ffc2d0' : '#b8ffd4';
  }

  function isAdmin() {
    return state.admin || sessionStorage.getItem('bt.admin') === '1';
  }
  function setAdmin(on) {
    state.admin = on;
    if (on) sessionStorage.setItem('bt.admin', '1'); else sessionStorage.removeItem('bt.admin');
    $('#adminState').textContent = on ? '열림 — 이 탭에서만 유지' : '잠김 — 주소에 ?admin=1 또는 로고 5연타';
  }

  function codeAlphabet() { return 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; }
  function newCode() {
    const A = codeAlphabet();
    const blk = () => Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join('');
    return 'BT-' + blk() + '-' + blk();
  }
  function renderCodes() {
    const list = CFG.codes || [];
    const box = $('#codeList');
    if (!list.length) { box.innerHTML = '<p class="dim small" style="margin-top:10px">발급된 코드가 없습니다.</p>'; return; }
    box.innerHTML = list.slice().reverse().map(c => {
      const expired = c.exp && Date.now() > c.exp;
      return '<div class="code-item' + (expired ? ' used' : '') + '"><div><div class="c">' + esc(c.c) + '</div>' +
        '<div class="m">' + esc(c.label || '라벨 없음') + ' · ' + (c.exp ? BT.niceDate(c.exp) + '까지' : '무기한') + (expired ? ' · 만료' : '') + (c.usedAt ? ' · 사용됨' : '') + '</div></div>' +
        '<button class="btn ghost sm" data-copy="' + esc(c.c) + '">복사</button>' +
        '<button class="x" data-delcode="' + esc(c.c) + '" title="삭제">✕</button></div>';
    }).join('');
    $$('#codeList [data-copy]').forEach(b => b.addEventListener('click', () => copy(b.dataset.copy)));
    $$('#codeList [data-delcode]').forEach(b => b.addEventListener('click', () => {
      CFG.codes = CFG.codes.filter(x => x.c !== b.dataset.delcode);
      cfgSave(CFG); renderCodes(); toast('코드 삭제됨');
    }));
  }

  $('#lockToggle').addEventListener('change', e => {
    if (!isAdmin() && CFG.lock) { e.target.checked = true; toast('관리자 모드에서만 변경할 수 있습니다', 'err'); return; }
    CFG.lock = e.target.checked;
    cfgSave(CFG); lockChip();
    if (CFG.lock) setAdmin(true);
    toast(CFG.lock ? '승인 코드 잠금을 켰습니다 · ?admin=1로 관리' : '공개 모드로 전환했습니다', 'ok');
  });
  $('#btnAdminOn').addEventListener('click', () => {
    setAdmin(true);
    toast('관리자 모드 열림 (이 탭에서만)', 'ok');
  });
  $('#codeGen').addEventListener('click', () => {
    const days = Number($('#codeDays').value);
    const c = { c: newCode(), label: $('#codeLabel').value.trim(), created: Date.now(), exp: days ? Date.now() + days * 86400000 : 0, usedAt: 0 };
    CFG.codes = (CFG.codes || []).concat([c]);
    if (CFG.codes.length > 30) CFG.codes = CFG.codes.slice(-30);
    cfgSave(CFG);
    $('#codeLabel').value = '';
    renderCodes();
    copyPlain(c.c).then(ok => toast('코드 생성 · ' + c.c + (ok ? ' (복사됨)' : ''), 'ok'));
  });
  $('#codePurge').addEventListener('click', () => {
    const before = (CFG.codes || []).length;
    CFG.codes = (CFG.codes || []).filter(c => !c.exp || Date.now() <= c.exp);
    cfgSave(CFG); renderCodes();
    toast('만료 코드 ' + (before - CFG.codes.length) + '개 정리');
  });
  $('#codeCopyAll').addEventListener('click', () => {
    const txt = (CFG.codes || []).map(c => c.c + '\t' + (c.label || '') + '\t' + (c.exp ? BT.ymd(c.exp) + '까지' : '무기한')).join('\n');
    if (!txt) { toast('복사할 코드가 없습니다', 'err'); return; }
    copy(txt);
  });

  $('#workerSave').addEventListener('click', () => {
    const v = $('#workerUrl').value.trim();
    CFG.workerUrl = v;
    cfgSave(CFG);
    $('#workerState').textContent = v ? '설정됨 — RSS 조회가 Worker를 먼저 거칩니다.' : '미설정 — 공개 프록시(rss2json)로 조회합니다.';
    toast(v ? 'Worker 주소 저장됨' : 'Worker를 끄고 공개 프록시로 조회합니다', 'ok');
  });
  $('#workerTest').addEventListener('click', async () => {
    const v = $('#workerUrl').value.trim().replace(/\/+$/, '');
    if (!v) { toast('Worker 주소를 먼저 입력하세요', 'err'); return; }
    const btn = $('#workerTest');
    loading(btn, true);
    try {
      const r = await fetch(v + '/health', { cache: 'no-store' });
      const t = await r.text();
      if (!r.ok) throw new Error('HTTP ' + r.status);
      let j = null; try { j = JSON.parse(t); } catch (e) { }
      $('#workerState').textContent = '연결됨 · ' + (j ? JSON.stringify(j).slice(0, 120) : t.slice(0, 120));
      toast('Worker 연결 성공', 'ok');
    } catch (e) {
      $('#workerState').textContent = '연결 실패 — ' + e.message + ' (주소·배포 상태 확인)';
      toast('Worker 연결 실패', 'err');
    } finally { loading(btn, false); }
  });

  $('#clearCache').addEventListener('click', () => { BT.clearFeedCache(); toast('진단 캐시를 비웠습니다', 'ok'); });
  $('#exportData').addEventListener('click', () => {
    const data = JSON.stringify({ config: CFG, exported: new Date().toISOString() }, null, 2);
    BT.charts.downloadBlob(new Blob([data], { type: 'application/json' }), 'blog-tower-config.json');
    toast('설정 파일 저장됨', 'ok');
  });
  $('#importData').addEventListener('click', () => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      const rd = new FileReader();
      rd.onload = () => {
        try {
          const o = JSON.parse(rd.result);
          if (o.config) { CFG = Object.assign(defaultCfg(), o.config); cfgSave(CFG); applyConfig(); toast('설정을 가져왔습니다', 'ok'); }
          else throw new Error('config 키 없음');
        } catch (e) { toast('가져오기 실패: ' + e.message, 'err'); }
      };
      rd.readAsText(f);
    };
    inp.click();
  });
  $('#resetAll').addEventListener('click', async () => {
    const ok = await confirmModal('전체 초기화', '승인 코드·Worker 주소·진단 캐시가 모두 지워지고 공개 모드로 돌아갑니다. 계속할까요?');
    if (!ok) return;
    Object.keys(localStorage).filter(k => k.startsWith('bt.')).forEach(k => localStorage.removeItem(k));
    CFG = defaultCfg(); applyConfig();
    toast('초기화 완료', 'ok');
  });

  /* 게이트 */
  function showGate(on) {
    const g = $('#gate');
    g.classList.toggle('hidden', !on);
    g.setAttribute('aria-hidden', on ? 'false' : 'true');
    if (on) setTimeout(() => $('#gateCode').focus(), 60);
  }
  $('#gateForm').addEventListener('submit', e => {
    e.preventDefault();
    const v = $('#gateCode').value.trim().toUpperCase();
    const msg = $('#gateMsg');
    const c = (CFG.codes || []).find(x => x.c === v || x.c.replace(/-/g, '') === v.replace(/-/g, ''));
    if (!c) { msg.textContent = '등록되지 않은 코드입니다.'; msg.classList.remove('ok'); return; }
    if (c.exp && Date.now() > c.exp) { msg.textContent = '만료된 코드입니다. 새 코드를 받아 주세요.'; msg.classList.remove('ok'); return; }
    c.usedAt = c.usedAt || Date.now();
    cfgSave(CFG);
    sessionStorage.setItem('bt.unlocked', '1');
    state.unlocked = true;
    msg.textContent = '승인되었습니다. 입장합니다…'; msg.classList.add('ok');
    setTimeout(() => showGate(false), 420);
  });

  /* ══════════════════════════════════════
     부팅
     ══════════════════════════════════════ */
  function applyConfig() {
    lockChip();
    const savedWorker = localStorage.getItem('bt.workerUrl');
    const workerOff = savedWorker === 'off';
    $('#workerUrl').value = workerOff ? '' : (CFG.workerUrl || BT.DEFAULT_WORKER_URL || '');
    $('#workerState').textContent = workerOff
      ? '미설정 — 공개 프록시(rss2json)로 조회합니다.'
      : (CFG.workerUrl ? '설정됨 — RSS 조회가 Worker를 먼저 거칩니다.' : '기본 Worker(' + (BT.DEFAULT_WORKER_URL || '') + ')로 조회합니다.');
    renderCodes();
  }

  function boot() {
    const qs = new URLSearchParams(location.search);
    if (qs.get('admin') === '1') {
      setAdmin(true);
      switchTab('settings');
      toast('관리자 모드로 열렸습니다', 'ok');
    }
    if (sessionStorage.getItem('bt.admin') === '1') state.admin = true;
    applyConfig();
    setAdmin(isAdmin());
    if (CFG.lock && !isAdmin() && sessionStorage.getItem('bt.unlocked') !== '1') showGate(true);

    // 로고 5연타 → 관리자
    let taps = 0, tapT = 0;
    $('#brand').addEventListener('click', () => {
      const now = Date.now();
      if (now - tapT > 1200) taps = 0;
      tapT = now; taps++;
      if (taps >= 5) {
        taps = 0;
        if (!isAdmin()) { setAdmin(true); toast('관리자 모드 열림', 'ok'); switchTab('settings'); }
        else toast('이미 관리자 모드입니다');
      }
    });

    // 기본 배틀 행 + 원고 초기 상태
    initBattleRows();
    renderWrite();
    renderVariants();
    $('#svResult').innerHTML = '<p class="dim small">검색량과 문서수를 입력하면 계산됩니다.</p>';
    $('#ltResult').innerHTML = '';
    setStatus('#scanStatus', null);

    // 단축키: / 포커스
    document.addEventListener('keydown', e => {
      if (e.key === '/' && !/input|textarea/i.test(document.activeElement.tagName)) {
        e.preventDefault();
        switchTab('scan');
        $('#blogInput').focus();
      }
      if (e.key === 'Escape') { $('#modal').classList.add('hidden'); }
    });
  }

  boot();
})();
