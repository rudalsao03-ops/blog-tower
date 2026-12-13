/**
 * 블로그 관제탑 · Cloudflare Worker (선택 기능)
 * ─────────────────────────────────────────────────────────────
 * ① RSS 중계 — 네이버 RSS는 CORS 헤더가 없어 브라우저에서 직접 못 읽습니다.
 *    이 Worker를 붙이면 /rss 로 안정적으로 중계합니다. (10분 엣지 캐시)
 * ② 서버 잠금 — ACCESS_CODE(또는 KV 코드)를 넣으면 서버에서 코드를 검증합니다.
 *    브라우저 localStorage 잠금의 우회 가능성을 없애는 업그레이드 경로입니다.
 *
 * 배포 (2가지 중 하나):
 *  A. 대시보드: Cloudflare → Workers & Pages → Create → Worker → 코드 붙여넣기 → Deploy
 *  B. wrangler:  npm i -g wrangler && wrangler deploy worker.js --name blog-tower
 *
 * 환경 변수(선택):
 *  ACCESS_CODE = "BT-ABCD-2345"   ← 단일 마스터 코드 (없으면 공개)
 * 바인딩(선택):
 *  BT_CODES    = KV 네임스페이스    ← 키: 코드, 값: {"exp": 1730000000000, "label": "당근-김**"}
 *
 * 엔드포인트:
 *  GET /health                      → { ok:true, locked:false }
 *  GET /rss?id=rudalsao             → 네이버 RSS XML (CORS 허용)
 *  GET /rss?url=https://rss.blog.naver.com/xxx.xml
 *  GET /verify?code=BT-XXXX-XXXX    → { ok:true } / { ok:false, reason }
 */

const ALLOW_HOSTS = ['rss.blog.naver.com'];

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,x-bt-code',
  'Access-Control-Max-Age': '86400'
};

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, CORS)
  });
}

async function codeState(env, code) {
  if (!code) return { ok: false, reason: 'missing' };
  if (env.ACCESS_CODE && code === env.ACCESS_CODE) return { ok: true, label: 'master' };
  if (env.BT_CODES) {
    const raw = await env.BT_CODES.get(code);
    if (raw) {
      try {
        const o = JSON.parse(raw);
        if (o.exp && Date.now() > o.exp) return { ok: false, reason: 'expired' };
        return { ok: true, label: o.label || '' };
      } catch (e) { return { ok: true, label: '' }; }
    }
  }
  return { ok: false, reason: 'unknown' };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    const locked = !!(env.ACCESS_CODE || env.BT_CODES);

    if (url.pathname === '/health') {
      return json({ ok: true, service: 'blog-tower', locked: locked, time: new Date().toISOString() });
    }

    if (url.pathname === '/verify') {
      const code = (url.searchParams.get('code') || request.headers.get('x-bt-code') || '').trim().toUpperCase();
      const st = await codeState(env, code);
      return json(st.ok ? { ok: true, label: st.label } : { ok: false, reason: st.reason }, st.ok ? 200 : 401);
    }

    if (url.pathname === '/rss') {
      if (locked) {
        const code = (url.searchParams.get('code') || request.headers.get('x-bt-code') || '').trim().toUpperCase();
        const st = await codeState(env, code);
        if (!st.ok) return json({ ok: false, reason: st.reason }, 401);
      }
      const id = (url.searchParams.get('id') || '').replace(/[^A-Za-z0-9_-]/g, '');
      let target = url.searchParams.get('url');
      if (!target && id) target = 'https://rss.blog.naver.com/' + id + '.xml';
      if (!target) return json({ ok: false, error: 'id 또는 url 파라미터가 필요합니다.' }, 400);

      let host = '';
      try { host = new URL(target).hostname; } catch (e) { return json({ ok: false, error: 'invalid url' }, 400); }
      if (ALLOW_HOSTS.indexOf(host) === -1) {
        return json({ ok: false, error: '허용되지 않은 호스트: ' + host }, 403);
      }

      const cache = caches.default;
      const key = new Request('https://cache.blog-tower/' + encodeURIComponent(target), { method: 'GET' });
      let hit = await cache.match(key);
      if (hit) {
        const body = await hit.text();
        return new Response(body, {
          status: 200,
          headers: Object.assign({ 'Content-Type': 'text/xml; charset=utf-8', 'X-Cache': 'HIT', 'Cache-Control': 'public, max-age=600' }, CORS)
        });
      }
      const res = await fetch(target, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; BlogTower/1.0)',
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

    return json({ ok: false, error: '없는 경로입니다. /health · /rss · /verify' }, 404);
  }
};
