/* ═══════════════════════════════════════════════════════════
   app.js — 손님 화면 (진단 · 경쟁 DNA · 원고 · 블루오션)
   관리자 기능은 /admin 전용 콘솔로 완전히 분리되어 있습니다.
   ═══════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const BT = window.BT;
  const $ = s => document.querySelector(s);
  const $$ = s => Array.prototype.slice.call(document.querySelectorAll(s));
  const esc = BT.esc;
  const API = BT.DEFAULT_WORKER_URL;

  const state = { scan: null, battle: [], galaxy: null };

  /* ─────────── 토스트/모달/복사 ─────────── */
  function toast(msg, kind) {
    const wrap = $('#toastWrap');
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transform = 'translateY(6px)'; el.style.transition = 'opacity .2s,transform .2s'; }, 1900);
    setTimeout(() => el.remove(), 2300);
  }
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast('복사했습니다 · ' + (text.length > 30 ? text.slice(0, 30) + '…' : text), 'ok');
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.left = '-9999px';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast('복사했습니다', 'ok'); } catch (e2) { toast('복사 실패 — 길게 눌러 선택하세요', 'err'); }
      ta.remove();
    }
  }
  function setStatus(el, html, kind) {
    const box = typeof el === 'string' ? $(el) : el;
    if (!html) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    box.className = 'scan-status ' + (kind || '');
    box.innerHTML = html;
    box.classList.remove('hidden');
  }
  function loading(btn, on) { btn.classList.toggle('loading', !!on); btn.disabled = !!on; }
  function spinner(txt) { return '<span class="spin-mini"></span><span>' + esc(txt) + '</span>'; }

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

  /* ══════════════════════════════════════
     1. X-Ray 진단
     ══════════════════════════════════════ */
  $('#scanForm').addEventListener('submit', e => {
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
    if ($('#scanEmpty')) $('#scanEmpty').style.display = 'none';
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
      setStatus('#scanStatus', '✅ <b>' + esc(a.meta.title || a.id) + '</b> · ' + a.count + '편 수신 · 경로: ' + esc(feed.source) +
        (a.tagStats.available ? '' : ' · 태그 미수집(XML 붙여넣기로 보완)'), 'ok');
      renderKeywordTable();
      toast('진단 완료 · 총점 ' + a.total + ' (' + a.grade + ')', 'ok');
    } catch (err) {
      const detail = err && err.detail ? '<div class="tiny" style="margin-top:6px;opacity:.8">' + err.detail.map(esc).join('<br>') + '</div>' : '';
      setStatus('#scanStatus',
        '⚠️ <b>RSS를 가져오지 못했습니다.</b> 브라우저·프록시 차단이거나, ID 오타·비공개/휴면 블로그일 수 있습니다.<br>' +
        '<span class="tiny">아래 <b>XML 직접 붙여넣기</b>로 바로 진단할 수 있습니다 — <a href="' + esc(BT.rssUrl(id)) + '" target="_blank" rel="noopener">RSS 원문 열기</a> → Ctrl+A → 복사 → 붙여넣기.</span>' + detail, 'error');
      $('#pasteBox').classList.remove('hidden');
    } finally {
      loading(btn, false);
    }
  }

  function ring(total) {
    const C0 = 2 * Math.PI * 50;
    return '<div class="score-ring">' +
      '<svg viewBox="0 0 120 120"><defs><linearGradient id="gradScore" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#22c55e"/><stop offset="1" stop-color="#2563eb"/></linearGradient></defs>' +
      '<circle class="track" cx="60" cy="60" r="50"/>' +
      '<circle class="bar" cx="60" cy="60" r="50" stroke-dasharray="' + C0.toFixed(1) + '" stroke-dashoffset="' + C0.toFixed(1) + '" data-target="' + (C0 * (1 - total / 100)).toFixed(1) + '" style="stroke:url(#gradScore)"/></svg>' +
      '<div class="num">' + total + '<small>/100</small></div></div>';
  }
  function animateRing() {
    $$('.score-ring .bar, .dial .bar').forEach(c => {
      const t = c.getAttribute('data-target');
      if (t == null) return;
      requestAnimationFrame(() => { c.style.strokeDashoffset = t; });
    });
  }
  function gradeColor(g) {
    return g === 'S' ? '#059669' : g === 'A' ? '#2563eb' : g === 'B' ? '#d97706' : g === 'C' ? '#ea580c' : '#e11d48';
  }
  function meterClass(v) { return v >= 70 ? 'good' : v >= 45 ? '' : v >= 28 ? 'warn' : 'bad'; }

  function diagCard(a) {
    const down = a.diag.top.map(t =>
      '<div class="diag-item"><span class="k">' + esc(t.name) + ' ' + t.score + '</span>' +
      '<span class="t">' + esc(t.text) + '</span></div>').join('');
    const up = a.diag.good.map(t =>
      '<div class="diag-item"><span class="k">' + esc(t.name) + ' ' + t.score + '</span>' +
      '<span class="t">' + esc(t.text) + '</span></div>').join('');
    const fix = a.diag.top[0]
      ? '<div class="diag-fix"><b>먼저 할 일 —</b> ' + esc(a.diag.top[0].fix) + '</div>' : '';
    return '<div class="card">' +
      '<div class="hero">' +
      '<div class="who">' +
      '<h3>' + esc(a.meta.title || a.id) + '</h3>' +
      '<div class="id">blog.naver.com/' + esc(a.id) + '</div>' +
      '<div class="badges">' +
      '<span class="badge violet">주 ' + a.perWeek + '회 발행</span>' +
      '<span class="badge">최근 ' + a.count + '편 · ' + a.spanDays + '일</span>' +
      '<span class="badge">평균 제목 ' + a.titleStats.avgLen + '자</span>' +
      '<span class="badge">' + (a.tagStats.available ? '태그 ' + a.tagStats.total + '종' : '카테고리 ' + a.cats.length + '개') + '</span>' +
      '<span class="badge green">' + a.grade + '등급</span>' +
      '</div></div>' +
      '<div class="score-big">' + ring(a.total) +
      '<div class="row" style="gap:6px">' +
      '<button class="btn primary sm" id="btnReport">리포트 PNG</button>' +
      '<button class="btn ghost sm" id="btnCopySummary">요약 복사</button>' +
      '</div></div></div>' +
      '<div class="divider"></div>' +
      '<div class="diag-head"><h3>종합 진단</h3><span class="grade-pill">' + a.total + '점 · ' + a.grade + '등급</span></div>' +
      '<p class="diag-line">' + esc(a.diag.headline) + '</p>' +
      '<div class="diag-grid">' +
      '<div class="diag-block down"><h4>점수를 깎아먹는 Top 2</h4>' + down + '</div>' +
      '<div class="diag-block up"><h4>지금 잘하고 있는 Top 2</h4>' + up + '</div>' +
      '</div>' + fix +
      '</div>';
  }

  function axisCards(a) {
    return a.axes.map(ax => {
      const items = ax.items.map(it => {
        const ratio = it.max ? it.got / it.max : 0;
        const plus = ratio >= 0.75;
        return '<div class="axis-item">' +
          '<span class="tag ' + (plus ? 'plus' : 'minus') + '">' + (plus ? '+' + it.got : '-' + it.lost) + '</span>' +
          '<span class="txt">' + esc(it.text) + (it.detail ? ' <i>· ' + esc(it.detail) + '</i>' : '') + '</span></div>';
      }).join('');
      return '<div class="axis-card">' +
        '<div class="axis-top"><span class="name">' + esc(ax.name) + '</span>' +
        '<span class="meter ' + meterClass(ax.score) + '"><i style="width:' + ax.score + '%"></i></span>' +
        '<span class="val">' + ax.score + '</span></div>' +
        '<div class="axis-items">' + items + '</div>' +
        '<div class="axis-fix"><b>처방 —</b> ' + esc(ax.fix) + '</div>' +
        '</div>';
    }).join('');
  }

  function goldenCard(a) {
    const g = a.golden;
    if (!g || !g.timed) {
      return '<div class="card"><div class="card-head"><h3>발행 골든타임</h3><span class="dim tiny">요일 · 시간대</span></div>' +
        '<p class="dim small">' + esc(g ? g.note : '이 RSS에는 발행 시각이 없습니다.') + '</p></div>';
    }
    const maxDow = Math.max.apply(null, g.dow.map(d => d.n)) || 1;
    const topDow = g.bestDow ? g.bestDow.day : -1;
    const dowHtml = g.dow.map(d => {
      const pct = Math.round(d.n / maxDow * 100);
      return '<div class="dowbar' + (d.day === topDow && d.n > 0 ? ' top' : '') + '">' +
        '<div class="bar-wrap"><div class="bar" style="height:' + Math.max(pct, d.n ? 8 : 2) + '%"></div></div>' +
        '<span class="n">' + (d.n || '·') + '</span><span class="d">' + d.label + '</span></div>';
    }).join('');
    const maxHour = Math.max.apply(null, g.hours) || 1;
    const hourHtml = g.hours.map((v, h) => {
      const pct = Math.round(v / maxHour * 100);
      return '<div class="hourbar' + (h === g.topHour && v > 0 ? ' top' : '') + '"><i style="height:' + Math.max(pct, v ? 6 : 2) + '%"></i></div>';
    }).join('');
    const slotHtml = g.slots.map(s => {
      const top = g.bestSlot && g.bestSlot.key === s.key && s.n > 0;
      return '<div class="slotchip' + (top ? ' top' : '') + '"><div class="r">' + s.range + '</div>' +
        '<div class="nm">' + s.name + '</div><div class="c">' + s.n + '편' + (top ? ' · 최다' : '') + '</div></div>';
    }).join('');
    return '<div class="card">' +
      '<div class="card-head"><h3>발행 골든타임</h3><span class="dim tiny">발행 시각이 있는 ' + g.timed + '편 · KST 기준</span></div>' +
      '<div class="golden-grid">' +
      '<div><div class="dowbars">' + dowHtml + '</div></div>' +
      '<div><div class="hourbars">' + hourHtml + '</div>' +
      '<div class="hourlabels"><span>0시</span><span>6시</span><span>12시</span><span>18시</span><span>23시</span></div>' +
      '<div class="slotchips">' + slotHtml + '</div></div>' +
      '</div>' +
      '<div class="golden-note">' + esc(g.note) + (g.topHourN >= 2 ? ' 가장 많이 올린 시각은 ' + g.topHour + '시대(' + g.topHourN + '편)입니다.' : '') + '</div>' +
      '</div>';
  }

  function renderScan(a) {
    const labels = a.axes.map(x => x.name);
    const vals = a.axes.map(x => x.score);
    const radar = BT.charts.radarSVG([{ name: a.meta.title || a.id, values: vals, color: '#2563eb' }], labels);
    const top5 = a.scored.slice(0, 5);
    const low5 = a.scored.slice(-5).reverse();

    const sig = [
      { t: '숫자 포함', v: a.titleStats.num, d: '제목에 숫자가 있으면 목록에서 눈에 먼저 들어옵니다. 50% 이상이면 좋은 신호.' },
      { t: '연도 포함', v: a.titleStats.year, d: '“2026” 같은 연도는 최신 정보 신호입니다. 정보성 글은 50% 이상을 권장합니다.' },
      { t: '구분자 사용', v: a.titleStats.sep, d: '｜ · : 등으로 주제와 핵심을 나누면 검색어 매칭이 또렷해집니다.' },
      { t: '탐색 의도', v: a.titleStats.intent, d: '방법·순위·비교·얼마·이유 같은 단어가 검색 유입형 제목의 핵심입니다.' }
    ];

    const html = diagCard(a) +
      '<div class="card" style="margin-top:18px">' +
      '<div class="card-head"><h3>6축 건강도 — 점수 근거</h3><span class="dim tiny">' + a.total + ' / 100 · 항목별 가점·감점 합계</span></div>' +
      '<div class="split">' +
      '<div class="radar-wrap">' + radar +
      '<div class="signals" style="margin-top:14px">' + sig.map(s =>
        '<div class="signal"><div class="top"><span class="t">' + s.t + '</span><span class="p" style="color:' + (s.v >= 60 ? '#059669' : s.v >= 35 ? '#d97706' : '#e11d48') + '">' + s.v + '%</span></div>' +
        '<span class="meter ' + meterClass(s.v) + '"><i style="width:' + s.v + '%"></i></span>' +
        '<div class="m">' + s.d + '</div></div>').join('') + '</div>' +
      '</div>' +
      '<div class="axes">' + axisCards(a) + '</div>' +
      '</div></div>' +

      goldenCard(a) +

      '<div class="card">' +
      '<div class="card-head"><h3>발행 리듬 · 12주 히트맵</h3><span class="dim tiny">최근 12주 · 최대 4편/일</span></div>' +
      '<div class="heat-flex">' +
      '<div class="heatwrap">' + BT.charts.heatmapSVG(a.heat) + '</div>' +
      '<div class="heat-stats">' +
      '<div class="hs"><span>평균 발행 간격</span><b>' + (a.count > 1 ? (a.spanDays / (a.count - 1) >= 1 ? (a.spanDays / (a.count - 1)).toFixed(1) + '일' : Math.round(a.spanDays * 24 / (a.count - 1)) + '시간') : '-') + '</b></div>' +
      '<div class="hs"><span>발행한 날</span><b>' + a.activeDays + ' / ' + a.spanDays + '일</b></div>' +
      '<div class="hs"><span>연속 발행</span><b style="color:' + (a.streak >= 3 ? '#059669' : 'inherit') + '">' + a.streak + '일</b></div>' +
      '<div class="hs"><span>주제 집중도</span><b>' + Math.round(a.topCatShare * 100) + '%</b></div>' +
      '<div class="heat-scale"><span class="dim tiny">적음</span><i style="background:#eef2f7"></i><i style="background:#dbeafe"></i><i style="background:#93c5fd"></i><i style="background:#3b82f6"></i><i style="background:#1d4ed8"></i><span class="dim tiny">많음</span></div>' +
      '</div></div>' +
      '<p class="dim tiny" style="margin-top:10px">네이버 RSS는 최근 22편까지만 제공합니다. 히트맵은 수집된 기간만 채워집니다.</p>' +
      '</div>' +

      '<div class="grid-2">' +
      '<div class="card"><div class="card-head"><h3>제목 점수 TOP 5</h3></div><div class="postlist">' +
      top5.map((s, i) => postRow(s, i + 1)).join('') + '</div></div>' +
      '<div class="card"><div class="card-head"><h3>개선이 필요한 글</h3></div><div class="postlist">' +
      low5.map((s, i) => postRow(s, i + 1)).join('') + '</div></div>' +
      '</div>' +

      '<div class="card">' +
      '<div class="card-head"><h3>키워드 지도</h3><span class="dim tiny">끌어서 옮기기 · 누르면 블루오션 랩으로</span></div>' +
      '<div class="galaxy-box">' +
      '<canvas id="galaxyCanvas" aria-label="키워드 지도"></canvas>' +
      '<div class="galaxy-hud">키워드 <b id="gNodes">0</b> · 연결 <b id="gLinks">0</b></div>' +
      '<div class="galaxy-tip" id="galaxyTip"></div>' +
      '</div>' +
      '<div class="chip-cloud" style="margin-top:12px">' + a.keywords.top.slice(0, 14).map(k =>
        '<span class="kchip" data-kw="' + esc(k.word) + '">' + esc(k.word) + ' <b style="color:#2563eb">' + k.score.toFixed(0) + '</b></span>').join('') + '</div>' +
      '</div>';

    $('#scanResult').innerHTML = html;
    animateRing();
    $('#btnReport').addEventListener('click', saveReport);
    $('#btnCopySummary').addEventListener('click', () => copy(BT.summaryText(a)));
    initGalaxy(a);
    $$('#scanResult .kchip').forEach(c => c.addEventListener('click', () => {
      $('#ltSeed').value = c.dataset.kw;
      switchTab('keyword');
      runLongtail();
    }));
  }

  function postRow(s, rank) {
    const cls = s.score >= 70 ? 'hi' : s.score >= 45 ? 'mid' : 'lo';
    const badges = (s.badges || []).map(b => '<span class="pb ' + (b.ok ? 'ok' : 'no') + '">' + esc(b.t) + '</span>').join('');
    return '<div class="postrow"><span class="rank">' + rank + '</span>' +
      '<span class="ti"><a href="' + esc(s.post.link) + '" target="_blank" rel="noopener" title="' + esc(s.post.title) + '">' + esc(s.post.title) + '</a>' +
      '<div class="pbadges">' + badges + '</div></span>' +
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
      BT.charts.downloadBlob(blob, 'todaylog-' + a.id + '-' + BT.ymd(Date.now()).replace(/-/g, '') + '.png');
      toast('리포트 카드를 저장했습니다', 'ok');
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
    if (!document.hidden) g.show();
    $('#gNodes').textContent = Math.min(a.keywords.top.length, 28);
    $('#gLinks').textContent = a.keywords.links.length;
  }
  document.addEventListener('visibilitychange', () => {
    if (!state.galaxy) return;
    if (document.hidden) state.galaxy.hide();
    else if ($('#tab-scan').classList.contains('active')) state.galaxy.show();
  });

  /* ══════════════════════════════════════
     2. 경쟁 DNA
     ══════════════════════════════════════ */
  function battleRowHTML(i, val, removable) {
    return '<div class="battle-row' + (i === 0 ? ' mine' : '') + '">' +
      '<span class="idx">' + (i === 0 ? '나' : i) + '</span>' +
      '<input type="text" data-bidx="' + i + '" placeholder="' + (i === 0 ? '내 블로그 ID' : '경쟁 블로그 ID ' + i) + '" value="' + esc(val || '') + '" spellcheck="false">' +
      (removable ? '<button class="btn ghost sm" data-del="' + i + '" title="삭제">✕</button>' : '<span style="width:34px"></span>') +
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
      setStatus('#battleStatus', '⚠️ ' + esc(e.message) + '<div class="tiny" style="margin-top:5px;opacity:.85">' + results.filter(r => r.error).map(r => esc(r.id) + ': ' + esc(r.message)).join('<br>') + '</div>', 'error');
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
      '<span class="idx" style="background:' + BT.charts.PALETTE[i % 5] + '18;color:' + BT.charts.PALETTE[i % 5] + '">' + (i === 0 ? '나' : i) + '</span>' +
      '<div><b style="font-size:13px">' + esc(b.meta.title || b.id) + '</b><div class="dim tiny">주 ' + b.perWeek + '회 · ' + b.count + '편 · 총점 ' + b.total + ' (' + b.grade + ')</div></div>' +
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
    const C0 = 2 * Math.PI * 50;
    const bar = $('#wDialBar');
    bar.setAttribute('stroke-dasharray', C0.toFixed(1));
    if (blank) {
      $('#wCount').textContent = '0자 · 0문단';
      $('#wScore').textContent = '0';
      $('#wGrade').textContent = '—';
      $('#wGrade').style.color = 'inherit';
      $('#wVerdict').textContent = '제목과 본문을 입력하면 실시간으로 채점합니다.';
      bar.style.strokeDashoffset = C0.toFixed(1);
      $('#wBars').innerHTML = '';
      $('#wRisks').innerHTML = '<div class="risk"><span class="lvl">대기</span><div><b>본문을 붙여넣으면 위험 신호를 스캔합니다</b><div class="dim tiny">키워드 과다 반복 · 과장 표현 · 외부 링크 · 문단 호흡 · 중복 문장</div></div></div>';
      return;
    }
    const r = BT.scanManuscript(WR.title.value, WR.kw.value, WR.body.value);
    $('#wCount').textContent = BT.fmt(r.chars) + '자 · ' + r.paraCount + '문단' + (WR.body.value ? ' · 문단 평균 ' + r.avgPara + '자' : '');
    $('#wScore').textContent = r.total;
    $('#wGrade').textContent = '등급 ' + r.grade;
    $('#wGrade').style.color = gradeColor(r.grade);
    $('#wVerdict').textContent = r.verdict;
    bar.style.strokeDashoffset = (C0 * (1 - r.total / 100)).toFixed(1);
    bar.style.stroke = r.total >= 72 ? 'url(#gradDial)' : r.total >= 45 ? '#d97706' : '#e11d48';
    $('#wBars').innerHTML = r.bars.map(b =>
      '<div class="axis-top"><span class="name">' + b.name + '</span><span class="meter ' + meterClass(b.score) + '"><i style="width:' + b.score + '%"></i></span><span class="val">' + b.score + '</span></div>').join('') +
      '<div class="axis-top"><span class="name">키워드 밀도</span><span class="meter ' + (r.density > 4.5 ? 'bad' : r.density > 3 ? 'warn' : 'good') + '"><i style="width:' + Math.min(100, r.density * 16) + '%"></i></span><span class="val">' + r.density + '</span></div>';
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
     4. 블루오션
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
      '<span class="kchip" data-copy="' + esc(out.join('\n')) + '" style="border-color:#bfe9d4;color:#047857">전체 복사</span>';
    $$('#ltResult .kchip').forEach(c => c.addEventListener('click', () => copy(c.dataset.copy)));
  }
  $('#ltRun').addEventListener('click', runLongtail);
  $('#ltSeed').addEventListener('keydown', e => { if (e.key === 'Enter') runLongtail(); });

  function runSat() {
    const r = BT.saturation($('#svVolume').value, $('#svDocs').value);
    const box = $('#svResult');
    if (!r) { box.innerHTML = '<p class="dim small">검색량과 문서수를 입력하면 계산됩니다.</p>'; return; }
    const pos = Math.max(3, Math.min(97, r.index));
    box.innerHTML = '<div class="row" style="justify-content:space-between"><b style="font-size:16px;color:' + (r.color === 'blue' ? '#059669' : r.color === 'mid' ? '#d97706' : '#e11d48') + '">' + r.grade + '</b>' +
      '<span class="dim tiny">지수 ' + r.index + ' · 비율 ' + (r.ratio * 100).toFixed(2) + '%</span></div>' +
      '<div class="sv-gauge"><i style="left:' + pos + '%"></i></div>' +
      '<p class="small" style="margin:10px 0 0;color:#334155">' + esc(r.advice) + '</p>';
  }
  ['#svVolume', '#svDocs'].forEach(s => $(s).addEventListener('input', runSat));

  /* ══════════════════════════════════════
     초대 코드 게이트 (전역 잠금 · 서명 코드)
     ══════════════════════════════════════ */
  const PASS_KEY = 'bt.pass';

  async function apiGet(path, ms) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms || 7000);
    try {
      const r = await fetch(API + path, { cache: 'no-store', signal: ctl.signal });
      const j = await r.json().catch(() => null);
      return { ok: r.ok, status: r.status, body: j };
    } finally { clearTimeout(t); }
  }

  function normCode(v) {
    let s = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (s.indexOf('BT') !== 0) s = 'BT' + s;
    const b = s.slice(2);
    if (b.length !== 16) return String(v || '').trim().toUpperCase();
    return 'BT-' + b.slice(0, 4) + '-' + b.slice(4, 8) + '-' + b.slice(8, 12) + '-' + b.slice(12, 16);
  }
  function loadPass() {
    try { return JSON.parse(localStorage.getItem(PASS_KEY) || 'null'); } catch (e) { return null; }
  }
  function savePass(code, exp) {
    try { localStorage.setItem(PASS_KEY, JSON.stringify({ code: code, exp: exp || 0, at: Date.now() })); } catch (e) { }
  }
  function showGate(msg) {
    const g = $('#gate');
    g.classList.remove('hidden');
    g.setAttribute('aria-hidden', 'false');
    if (msg) { $('#gateMsg').textContent = msg; $('#gateMsg').classList.remove('ok'); }
    setTimeout(() => { const el = $('#gateCode'); if (el) el.focus(); }, 80);
  }
  function hideGate() {
    const g = $('#gate');
    g.classList.add('hidden');
    g.setAttribute('aria-hidden', 'true');
  }
  function cleanUrl() {
    try { history.replaceState(null, '', location.pathname); } catch (e) { }
  }
  const REASON = {
    expired: '만료됐습니다', revoked: '사용이 중지됐습니다', invalid: '올바르지 않습니다',
    format: '형식이 올바르지 않습니다', unknown: '확인할 수 없습니다'
  };

  async function unlockByCode(code) {
    try {
      const r = await apiGet('/verify?code=' + encodeURIComponent(code));
      const b = r.body || {};
      if (b.ok) { savePass(b.code || code, b.exp || 0); hideGate(); cleanUrl(); toast('승인되었습니다. 입장합니다.', 'ok'); return true; }
      return { reason: b.reason || 'unknown' };
    } catch (e) {
      return { reason: 'network' };
    }
  }

  $('#gateForm').addEventListener('submit', async e => {
    e.preventDefault();
    const raw = $('#gateCode').value.trim();
    if (!raw) return;
    const btn = $('#gateBtn');
    const msg = $('#gateMsg');
    loading(btn, true);
    msg.classList.remove('ok');
    msg.textContent = '확인 중…';
    const out = await unlockByCode(normCode(raw));
    loading(btn, false);
    if (out === true) { msg.textContent = '승인되었습니다. 입장합니다…'; msg.classList.add('ok'); return; }
    if (out.reason === 'network') { msg.textContent = '지금은 코드를 확인할 수 없습니다. 잠시 후 다시 시도해 주세요.'; return; }
    msg.textContent = '이 코드는 ' + (REASON[out.reason] || '확인할 수 없습니다') + '. 새 코드를 받아 주세요.';
    $('#gateCode').select();
  });

  async function gateCheck() {
    const qs = new URLSearchParams(location.search);
    const codeParam = (qs.get('code') || '').trim();
    let st;
    try {
      const r = await apiGet('/state', 5000);
      st = r.body;
    } catch (e) { return; } // 확인이 안 되면 공개 모드로 동작(fail-open)
    if (!st || !st.ok) return;
    if (!st.lock) { if (codeParam) cleanUrl(); return; }
    if (codeParam) {
      const out = await unlockByCode(normCode(codeParam));
      if (out !== true) showGate('이 초대 링크는 ' + (REASON[out.reason] || '확인할 수 없습니다') + '. 새 코드를 받아 주세요.');
      return;
    }
    const pass = loadPass();
    if (pass && pass.code) {
      if (pass.exp && Date.now() > pass.exp + 86400000) { /* 만료 — 다시 확인 */ }
      else {
        const out = await unlockByCode(pass.code);
        if (out === true) return;
      }
    }
    showGate('');
  }

  /* ══════════════════════════════════════
     부팅
     ══════════════════════════════════════ */
  function boot() {
    initBattleRows();
    renderWrite();
    renderVariants();
    $('#svResult').innerHTML = '<p class="dim small">검색량과 문서수를 입력하면 계산됩니다.</p>';
    $('#ltResult').innerHTML = '';
    setStatus('#scanStatus', null);
    gateCheck();

    document.addEventListener('keydown', e => {
      if (e.key === '/' && !/input|textarea/i.test(document.activeElement.tagName)) {
        e.preventDefault();
        switchTab('scan');
        $('#blogInput').focus();
      }
      if (e.key === 'Escape') $('#modal').classList.add('hidden');
    });
  }

  boot();
})();
