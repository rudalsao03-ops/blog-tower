/**
 * 오늘의기록 · Cloudflare Worker  (todaylog-api)
 * ─────────────────────────────────────────────────────────────
 *  ① RSS 중계      — 네이버 RSS는 CORS 헤더가 없어 브라우저에서 직접 못 읽습니다.
 *  ② 전역 잠금     — KV(`BT_CODES`)에 잠금 상태를 두어 모든 방문자 기기에 동기화.
 *  ③ 서명 초대코드 — 만료일과 서명(HMAC-SHA256)이 코드 안에 들어 있어
 *                    DB 조회 없이 어느 브라우저에서든 검증됩니다.
 *  ④ 관리자 API    — PIN 로그인 → 서명 토큰(12시간)으로 잠금·코드 발급 관리.
 *
 * 바인딩 / 환경 변수
 *  BT_CODES    : KV 네임스페이스 (잠금 상태 · 발급 내역 · 폐기 목록)   [필수]
 *  BT_SECRET   : 코드·토큰 서명 비밀키 (임의의 긴 문자열)             [필수]
 *  ADMIN_HASH  : 관리자 PIN의 SHA-256 해시(hex, 소문자)               [필수]
 *
 * 엔드포인트
 *  GET    /health                → { ok, kv, lock, signed, adminReady }
 *  GET    /state                 → { lock }                       (방문자용, 캐시 없음)
 *  GET    /verify?code=BT-…      → { ok, exp } | { ok:false, reason }
 *  POST   /admin/login           { pin }          → { token }
 *  POST   /admin/lock            { lock }         → { lock }
 *  GET    /admin/codes           → { codes:[{ code, label, exp, created }] }
 *  POST   /admin/codes           { days, label }  → { code, exp }
 *  DELETE /admin/codes?code=…    → { ok }         (폐기 + 목록에서 삭제)
 *  GET    /rss?id=rudalsao | /rss?url=https://rss.blog.naver.com/xxx.xml
 */

const ALLOW_HOSTS = ['rss.blog.naver.com'];
const B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TOKEN_TTL = 12 * 3600 * 1000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization,x-bt-code',
  'Access-Control-Max-Age': '86400'
};

const enc = new TextEncoder();

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: Object.assign({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }, CORS)
  });
}

/* ───────── 서명 도구 ───────── */
async function hmacHex(env, msg) {
  const key = await crypto.subtle.importKey(
    'raw', enc.encode(String(env.BT_SECRET || '')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const buf = await crypto.subtle.sign('HMAC', key, enc.encode(msg));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}
async function sha256Hex(s) {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(String(s)));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}
function b32num(n, len) {
  let s = '';
  n = Math.max(0, Math.floor(n));
  while (s.length < len) { s = B32[n % 32] + s; n = Math.floor(n / 32); }
  return s;
}
function b32dec(s) {
  let n = 0;
  for (const ch of s) {
    const i = B32.indexOf(ch);
    if (i < 0) return -1;
    n = n * 32 + i;
  }
  return n;
}
function randB32(len) {
  const a = new Uint8Array(len);
  crypto.getRandomValues(a);
  return Array.from(a).map(b => B32[b % 32]).join('');
}
// HMAC hex → 코드용 알파벳(A~P) 8자 = 32bit
function sigOf(hex, len) {
  let s = '';
  for (let i = 0; i < (len || 8); i++) s += 'ABCDEFGHIJKLMNOP'[parseInt(hex[i], 16)];
  return s;
}
function sameStr(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
const DAY = 86400000;

async function mintCode(env, days) {
  const exp = days ? Math.floor((Date.now() + days * DAY) / DAY) : 1048575; // 1048575 = 무기한
  const payload = b32num(exp, 4) + randB32(4);
  const sig = sigOf(await hmacHex(env, 'code:' + payload), 8);
  const raw = payload + sig;
  const code = 'BT-' + raw.slice(0, 4) + '-' + raw.slice(4, 8) + '-' + raw.slice(8, 12) + '-' + raw.slice(12, 16);
  return { code: code, exp: exp === 1048575 ? 0 : exp * DAY };
}

async function verifyCode(env, input) {
  const code = String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.indexOf('BT') !== 0) return { ok: false, reason: 'format' };
  const body = code.slice(2);
  if (body.length !== 16) return { ok: false, reason: 'format' };
  const payload = body.slice(0, 8);
  const sig = body.slice(8, 16);
  const days = b32dec(payload.slice(0, 4));
  if (days < 0) return { ok: false, reason: 'format' };
  const expect = sigOf(await hmacHex(env, 'code:' + payload), 8);
  if (!sameStr(sig, expect)) return { ok: false, reason: 'invalid' };
  const exp = days === 1048575 ? 0 : days * DAY;
  if (exp && Date.now() > exp + DAY) return { ok: false, reason: 'expired' };
  const full = 'BT-' + body.slice(0, 4) + '-' + body.slice(4, 8) + '-' + body.slice(8, 12) + '-' + body.slice(12, 16);
  if (env.BT_CODES) {
    const rev = await env.BT_CODES.get('rev:' + full);
    if (rev) return { ok: false, reason: 'revoked' };
  }
  return { ok: true, exp: exp, code: full };
}

async function mintToken(env) {
  const exp = Date.now() + TOKEN_TTL;
  const sig = (await hmacHex(env, 'admin:' + exp)).slice(0, 40);
  return exp.toString(36) + '.' + sig;
}
async function checkToken(env, token) {
  if (!token || token.indexOf('.') < 0) return false;
  const p = String(token).split('.');
  const exp = parseInt(p[0], 36);
  if (!exp || Date.now() > exp) return false;
  const sig = (await hmacHex(env, 'admin:' + exp)).slice(0, 40);
  return sameStr(p[1], sig);
}
function bearer(request) {
  const h = request.headers.get('Authorization') || '';
  return h.replace(/^Bearer\s+/i, '').trim();
}

async function readLock(env) {
  if (!env.BT_CODES) return false;
  const v = await env.BT_CODES.get('lock');
  return v === '1';
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    try {
      /* ── 상태 ── */
      if (url.pathname === '/health') {
        const lock = await readLock(env);
        return json({
          ok: true, service: 'todaylog', kv: !!env.BT_CODES,
          signed: !!env.BT_SECRET, adminReady: !!env.ADMIN_HASH,
          lock: lock, time: new Date().toISOString()
        });
      }
      if (url.pathname === '/state') {
        return json({ ok: true, lock: await readLock(env) });
      }
      if (url.pathname === '/verify') {
        if (!env.BT_SECRET) return json({ ok: false, reason: 'nosecret' }, 500);
        const st = await verifyCode(env, url.searchParams.get('code') || request.headers.get('x-bt-code'));
        return json(st, st.ok ? 200 : 401);
      }

      /* ── 관리자 ── */
      if (url.pathname === '/admin/login' && request.method === 'POST') {
        if (!env.BT_SECRET || !env.ADMIN_HASH) return json({ ok: false, reason: 'setup' }, 503);
        const body = await request.json().catch(() => ({}));
        const pin = String(body.pin || '').trim();
        const ip = request.headers.get('cf-connecting-ip') || 'anon';
        if (env.BT_CODES) {
          const tries = parseInt(await env.BT_CODES.get('rl:' + ip) || '0', 10);
          if (tries >= 10) return json({ ok: false, reason: 'slow' }, 429);
          if (!sameStr(await sha256Hex(pin), env.ADMIN_HASH)) {
            await env.BT_CODES.put('rl:' + ip, String(tries + 1), { expirationTtl: 600 });
            return json({ ok: false, reason: 'pin' }, 401);
          }
          await env.BT_CODES.delete('rl:' + ip);
        } else if (!sameStr(await sha256Hex(pin), env.ADMIN_HASH)) {
          return json({ ok: false, reason: 'pin' }, 401);
        }
        return json({ ok: true, token: await mintToken(env) });
      }

      if (url.pathname.indexOf('/admin/') === 0) {
        if (!(await checkToken(env, bearer(request)))) return json({ ok: false, reason: 'auth' }, 401);
        if (!env.BT_CODES) return json({ ok: false, reason: 'nokv' }, 503);

        if (url.pathname === '/admin/lock' && request.method === 'POST') {
          const body = await request.json().catch(() => ({}));
          const on = !!body.lock;
          await env.BT_CODES.put('lock', on ? '1' : '0');
          await env.BT_CODES.put('lockAt', new Date().toISOString());
          return json({ ok: true, lock: on });
        }

        if (url.pathname === '/admin/codes' && request.method === 'GET') {
          const list = await env.BT_CODES.list({ prefix: 'code:', limit: 200 });
          const out = [];
          for (const k of list.keys) {
            const raw = await env.BT_CODES.get(k.name);
            if (!raw) continue;
            try {
              const o = JSON.parse(raw);
              out.push({ code: k.name.slice(5), label: o.label || '', exp: o.exp || 0, created: o.created || 0 });
            } catch (e) { /* 무시 */ }
          }
          out.sort((a, b) => (b.created || 0) - (a.created || 0));
          return json({ ok: true, codes: out });
        }

        if (url.pathname === '/admin/codes' && request.method === 'POST') {
          if (!env.BT_SECRET) return json({ ok: false, reason: 'nosecret' }, 503);
          const body = await request.json().catch(() => ({}));
          const days = Math.max(0, Math.min(3650, Number(body.days) || 0));
          const m = await mintCode(env, days);
          await env.BT_CODES.put('code:' + m.code, JSON.stringify({
            label: String(body.label || '').slice(0, 60), exp: m.exp, created: Date.now()
          }));
          return json({ ok: true, code: m.code, exp: m.exp });
        }

        if (url.pathname === '/admin/codes' && request.method === 'DELETE') {
          const code = String(url.searchParams.get('code') || '').toUpperCase().trim();
          if (!/^BT-[A-Z0-9-]{14,}$/.test(code)) return json({ ok: false, reason: 'format' }, 400);
          await env.BT_CODES.delete('code:' + code);
          await env.BT_CODES.put('rev:' + code, String(Date.now()), { expirationTtl: 60 * 60 * 24 * 400 });
          return json({ ok: true });
        }

        return json({ ok: false, error: '없는 관리자 경로입니다.' }, 404);
      }

      /* ── RSS 중계 ── */
      if (url.pathname === '/rss') {
        const id = (url.searchParams.get('id') || '').replace(/[^A-Za-z0-9_-]/g, '');
        let target = url.searchParams.get('url');
        if (!target && id) target = 'https://rss.blog.naver.com/' + id + '.xml';
        if (!target) return json({ ok: false, error: 'id 또는 url 파라미터가 필요합니다.' }, 400);

        let host = '';
        try { host = new URL(target).hostname; } catch (e) { return json({ ok: false, error: 'invalid url' }, 400); }
        if (ALLOW_HOSTS.indexOf(host) === -1) return json({ ok: false, error: '허용되지 않은 호스트: ' + host }, 403);

        const cache = caches.default;
        const key = new Request('https://cache.todaylog/' + encodeURIComponent(target), { method: 'GET' });
        const hit = await cache.match(key);
        if (hit) {
          const body = await hit.text();
          return new Response(body, {
            status: 200,
            headers: Object.assign({ 'Content-Type': 'text/xml; charset=utf-8', 'X-Cache': 'HIT', 'Cache-Control': 'public, max-age=600' }, CORS)
          });
        }
        const res = await fetch(target, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; Todaylog/2.0)',
            'Accept': 'application/rss+xml,application/xml,text/xml,*/*'
          },
          cf: { cacheTtl: 600, cacheEverything: true }
        });
        const text = await res.text();
        const out = new Response(text, {
          status: res.status,
          headers: Object.assign({ 'Content-Type': 'text/xml; charset=utf-8', 'X-Cache': 'MISS', 'Cache-Control': 'public, max-age=600' }, CORS)
        });
        if (res.ok) ctx.waitUntil(cache.put(key, out.clone()));
        return out;
      }

      return json({ ok: true, service: 'todaylog', docs: '/health · /state · /verify · /admin/* · /rss' }, 200);
    } catch (e) {
      return json({ ok: false, error: String(e && e.message || e) }, 500);
    }
  }
};
