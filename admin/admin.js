/* ═══════════════════════════════════════════════════════════
   admin.js — 관리자 콘솔 (/admin)
   · 로그인: 비밀번호의 SHA-256 해시만 코드에 있습니다(원문 없음).
   · 잠금/코드 발급: Worker(todaylog-api) + KV 로 모든 기기 동기화.
   ═══════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const API = 'https://todaylog-api.1029z.workers.dev';
  const SITE = 'https://todaylog.pages.dev';
  // 관리자 비밀번호의 SHA-256 해시 (원문은 코드·주석·커밋 어디에도 없습니다)
  const ADMIN_HASH = '63b0280dfdb862b74746e42c5541ccad11236c81c1403d5ca6a5c31b40cea6d3';
  const T_KEY = 'bt.admin.token';
  const T_EXP = 'bt.admin.exp';
  const DAY = 86400000;

  const state = { lock: false, health: null, codes: [] };

  /* ───── 유틸 ───── */
  function toast(msg, kind) {
    const wrap = $('#toastWrap');
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .2s'; }, 2100);
    setTimeout(() => el.remove(), 2500);
  }
  async function sha256hex(str) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  function token() { return sessionStorage.getItem(T_KEY) || ''; }
  function tokenAlive() {
    const exp = Number(sessionStorage.getItem(T_EXP) || 0);
    return !!token() && exp > Date.now();
  }
  async function api(path, opts) {
    opts = opts || {};
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 9000);
    const headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
    if (opts.auth) headers.Authorization = 'Bearer ' + token();
    try {
      const r = await fetch(API + path, {
        method: opts.method || 'GET',
        headers: headers,
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        cache: 'no-store',
        signal: ctl.signal
      });
      const j = await r.json().catch(() => null);
      return { status: r.status, ok: r.ok, body: j };
    } finally { clearTimeout(t); }
  }
  function niceDate(ms) {
    if (!ms) return '무기한';
    const d = new Date(ms);
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일까지';
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast('복사했습니다', 'ok'); }
    catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.left = '-9999px';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast('복사했습니다', 'ok'); } catch (e2) { toast('복사 실패 — 길게 눌러 선택하세요', 'err'); }
      ta.remove();
    }
  }
  function linkOf(code) { return SITE + '/?code=' + encodeURIComponent(code); }

  /* ───── 로그인 ───── */
  async function tryLogin(pin) {
    const h = await sha256hex(pin);
    if (h !== ADMIN_HASH) return { ok: false, reason: 'pin' };
    let r;
    try {
      r = await api('/admin/login', { method: 'POST', body: { pin: pin } });
    } catch (e) {
      return { ok: false, reason: 'network' };
    }
    if (r.ok && r.body && r.body.token) {
      sessionStorage.setItem(T_KEY, r.body.token);
      sessionStorage.setItem(T_EXP, String(Date.now() + 11 * 3600 * 1000));
      return { ok: true };
    }
    if (r.status === 429) return { ok: false, reason: 'slow' };
    if (r.status === 401) return { ok: false, reason: 'server-pin' };
    return { ok: false, reason: 'server' };
  }

  $('#loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const pin = $('#pinInput').value.trim();
    const btn = $('#loginBtn');
    const msg = $('#loginMsg');
    if (!pin) return;
    btn.disabled = true; btn.textContent = '확인 중…';
    msg.textContent = '';
    const out = await tryLogin(pin);
    btn.disabled = false; btn.textContent = '입장';
    if (out.ok) { openConsole(); return; }
    $('#pinInput').select();
    $('#login').classList.add('shake');
    setTimeout(() => $('#login').classList.remove('shake'), 400);
    msg.textContent = out.reason === 'pin' ? '비밀번호가 맞지 않습니다.'
      : out.reason === 'network' ? 'Worker에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.'
        : out.reason === 'slow' ? '시도가 너무 많습니다. 10분 뒤에 다시 시도해 주세요.'
          : out.reason === 'server-pin' ? '서버 확인에 실패했습니다(Worker ADMIN_HASH 설정 확인).'
            : '로그인할 수 없습니다. 잠시 후 다시 시도해 주세요.';
  });

  $('#btnLogout').addEventListener('click', () => {
    sessionStorage.removeItem(T_KEY);
    sessionStorage.removeItem(T_EXP);
    location.reload();
  });

  function openConsole() {
    $('#login').classList.add('hidden');
    $('#console').classList.remove('hidden');
    refreshAll();
  }

  /* ───── 상태 ───── */
  async function refreshHealth() {
    const set = (id, txt, cls) => { const el = $(id); el.textContent = txt; el.className = cls || ''; };
    let r;
    try { r = await api('/health'); } catch (e) { r = null; }
    if (!r || !r.body || !r.body.ok) {
      set('#stWorker', '연결 실패', 'bad');
      set('#stKv', '확인 불가', 'bad');
      set('#stSign', '확인 불가', 'bad');
      set('#stLock', '확인 불가', 'bad');
      $('#stNote').textContent = 'Worker(todaylog-api)에 연결할 수 없습니다. 잠금·코드 발급이 동작하지 않습니다.';
      $('#lockToggle').disabled = true;
      $('#codeGen').disabled = true;
      return false;
    }
    state.health = r.body;
    state.lock = !!r.body.lock;
    set('#stWorker', '정상', 'ok');
    set('#stKv', r.body.kv ? '연결됨' : '미연결', r.body.kv ? 'ok' : 'bad');
    set('#stSign', r.body.signed ? '준비됨' : '미설정', r.body.signed ? 'ok' : 'bad');
    set('#stLock', state.lock ? '잠금 ON' : '공개 OFF', state.lock ? 'warn' : 'ok');
    $('#stNote').textContent = !r.body.kv
      ? 'KV(BT_CODES)가 연결되지 않아 잠금 상태를 모든 기기에 동기화할 수 없습니다. Cloudflare 대시보드 → todaylog-api → Settings → Bindings 에서 KV를 연결하세요.'
      : (!r.body.signed ? 'BT_SECRET 이 설정되지 않아 초대 코드 서명·검증이 동작하지 않습니다.'
        : '모든 변경은 KV에 저장되어 방문자 기기에 즉시 반영됩니다.');
    $('#checkedAt').textContent = '확인 ' + new Date().toLocaleTimeString('ko-KR');
    $('#lockToggle').disabled = !(r.body.kv && tokenAlive());
    $('#codeGen').disabled = !(r.body.signed && r.body.kv && tokenAlive());
    renderLock();
    return true;
  }

  function renderLock() {
    const on = state.lock;
    $('#lockToggle').checked = on;
    const chip = $('#lockChip');
    chip.textContent = on ? '잠금 ON' : '공개 OFF';
    chip.className = 'chip ' + (on ? 'locked' : 'open');
    $('#lockTitle').textContent = on ? '지금은 초대 코드를 받은 사람만 사용할 수 있습니다.' : '지금은 누구나 사용할 수 있습니다(공개 모드).';
    $('#lockDesc').textContent = on
      ? '잠금을 끄면 방문자가 코드 없이 들어올 수 있습니다.'
      : '잠금을 켜면 손님 화면에 초대 코드 입력창이 뜹니다.';
  }

  $('#lockToggle').addEventListener('change', async e => {
    const want = e.target.checked;
    $('#lockToggle').disabled = true;
    const r = await api('/admin/lock', { method: 'POST', auth: true, body: { lock: want } }).catch(() => null);
    $('#lockToggle').disabled = false;
    if (!r || !r.ok) {
      toast('잠금 변경에 실패했습니다' + (r && r.status === 401 ? ' (로그인이 만료됐습니다. 다시 로그인하세요)' : ''), 'err');
      e.target.checked = !want;
      if (r && r.status === 401) needRelogin();
      return;
    }
    state.lock = !!r.body.lock;
    renderLock();
    $('#stLock').textContent = state.lock ? '잠금 ON' : '공개 OFF';
    $('#stLock').className = state.lock ? 'warn' : 'ok';
    toast(state.lock ? '잠금을 켰습니다 — 이제 초대 코드가 필요합니다' : '공개 모드로 전환했습니다', 'ok');
  });

  /* ───── 코드 ───── */
  async function loadCodes() {
    const box = $('#codeList');
    const r = await api('/admin/codes', { auth: true }).catch(() => null);
    if (!r || !r.ok) {
      if (r && r.status === 401) { needRelogin(); return; }
      box.innerHTML = '<p class="dim small">발급 내역을 불러오지 못했습니다.</p>';
      return;
    }
    const server = r.body.codes || [];
    // KV 목록 반영이 몇 초 늦을 수 있어, 방금 만든 코드(10분 이내)는 서버 목록과 합쳐 보여 준다
    const recent = (state.codes || []).filter(c => Date.now() - (c.created || 0) < 10 * 60000);
    const map = {};
    recent.concat(server).forEach(c => { map[c.code] = c; });
    state.codes = Object.keys(map).map(k => map[k]).sort((a, b) => (b.created || 0) - (a.created || 0));
    renderCodes();
  }

  function renderCodes() {
    const box = $('#codeList');
    const list = state.codes;
    $('#codesCount').textContent = list.length + '개';
    if (!list.length) {
      box.innerHTML = '<p class="dim small">발급된 코드가 없습니다. 위에서 코드를 만들면 여기에 쌓입니다.</p>';
      return;
    }
    box.innerHTML = list.map(c => {
      const expired = c.exp && Date.now() > c.exp + DAY;
      return '<div class="code-item' + (expired ? ' expired' : '') + '">' +
        '<div class="main"><div class="c">' + c.code + '</div>' +
        '<div class="m">' + (c.label ? esc(c.label) + ' · ' : '') + niceDate(c.exp) + (expired ? ' · 만료' : '') + '</div></div>' +
        '<div class="acts">' +
        '<button class="btn ghost sm" data-copy="' + c.code + '">코드</button>' +
        '<button class="btn ghost sm" data-link="' + c.code + '">링크</button>' +
        '<button class="btn danger sm" data-del="' + c.code + '">삭제</button>' +
        '</div></div>';
    }).join('');
    Array.prototype.forEach.call(box.querySelectorAll('[data-copy]'), b =>
      b.addEventListener('click', () => copy(b.dataset.copy)));
    Array.prototype.forEach.call(box.querySelectorAll('[data-link]'), b =>
      b.addEventListener('click', () => copy(linkOf(b.dataset.link))));
    Array.prototype.forEach.call(box.querySelectorAll('[data-del]'), b =>
      b.addEventListener('click', async () => {
        if (!confirm('이 코드를 삭제할까요?\n이미 링크를 받은 사람도 더 이상 들어올 수 없습니다.')) return;
        const r = await api('/admin/codes?code=' + encodeURIComponent(b.dataset.del), { method: 'DELETE', auth: true }).catch(() => null);
        if (!r || !r.ok) { toast('삭제에 실패했습니다', 'err'); if (r && r.status === 401) needRelogin(); return; }
        state.codes = state.codes.filter(c => c.code !== b.dataset.del);
        renderCodes();
        toast('코드를 삭제했습니다', 'ok');
        loadCodes();
      }));
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  $('#codeGen').addEventListener('click', async () => {
    const btn = $('#codeGen');
    const days = Number($('#codeDays').value);
    const label = $('#codeLabel').value.trim();
    btn.disabled = true; btn.textContent = '생성 중…';
    const r = await api('/admin/codes', { method: 'POST', auth: true, body: { days: days, label: label } }).catch(() => null);
    btn.disabled = false; btn.textContent = '코드 생성';
    if (!r || !r.ok || !r.body.code) {
      toast('코드 생성에 실패했습니다', 'err');
      if (r && r.status === 401) needRelogin();
      return;
    }
    const code = r.body.code, exp = r.body.exp;
    const box = $('#newCode');
    box.classList.remove('hidden');
    box.innerHTML = '<div class="c">' + code + '</div>' +
      '<div class="l">' + esc(linkOf(code)) + '</div>' +
      '<div class="meta">' + niceDate(exp) + (label ? ' · ' + esc(label) : '') + '</div>' +
      '<div class="row" style="margin-top:12px">' +
      '<button class="btn primary sm" id="copyLink">링크 복사</button>' +
      '<button class="btn ghost sm" id="copyCode">코드만 복사</button>' +
      '<button class="btn ghost sm" id="openLink">미리 열기</button>' +
      '</div>';
    $('#copyLink').addEventListener('click', () => copy(linkOf(code)));
    $('#copyCode').addEventListener('click', () => copy(code));
    $('#openLink').addEventListener('click', () => window.open(linkOf(code), '_blank', 'noopener'));
    $('#codeLabel').value = '';
    // KV 목록 반영이 조금 늦을 수 있어 방금 만든 코드를 목록에 바로 넣어 준다
    if (!state.codes.some(c => c.code === code)) {
      state.codes.unshift({ code: code, label: label, exp: exp, created: Date.now() });
      renderCodes();
    }
    toast('초대 코드를 만들었습니다', 'ok');
  });

  $('#codeRefresh').addEventListener('click', loadCodes);
  $('#codePurge').addEventListener('click', async () => {
    const dead = state.codes.filter(c => c.exp && Date.now() > c.exp + DAY);
    if (!dead.length) { toast('만료된 코드가 없습니다', 'ok'); return; }
    if (!confirm('만료된 코드 ' + dead.length + '개를 정리할까요?')) return;
    for (const c of dead) {
      await api('/admin/codes?code=' + encodeURIComponent(c.code), { method: 'DELETE', auth: true }).catch(() => null);
    }
    toast('만료 코드 ' + dead.length + '개를 정리했습니다', 'ok');
    state.codes = state.codes.filter(c => !(c.exp && Date.now() > c.exp + DAY));
    renderCodes();
    loadCodes();
  });

  function needRelogin() {
    sessionStorage.removeItem(T_KEY);
    sessionStorage.removeItem(T_EXP);
    toast('로그인이 만료됐습니다. 다시 입력해 주세요.', 'err');
    setTimeout(() => location.reload(), 1200);
  }

  async function refreshAll() {
    const ok = await refreshHealth();
    if (ok) loadCodes();
  }

  /* ───── 부팅 ───── */
  if (tokenAlive()) openConsole();
  else { $('#login').classList.remove('hidden'); $('#pinInput').focus(); }
})();
