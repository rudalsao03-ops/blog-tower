/* ═══════════════════════════════════════════════════════════
   charts.js — 레이더 SVG · 발행 히트맵 · 키워드 지도 · 리포트 PNG
   라이트(밝은) 테마 · 외부 라이브러리 0개.
   ═══════════════════════════════════════════════════════════ */
(function (w) {
  'use strict';
  const BT = w.BT = w.BT || {};
  const C = BT.charts = {};

  const PALETTE = ['#2563eb', '#e11d48', '#059669', '#d97706', '#7c3aed'];
  const INK = '#0f172a';
  const MUTED = '#64748b';
  const LINE = '#e2e8f0';

  /* ═══════════ 1. 레이더 (SVG) ═══════════ */
  C.radarSVG = function (series, labels, opts) {
    opts = opts || {};
    const W = 340, H = 300, cx = 170, cy = 150, R = 100;
    const n = labels.length;
    const ang = i => (-Math.PI / 2) + (i * 2 * Math.PI / n);
    const pt = (i, v) => {
      const r = R * (v / 100);
      return [cx + Math.cos(ang(i)) * r, cy + Math.sin(ang(i)) * r * 0.94];
    };
    const ringPts = v => labels.map((_, i) => pt(i, v).map(x => x.toFixed(1)).join(',')).join(' ');
    let s = '<svg class="radar-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="건강도 레이더 차트">';
    s += '<defs>';
    series.forEach((se, si) => {
      s += '<linearGradient id="rg' + si + '" x1="0" y1="0" x2="1" y2="1">' +
        '<stop offset="0%" stop-color="' + se.color + '" stop-opacity=".28"/>' +
        '<stop offset="100%" stop-color="' + se.color + '" stop-opacity=".06"/></linearGradient>';
    });
    s += '</defs>';
    // 배경 링
    [20, 40, 60, 80, 100].forEach(v => {
      s += '<polygon points="' + ringPts(v) + '" fill="' + (v === 100 ? '#f8fafc' : 'none') + '" stroke="' + (v === 100 ? '#cbd5e1' : LINE) + '" stroke-width="1"/>';
    });
    labels.forEach((_, i) => {
      const p = pt(i, 100);
      s += '<line x1="' + cx + '" y1="' + cy + '" x2="' + p[0].toFixed(1) + '" y2="' + p[1].toFixed(1) + '" stroke="' + LINE + '" stroke-width="1"/>';
    });
    series.forEach((se, si) => {
      const points = se.values.map((v, i) => pt(i, Math.max(v, 1.5)).map(x => x.toFixed(1)).join(',')).join(' ');
      s += '<polygon points="' + points + '" fill="url(#rg' + si + ')" stroke="' + se.color + '" stroke-width="2" stroke-linejoin="round"/>';
      se.values.forEach((v, i) => {
        const p = pt(i, Math.max(v, 1.5));
        s += '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="3.2" fill="#ffffff" stroke="' + se.color + '" stroke-width="2"/>';
      });
    });
    labels.forEach((lb, i) => {
      const p = pt(i, 100);
      const dx = Math.cos(ang(i)), dy = Math.sin(ang(i));
      const x = cx + dx * (R + 24), y = cy + dy * (R + 20) + 4;
      const anchor = Math.abs(dx) < 0.25 ? 'middle' : (dx > 0 ? 'start' : 'end');
      s += '<text x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" text-anchor="' + anchor + '" fill="' + MUTED + '" style="font-size:10.5px;font-weight:600">' + BT.esc(lb) + '</text>';
      if (series.length === 1) {
        const vy = y + 13;
        s += '<text x="' + x.toFixed(1) + '" y="' + vy.toFixed(1) + '" text-anchor="' + anchor + '" fill="' + series[0].color + '" style="font-size:12px;font-weight:800">' + series[0].values[i] + '</text>';
      }
    });
    s += '</svg>';
    return s;
  };

  /* ═══════════ 2. 발행 히트맵 (SVG) ═══════════ */
  C.heatmapSVG = function (heat) {
    const CW = 24, CH = 14, GAP = 3, LEFT = 22, TOP = 18;
    const cols = 12, rows = 7;
    const W = LEFT + cols * (CW + GAP) + 4;
    const H = TOP + rows * (CH + GAP) + 4;
    const fills = ['#eef2f7', '#dbeafe', '#93c5fd', '#3b82f6', '#1d4ed8'];
    let s = '<svg class="heatmap-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="발행 리듬 12주 히트맵">';
    ['월', '', '수', '', '금', '', '일'].forEach((d, i) => {
      if (!d) return;
      s += '<text x="0" y="' + (TOP + i * (CH + GAP) + 10).toFixed(1) + '" fill="#94a3b8" style="font-size:9px">' + d + '</text>';
    });
    let lastMonth = -1;
    heat.forEach((d, idx) => {
      const col = Math.floor(idx / 7), row = idx % 7;
      const x = LEFT + col * (CW + GAP), y = TOP + row * (CH + GAP);
      const m = d.day.getUTCMonth();
      if (row === 0 || col === 0) {
        if (m !== lastMonth && col > 0) {
          lastMonth = m;
          s += '<text x="' + x + '" y="11" fill="#94a3b8" style="font-size:9px">' + (m + 1) + '월</text>';
        }
      }
      const c = d.count > 0 ? Math.min(d.count, 4) : 0;
      const tip = d.date + ' · ' + (d.count ? d.count + '편' : '발행 없음');
      s += '<rect x="' + x + '" y="' + y + '" width="' + CW + '" height="' + CH + '" rx="4" fill="' + fills[c] +
        '" stroke="' + (d.future ? '#e2e8f0' : 'none') + '"' + (d.future ? ' stroke-dasharray="2 2"' : '') + '>' +
        '<title>' + BT.esc(tip) + '</title></rect>';
      if (d.count >= 3) s += '<text x="' + (x + CW / 2) + '" y="' + (y + 10.5) + '" text-anchor="middle" fill="#ffffff" style="font-size:9px;font-weight:700">' + d.count + '</text>';
    });
    s += '</svg>';
    return s;
  };

  /* ═══════════ 3. 키워드 지도 (Canvas2D · 밝은 종이) ═══════════ */
  C.Galaxy = function (canvas, tipEl) {
    const ctx = canvas.getContext('2d', { alpha: true });
    let nodes = [], links = [], W = 0, H = 0, dpr = Math.min(w.devicePixelRatio || 1, 2);
    let raf = 0, visible = false, running = false, tick = 0;
    let drag = null, hover = null, moved = false;
    let paper = null, sprite = {};
    let onPick = null;

    function resize() {
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 60) return;
      W = Math.max(240, Math.round(rect.width));
      H = Math.round(rect.height || 340);
      dpr = Math.min(w.devicePixelRatio || 1, 2);
      canvas.width = W * dpr; canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      paintPaper();
      layout();
    }

    function paintPaper() {
      paper = document.createElement('canvas');
      paper.width = W * dpr; paper.height = H * dpr;
      const c = paper.getContext('2d');
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.fillStyle = '#ffffff'; c.fillRect(0, 0, W, H);
      const g = c.createRadialGradient(W * 0.5, H * 0.45, 10, W * 0.5, H * 0.45, Math.max(W, H) * 0.66);
      g.addColorStop(0, 'rgba(219,234,254,.85)');
      g.addColorStop(0.55, 'rgba(241,245,249,.55)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.fillRect(0, 0, W, H);
      const g2 = c.createRadialGradient(W * 0.78, H * 0.22, 4, W * 0.78, H * 0.22, Math.max(W, H) * 0.4);
      g2.addColorStop(0, 'rgba(167,243,208,.40)'); g2.addColorStop(1, 'rgba(167,243,208,0)');
      c.fillStyle = g2; c.fillRect(0, 0, W, H);
      // 옅은 점 격자
      c.fillStyle = 'rgba(148,163,184,.22)';
      for (let x = 16; x < W; x += 26) {
        for (let y = 16; y < H; y += 26) {
          c.beginPath(); c.arc(x, y, 0.9, 0, 6.2832); c.fill();
        }
      }
    }

    function makeSprite(color, size) {
      const key = color + size;
      if (sprite[key]) return sprite[key];
      const pad = size * 2.2;
      const cv = document.createElement('canvas');
      cv.width = cv.height = pad * 2;
      const c = cv.getContext('2d');
      const g = c.createRadialGradient(pad, pad, 0, pad, pad, pad);
      g.addColorStop(0, hexA(color, 0.30));
      g.addColorStop(0.45, hexA(color, 0.12));
      g.addColorStop(1, hexA(color, 0));
      c.fillStyle = g; c.beginPath(); c.arc(pad, pad, pad, 0, 6.2832); c.fill();
      c.fillStyle = color;
      c.beginPath(); c.arc(pad, pad, size * 0.42, 0, 6.2832); c.fill();
      c.strokeStyle = '#ffffff'; c.lineWidth = Math.max(1, size * 0.16);
      c.beginPath(); c.arc(pad, pad, size * 0.42, 0, 6.2832); c.stroke();
      sprite[key] = { cv: cv, pad: pad };
      return sprite[key];
    }

    function layout() {
      const N = nodes.length;
      if (!N) return;
      const R = Math.min(W, H) * 0.36;
      nodes.forEach((nd, i) => {
        if (nd.x != null) return;
        const a = (i / N) * Math.PI * 2 + (nd.seed || 0) * 0.7;
        const rr = R * (0.36 + 0.64 * ((nd.rr == null) ? (0.35 + (i % 7) / 9) : nd.rr));
        nd.x = W / 2 + Math.cos(a) * rr;
        nd.y = H / 2 + Math.sin(a) * rr * 0.82;
        nd.vx = 0; nd.vy = 0;
      });
    }

    function step() {
      const N = nodes.length;
      const repel = 620, centerPull = 0.0016, linkK = 0.0032, damp = 0.90;
      for (let i = 0; i < N; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < N; j++) {
          const b = nodes[j];
          let dx = b.x - a.x, dy = b.y - a.y;
          let d2 = dx * dx + dy * dy;
          if (d2 < 1) d2 = 1;
          if (d2 > 62000) continue;
          const f = repel / d2;
          const d = Math.sqrt(d2);
          const fx = dx / d * f, fy = dy / d * f;
          a.vx -= fx; a.vy -= fy; b.vx += fx; b.vy += fy;
        }
      }
      links.forEach(l => {
        const a = nodes[l.a], b = nodes[l.b];
        if (!a || !b) return;
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.sqrt(dx * dx + dy * dy) || 1;
        const target = 92 + (a.w + b.w) * 4;
        const f = (d - target) * linkK * Math.min(1, l.w / 2);
        a.vx += dx / d * f; a.vy += dy / d * f;
        b.vx -= dx / d * f; b.vy -= dy / d * f;
      });
      nodes.forEach(nd => {
        if (nd === (drag && drag.nd)) { nd.vx = nd.vy = 0; return; }
        nd.vx += (W / 2 - nd.x) * centerPull;
        nd.vy += (H / 2 - nd.y) * centerPull;
        nd.vx *= damp; nd.vy *= damp;
        nd.x += nd.vx; nd.y += nd.vy;
        const m = 30 + nd.r;
        nd.x = Math.max(m, Math.min(W - m, nd.x));
        nd.y = Math.max(m, Math.min(H - m, nd.y));
      });
    }

    function draw() {
      ctx.clearRect(0, 0, W, H);
      if (paper) ctx.drawImage(paper, 0, 0, W, H);
      links.forEach(l => {
        const a = nodes[l.a], b = nodes[l.b];
        if (!a || !b) return;
        const active = (hover === a || hover === b);
        ctx.strokeStyle = active ? 'rgba(5,150,105,.55)' : 'rgba(37,99,235,' + (0.07 + Math.min(l.w, 5) * 0.04).toFixed(2) + ')';
        ctx.lineWidth = active ? 1.8 : 1;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      });
      nodes.forEach(nd => {
        const sp = makeSprite(nd.color, nd.r);
        const size = sp.pad * 2 * (hover === nd ? 1.5 : 1);
        ctx.drawImage(sp.cv, nd.x - size / 2, nd.y - size / 2, size, size);
        if (nd.r >= 7 || hover === nd) {
          ctx.fillStyle = hover === nd ? INK : '#334155';
          ctx.font = (hover === nd ? '700 13px ' : '600 11.5px ') + '-apple-system,"Malgun Gothic",sans-serif';
          ctx.textAlign = 'center';
          const label = nd.word.length > 9 ? nd.word.slice(0, 9) + '…' : nd.word;
          ctx.fillText(label, nd.x, nd.y + nd.r + 14);
        }
      });
    }

    function loop() {
      if (!running) return;
      step(); draw();
      tick++;
      raf = requestAnimationFrame(loop);
    }

    function start() { if (running || !nodes.length) return; running = true; raf = requestAnimationFrame(loop); }
    function stop() { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }

    function pick(x, y) {
      let best = null, bd = 1e9;
      nodes.forEach(nd => {
        const d = (nd.x - x) * (nd.x - x) + (nd.y - y) * (nd.y - y);
        const lim = (nd.r + 16) * (nd.r + 16);
        if (d < lim && d < bd) { bd = d; best = nd; }
      });
      return best;
    }
    function local(e) {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    function showTip(nd) {
      if (!tipEl || !nd) return;
      tipEl.textContent = nd.word + ' · ' + nd.hits + '편에서 등장';
      tipEl.style.left = nd.x + 'px';
      tipEl.style.top = nd.y + 'px';
      tipEl.classList.add('on');
    }
    function hideTip() { if (tipEl) tipEl.classList.remove('on'); }

    canvas.addEventListener('pointerdown', e => {
      const p = local(e);
      const nd = pick(p.x, p.y);
      moved = false;
      if (nd) {
        drag = { nd: nd, ox: nd.x - p.x, oy: nd.y - p.y };
        canvas.setPointerCapture(e.pointerId);
        canvas.style.cursor = 'grabbing';
      }
    });
    canvas.addEventListener('pointermove', e => {
      const p = local(e);
      if (drag) {
        drag.nd.x = p.x + drag.ox; drag.nd.y = p.y + drag.oy;
        moved = true;
        draw();
        return;
      }
      const nd = pick(p.x, p.y);
      if (nd !== hover) { hover = nd; canvas.style.cursor = nd ? 'pointer' : 'grab'; draw(); }
      if (nd) showTip(nd); else hideTip();
    });
    canvas.addEventListener('pointerup', () => {
      if (drag) {
        const nd = drag.nd;
        drag = null;
        canvas.style.cursor = 'grab';
        if (!moved && onPick) onPick(nd.word);
      }
    });
    canvas.addEventListener('pointerleave', () => { hover = null; hideTip(); draw(); });
    canvas.addEventListener('pointercancel', () => { drag = null; });

    function hexA(hex, a) {
      const h = hex.replace('#', '');
      const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
      return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
    }

    let ro = null;
    if (w.ResizeObserver) {
      let t = 0;
      ro = new ResizeObserver(() => { clearTimeout(t); t = setTimeout(() => { nodes.forEach(nd => { nd.x = null; }); resize(); draw(); }, 160); });
      ro.observe(canvas);
    }

    return {
      setData(words, linkData) {
        nodes = (words || []).slice(0, 28).map((k, i) => ({
          word: k.word, w: k.score, hits: k.docs, r: Math.max(4, Math.min(13, 3.2 + Math.sqrt(k.score) * 1.0)),
          color: PALETTE[(k.tag > 0 ? 2 : i % 3 === 0 ? 0 : i % 3 === 1 ? 4 : 3)],
          seed: (i % 5) / 5, rr: 0.3 + ((i * 37) % 100) / 140, x: null, y: null, vx: 0, vy: 0
        }));
        links = linkData || [];
        resize(); draw();
        return this;
      },
      onPick(fn) { onPick = fn; return this; },
      show() { visible = true; if (!raf) start(); },
      hide() { visible = false; stop(); },
      destroy() { stop(); if (ro) ro.disconnect(); }
    };
  };

  /* ═══════════ 4. 리포트 카드 PNG (라이트) ═══════════ */
  C.reportPNG = function (a, opts) {
    opts = opts || {};
    const W = 1080, H = 1560;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    const F = '"Malgun Gothic","Apple SD Gothic Neo",sans-serif';

    // 배경
    c.fillStyle = '#f8fafc'; c.fillRect(0, 0, W, H);
    let g = c.createLinearGradient(0, 0, W, 360);
    g.addColorStop(0, '#eef4ff'); g.addColorStop(1, '#f8fafc');
    c.fillStyle = g; c.fillRect(0, 0, W, 360);
    const glow = c.createRadialGradient(W * 0.86, 40, 20, W * 0.86, 40, 420);
    glow.addColorStop(0, 'rgba(37,99,235,.10)'); glow.addColorStop(1, 'rgba(37,99,235,0)');
    c.fillStyle = glow; c.fillRect(0, 0, W, 420);
    const glow2 = c.createRadialGradient(W * 0.08, 300, 20, W * 0.08, 300, 380);
    glow2.addColorStop(0, 'rgba(5,150,105,.10)'); glow2.addColorStop(1, 'rgba(5,150,105,0)');
    c.fillStyle = glow2; c.fillRect(0, 0, W, 520);

    // 헤더
    c.fillStyle = '#64748b'; c.font = '700 20px ' + F; c.textAlign = 'left';
    c.fillText('오늘의기록 · 블로그 관제탑', 64, 82);
    c.fillStyle = 'rgba(37,99,235,.28)'; c.fillRect(64, 100, 120, 3);
    c.fillStyle = INK; c.font = '800 46px ' + F;
    const title = (a.meta.title || a.id || '블로그').slice(0, 26);
    let tfs = 46;
    while (c.measureText(title).width > 700 && tfs > 24) { tfs -= 2; c.font = '800 ' + tfs + 'px ' + F; }
    c.fillText(title, 64, 168);
    c.fillStyle = MUTED; c.font = '400 21px ' + F;
    c.fillText('blog.naver.com/' + a.id + '  ·  최근 ' + a.count + '편  ·  ' + BT.niceDate(a.latest) + ' 스캔', 64, 204);

    // 점수 링
    const cx = W - 168, cy = 158, R = 74;
    c.beginPath(); c.arc(cx, cy, R, 0, 6.283); c.strokeStyle = '#e2e8f0'; c.lineWidth = 15; c.stroke();
    c.beginPath(); c.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + (a.total / 100) * 6.283);
    const ag = c.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
    ag.addColorStop(0, '#22c55e'); ag.addColorStop(1, '#2563eb');
    c.strokeStyle = ag; c.lineWidth = 15; c.lineCap = 'round'; c.stroke();
    c.fillStyle = INK; c.font = '800 52px ' + F; c.textAlign = 'center';
    c.fillText(String(a.total), cx, cy + 12);
    c.fillStyle = MUTED; c.font = '700 17px ' + F;
    c.fillText('HEALTH ' + a.grade, cx, cy + 38);

    // 카드 1 — 레이더 + 6축 바
    const cardY = 250, cardH = 470;
    roundCard(c, 64, cardY, W - 128, cardH);
    c.textAlign = 'left'; c.fillStyle = INK; c.font = '800 24px ' + F;
    c.fillText('6축 건강도', 96, cardY + 48);

    const rcx = 288, rcy = cardY + 220, RR = 112;
    const labels = a.axes.map(x => x.name);
    const vals = a.axes.map(x => x.score);
    const n = labels.length;
    const ang = i => (-Math.PI / 2) + (i * 2 * Math.PI / n);
    const pt = (i, v) => [rcx + Math.cos(ang(i)) * RR * (v / 100), rcy + Math.sin(ang(i)) * RR * (v / 100)];
    [25, 50, 75, 100].forEach(v => {
      c.beginPath();
      for (let i = 0; i <= n; i++) {
        const p = pt(i % n, v);
        if (i === 0) c.moveTo(p[0], p[1]); else c.lineTo(p[0], p[1]);
      }
      c.strokeStyle = v === 100 ? '#cbd5e1' : '#e8eef6'; c.lineWidth = 1; c.stroke();
    });
    for (let i = 0; i < n; i++) {
      const p = pt(i, 100);
      c.beginPath(); c.moveTo(rcx, rcy); c.lineTo(p[0], p[1]);
      c.strokeStyle = '#eef2f7'; c.stroke();
    }
    c.beginPath();
    for (let i = 0; i <= n; i++) { const p = pt(i % n, Math.max(vals[i % n], 3)); if (i === 0) c.moveTo(p[0], p[1]); else c.lineTo(p[0], p[1]); }
    c.closePath();
    const pg = c.createLinearGradient(rcx - RR, rcy - RR, rcx + RR, rcy + RR);
    pg.addColorStop(0, 'rgba(37,99,235,.26)'); pg.addColorStop(1, 'rgba(5,150,105,.10)');
    c.fillStyle = pg; c.fill();
    c.strokeStyle = '#2563eb'; c.lineWidth = 2.5; c.stroke();
    for (let i = 0; i < n; i++) {
      const p = pt(i, Math.max(vals[i], 3));
      c.beginPath(); c.arc(p[0], p[1], 4.5, 0, 6.283); c.fillStyle = '#ffffff'; c.fill();
      c.strokeStyle = '#2563eb'; c.lineWidth = 2; c.stroke();
      const lp = pt(i, 122);
      c.fillStyle = MUTED; c.font = '600 16px ' + F;
      c.textAlign = Math.cos(ang(i)) > 0.3 ? 'left' : Math.cos(ang(i)) < -0.3 ? 'right' : 'center';
      c.fillText(labels[i], lp[0], lp[1] + 4);
      c.fillStyle = INK; c.font = '800 18px ' + F;
      c.fillText(String(vals[i]), lp[0], lp[1] + 25);
    }

    // 축 바
    let y = cardY + 96;
    a.axes.forEach(ax => {
      const x0 = 548, x1 = W - 128;
      c.textAlign = 'left';
      c.fillStyle = '#334155'; c.font = '700 18px ' + F;
      c.fillText(ax.name, x0, y);
      c.fillStyle = INK; c.font = '800 18px ' + F; c.textAlign = 'right';
      c.fillText(String(ax.score), x1, y);
      c.fillStyle = '#eef2f7';
      roundRect(c, x0, y + 9, x1 - x0, 9, 5); c.fill();
      const bw = (x1 - x0) * (ax.score / 100);
      const bg2 = c.createLinearGradient(x0, 0, x1, 0);
      const col = ax.score >= 72 ? ['#22c55e', '#16a34a'] : ax.score >= 55 ? ['#3b82f6', '#2563eb'] : ax.score >= 40 ? ['#f59e0b', '#d97706'] : ['#f43f5e', '#e11d48'];
      bg2.addColorStop(0, col[0]); bg2.addColorStop(1, col[1]);
      c.fillStyle = bg2;
      roundRect(c, x0, y + 9, Math.max(bw, 6), 9, 5); c.fill();
      c.fillStyle = '#94a3b8'; c.font = '400 13px ' + F; c.textAlign = 'left';
      c.fillText(cut(ax.note || '', 46), x0, y + 36);
      y += 62;
    });

    // 카드 2 — 종합 진단
    const dY = cardY + cardH + 26;
    const dH = 300;
    roundCard(c, 64, dY, W - 128, dH);
    c.textAlign = 'left'; c.fillStyle = INK; c.font = '800 24px ' + F;
    c.fillText('종합 진단', 96, dY + 46);
    c.fillStyle = MUTED; c.font = '400 17px ' + F;
    wrapText(c, a.diag.headline, 96, dY + 76, W - 200, 25, 2);
    let dy = dY + 122;
    a.diag.top.forEach((t, i) => {
      c.fillStyle = '#fef2f2'; roundRect(c, 96, dy - 22, W - 192, 62, 12); c.fill();
      c.fillStyle = '#e11d48'; c.font = '800 17px ' + F;
      c.fillText('감점 ' + (i + 1), 112, dy);
      c.fillStyle = '#334155'; c.font = '600 16px ' + F;
      c.fillText(t.name + ' ' + t.score + '점 — ' + cut(t.text, 44), 200, dy);
      c.fillStyle = '#64748b'; c.font = '400 15px ' + F;
      c.fillText('처방: ' + cut(t.fix, 56), 200, dy + 24);
      dy += 72;
    });
    if (!a.diag.top.length) { c.fillStyle = MUTED; c.font = '400 16px ' + F; c.fillText('감점 항목이 없습니다.', 96, dy); }

    // 카드 3 — 제목 신호
    const sY = dY + dH + 26;
    const sH = 200;
    roundCard(c, 64, sY, W - 128, sH);
    c.fillStyle = INK; c.font = '800 22px ' + F;
    c.fillText('제목 신호 · 태그', 96, sY + 42);
    const sig = [
      ['숫자', a.titleStats.num + '%'], ['연도', a.titleStats.year + '%'],
      ['구분자', a.titleStats.sep + '%'], ['탐색 의도', a.titleStats.intent + '%'],
      ['평균 길이', a.titleStats.avgLen + '자'], [a.tagStats.available ? '태그/글' : '카테고리', a.tagStats.available ? a.tagStats.perPost + '개' : a.cats.length + '개']
    ];
    sig.forEach((s, i) => {
      const bx = 96 + (i % 3) * 300, by = sY + 66 + Math.floor(i / 3) * 62;
      c.fillStyle = '#f8fafc'; roundRect(c, bx, by, 280, 52, 11); c.fill();
      c.fillStyle = '#94a3b8'; c.font = '600 14px ' + F; c.fillText(s[0], bx + 16, by + 20);
      c.fillStyle = INK; c.font = '800 21px ' + F; c.fillText(s[1], bx + 16, by + 43);
    });

    // 카드 4 — 키워드
    const kY = sY + sH + 26;
    roundCard(c, 64, kY, W - 128, 150);
    c.fillStyle = INK; c.font = '800 22px ' + F;
    c.fillText('핵심 키워드', 96, kY + 42);
    let kx = 96, ky = kY + 82;
    (a.keywords.top || []).slice(0, 12).forEach(k => {
      c.font = '600 17px ' + F;
      const wd = c.measureText(k.word).width + 30;
      if (kx + wd > W - 96) { kx = 96; ky += 42; }
      c.fillStyle = '#eff6ff';
      roundRect(c, kx, ky - 20, wd, 32, 16); c.fill();
      c.fillStyle = '#1d4ed8'; c.textAlign = 'left';
      c.fillText(k.word, kx + 15, ky + 2);
      kx += wd + 8;
    });

    c.fillStyle = '#94a3b8'; c.font = '700 17px ' + F; c.textAlign = 'left';
    c.fillText('오늘의기록 · 블로그 관제탑', 64, H - 40);
    c.textAlign = 'right';
    c.fillStyle = '#a8b3c4'; c.font = '400 15px ' + F;
    c.fillText('공개 RSS 기반 자동 진단 · ' + BT.ymd(Date.now()) + ' · todaylog.pages.dev', W - 64, H - 40);

    function roundCard(ctx, x, y_, w_, h_) {
      ctx.save();
      ctx.shadowColor = 'rgba(15,23,42,.08)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 6;
      ctx.fillStyle = '#ffffff';
      roundRect(ctx, x, y_, w_, h_, 20); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = '#e8eef6'; ctx.lineWidth = 1;
      roundRect(ctx, x, y_, w_, h_, 20); ctx.stroke();
    }
    function cut(s, n) {
      s = String(s || '');
      return s.length > n ? s.slice(0, n - 1) + '…' : s;
    }
    function wrapText(ctx, text, x, y_, maxW, lh, maxLines) {
      const words = String(text || '').split(' ');
      let line = '', lines = 0;
      for (let i = 0; i < words.length; i++) {
        const test = line ? line + ' ' + words[i] : words[i];
        if (ctx.measureText(test).width > maxW && line) {
          ctx.fillText(line, x, y_ + lines * lh);
          lines++;
          line = words[i];
          if (lines >= maxLines) return;
        } else line = test;
      }
      if (line) ctx.fillText(line, x, y_ + lines * lh);
    }
    function roundRect(ctx, x, y_, w_, h_, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y_);
      ctx.arcTo(x + w_, y_, x + w_, y_ + h_, r);
      ctx.arcTo(x + w_, y_ + h_, x, y_ + h_, r);
      ctx.arcTo(x, y_ + h_, x, y_, r);
      ctx.arcTo(x, y_, x + w_, y_, r);
      ctx.closePath();
    }

    return new Promise(resolve => {
      cv.toBlob(b => resolve(b), 'image/png', 0.96);
    });
  };

  C.downloadBlob = function (blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
  };

  C.PALETTE = PALETTE;
})(window);
