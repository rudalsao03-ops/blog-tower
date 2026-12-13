/* ═══════════════════════════════════════════════════════════
   charts.js — 레이더 SVG · 발행 리듬 히트맵 · 키워드 은하수 · 리포트 PNG
   외부 라이브러리 0개. 그리기는 전부 경량 Canvas2D / SVG.
   ═══════════════════════════════════════════════════════════ */
(function (w) {
  'use strict';
  const BT = w.BT = w.BT || {};
  const C = BT.charts = {};

  const PALETTE = ['#4fd6ff', '#ff8fd0', '#7dffb2', '#ffd166', '#9d7cff'];

  /* ═══════════ 1. 레이더 (SVG) ═══════════ */
  C.radarSVG = function (series, labels, opts) {
    opts = opts || {};
    const W = 340, H = 300, cx = 170, cy = 148, R = 98;
    const n = labels.length;
    const ang = i => (-Math.PI / 2) + (i * 2 * Math.PI / n);
    const pt = (i, v) => {
      const r = R * (v / 100);
      return [cx + Math.cos(ang(i)) * r, cy + Math.sin(ang(i)) * r];
    };
    const ringPts = v => labels.map((_, i) => pt(i, v).map(x => x.toFixed(1)).join(',')).join(' ');
    let s = '<svg class="radar-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="건강도 레이더 차트">';
    s += '<defs>';
    series.forEach((se, si) => {
      s += '<linearGradient id="rg' + si + '" x1="0" y1="0" x2="1" y2="1">' +
        '<stop offset="0%" stop-color="' + se.color + '" stop-opacity=".42"/>' +
        '<stop offset="100%" stop-color="' + se.color + '" stop-opacity=".06"/></linearGradient>';
    });
    s += '</defs>';
    // 링
    [20, 40, 60, 80, 100].forEach(v => {
      s += '<polygon class="grid-line" points="' + ringPts(v) + '"' + (v === 100 ? ' stroke="rgba(120,180,255,.32)"' : '') + '/>';
    });
    // 축
    labels.forEach((_, i) => {
      const p = pt(i, 100);
      s += '<line class="axis-line" x1="' + cx + '" y1="' + cy + '" x2="' + p[0].toFixed(1) + '" y2="' + p[1].toFixed(1) + '"/>';
    });
    // 시리즈
    series.forEach((se, si) => {
      const points = se.values.map((v, i) => pt(i, Math.max(v, 1.5)).map(x => x.toFixed(1)).join(',')).join(' ');
      s += '<polygon class="poly" points="' + points + '" fill="url(#rg' + si + ')" stroke="' + se.color + '" stroke-width="2" stroke-linejoin="round"/>';
      se.values.forEach((v, i) => {
        const p = pt(i, Math.max(v, 1.5));
        s += '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="3" fill="' + se.color + '"/>';
      });
    });
    // 라벨
    labels.forEach((lb, i) => {
      const p = pt(i, 100);
      const dx = Math.cos(ang(i)), dy = Math.sin(ang(i));
      const x = cx + dx * (R + 26), y = cy + dy * (R + 20) + 4;
      const anchor = Math.abs(dx) < 0.25 ? 'middle' : (dx > 0 ? 'start' : 'end');
      s += '<text x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" text-anchor="' + anchor + '">' + BT.esc(lb) + '</text>';
      if (series.length === 1) {
        const vy = y + 12;
        s += '<text x="' + x.toFixed(1) + '" y="' + vy.toFixed(1) + '" text-anchor="' + anchor + '" fill="' + series[0].color + '" style="font-weight:700">' + series[0].values[i] + '</text>';
      }
    });
    s += '</svg>';
    return s;
  };

  /* ═══════════ 2. 발행 리듬 히트맵 (SVG) ═══════════ */
  C.heatmapSVG = function (heat) {
    const CW = 25, CH = 14, GAP = 3, LEFT = 22, TOP = 18;
    const cols = 12, rows = 7;
    const W = LEFT + cols * (CW + GAP) + 4;
    const H = TOP + rows * (CH + GAP) + 4;
    const cols_ = ['#0d1428', '#1c4a66', '#2f7fa8', '#4fd6ff', 'url(#hmGrad)'];
    let s = '<svg class="heatmap-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="발행 리듬 12주 히트맵">';
    s += '<defs><linearGradient id="hmGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7dffb2"/><stop offset="1" stop-color="#9d7cff"/></linearGradient></defs>';
    // 요일 라벨
    ['월', '', '수', '', '금', '', '일'].forEach((d, i) => {
      if (!d) return;
      s += '<text x="0" y="' + (TOP + i * (CH + GAP) + 10).toFixed(1) + '" fill="#4f5b7d" style="font-size:9px">' + d + '</text>';
    });
    let lastMonth = -1;
    heat.forEach((d, idx) => {
      const col = Math.floor(idx / 7), row = idx % 7;
      const x = LEFT + col * (CW + GAP), y = TOP + row * (CH + GAP);
      const m = d.day.getMonth();
      if (row === 0 || col === 0) {
        if (m !== lastMonth && col > 0) {
          lastMonth = m;
          s += '<text x="' + x + '" y="11" fill="#5f6b8d" style="font-size:9px">' + (m + 1) + '월</text>';
        }
      }
      const c = d.count > 0 ? Math.min(d.count, 4) : 0;
      const fill = cols_[c];
      const tip = BT.ymd(d.date) + ' · ' + (d.count ? d.count + '편' : '발행 없음');
      s += '<rect x="' + x + '" y="' + y + '" width="' + CW + '" height="' + CH + '" rx="3" fill="' + (c ? fill : '#0d1428') +
        '" stroke="' + (d.future ? 'rgba(120,180,255,.18)' : 'rgba(120,180,255,.07)') + '"' + (d.future ? ' stroke-dasharray="2 2"' : '') + '>' +
        '<title>' + BT.esc(tip) + '</title></rect>';
      if (d.count >= 3) s += '<text x="' + (x + CW / 2) + '" y="' + (y + 10.5) + '" text-anchor="middle" fill="#04101a" style="font-size:9px;font-weight:700">' + d.count + '</text>';
    });
    s += '</svg>';
    return s;
  };

  /* ═══════════ 3. 키워드 은하수 (Canvas2D) ═══════════ */
  C.Galaxy = function (canvas, tipEl) {
    const ctx = canvas.getContext('2d', { alpha: true });
    let nodes = [], links = [], W = 0, H = 0, dpr = Math.min(w.devicePixelRatio || 1, 2);
    let raf = 0, visible = false, running = false, tick = 0;
    let drag = null, hover = null, moved = false, lastPointer = null;
    let starCanvas = null, sprite = {};
    let onPick = null;

    function resize() {
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 60) return;
      W = Math.max(240, Math.round(rect.width));
      H = Math.round(rect.height || 340);
      dpr = Math.min(w.devicePixelRatio || 1, 2);
      canvas.width = W * dpr; canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      paintStars();
      layout();
    }

    function paintStars() {
      starCanvas = document.createElement('canvas');
      starCanvas.width = W * dpr; starCanvas.height = H * dpr;
      const c = starCanvas.getContext('2d');
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      const g = c.createRadialGradient(W * 0.5, H * 0.48, 8, W * 0.5, H * 0.48, Math.max(W, H) * 0.7);
      g.addColorStop(0, 'rgba(38,52,110,.55)');
      g.addColorStop(0.45, 'rgba(18,24,58,.42)');
      g.addColorStop(1, 'rgba(4,6,14,0)');
      c.fillStyle = g; c.fillRect(0, 0, W, H);
      // 성운
      const g2 = c.createRadialGradient(W * 0.72, H * 0.3, 4, W * 0.72, H * 0.3, Math.max(W, H) * 0.42);
      g2.addColorStop(0, 'rgba(157,124,255,.20)'); g2.addColorStop(1, 'rgba(157,124,255,0)');
      c.fillStyle = g2; c.fillRect(0, 0, W, H);
      const g3 = c.createRadialGradient(W * 0.2, H * 0.7, 4, W * 0.2, H * 0.7, Math.max(W, H) * 0.36);
      g3.addColorStop(0, 'rgba(79,214,255,.16)'); g3.addColorStop(1, 'rgba(79,214,255,0)');
      c.fillStyle = g3; c.fillRect(0, 0, W, H);
      const n = Math.round((W * H) / 5200);
      for (let i = 0; i < n; i++) {
        const x = Math.random() * W, y = Math.random() * H;
        const a = 0.18 + Math.random() * 0.55;
        const r = Math.random() < 0.08 ? 1.4 : 0.8;
        c.fillStyle = 'rgba(220,235,255,' + a.toFixed(2) + ')';
        c.beginPath(); c.arc(x, y, r, 0, 6.2832); c.fill();
      }
    }

    function makeSprite(color, size) {
      const key = color + size;
      if (sprite[key]) return sprite[key];
      const pad = size * 2.4;
      const cv = document.createElement('canvas');
      cv.width = cv.height = pad * 2;
      const c = cv.getContext('2d');
      const g = c.createRadialGradient(pad, pad, 0, pad, pad, pad);
      g.addColorStop(0, hexA(color, 0.95));
      g.addColorStop(0.22, hexA(color, 0.55));
      g.addColorStop(0.55, hexA(color, 0.14));
      g.addColorStop(1, hexA(color, 0));
      c.fillStyle = g; c.beginPath(); c.arc(pad, pad, pad, 0, 6.2832); c.fill();
      c.fillStyle = hexA(color, 0.95);
      c.beginPath(); c.arc(pad, pad, size * 0.34, 0, 6.2832); c.fill();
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
        const m = 26 + nd.r;
        nd.x = Math.max(m, Math.min(W - m, nd.x));
        nd.y = Math.max(m, Math.min(H - m, nd.y));
      });
    }

    function draw() {
      ctx.clearRect(0, 0, W, H);
      if (starCanvas) ctx.drawImage(starCanvas, 0, 0, W, H);
      // 링크
      links.forEach(l => {
        const a = nodes[l.a], b = nodes[l.b];
        if (!a || !b) return;
        const active = (hover === a || hover === b);
        ctx.strokeStyle = active ? 'rgba(125,255,178,.55)' : 'rgba(120,180,255,' + (0.06 + Math.min(l.w, 5) * 0.035).toFixed(2) + ')';
        ctx.lineWidth = active ? 1.6 : 0.9;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      });
      // 노드
      nodes.forEach(nd => {
        const sp = makeSprite(nd.color, nd.r);
        const s = sp.pad * 2 * (hover === nd ? 1.55 : 1);
        ctx.drawImage(sp.cv, nd.x - s / 2, nd.y - s / 2, s, s);
        if (nd.r >= 7 || hover === nd) {
          ctx.fillStyle = 'rgba(232,238,255,' + (hover === nd ? 0.98 : 0.80) + ')';
          ctx.font = (hover === nd ? '600 12.5px ' : '500 11.5px ') + '-apple-system,"Malgun Gothic",sans-serif';
          ctx.textAlign = 'center';
          const label = nd.word.length > 9 ? nd.word.slice(0, 9) + '…' : nd.word;
          ctx.fillText(label, nd.x, nd.y + nd.r + 13);
        }
      });
    }

    function loop() {
      if (!running) return;
      step(); draw();
      tick++;
      raf = requestAnimationFrame(loop);
    }

    function start() {
      if (running || !nodes.length) return;
      running = true; raf = requestAnimationFrame(loop);
    }
    function stop() {
      running = false; if (raf) cancelAnimationFrame(raf); raf = 0;
    }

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
      tipEl.textContent = nd.word + ' · ' + nd.hits + '회 등장';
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
    canvas.addEventListener('pointerup', e => {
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
      ro = new ResizeObserver(() => { clearTimeout(t); t = setTimeout(() => { nodes.forEach(n => { n.x = null; }); resize(); draw(); }, 160); });
      ro.observe(canvas);
    }

    return {
      setData(words, linkData) {
        nodes = (words || []).slice(0, 28).map((k, i) => ({
          word: k.word, w: k.score, hits: k.docs, r: Math.max(4, Math.min(14, 3.2 + Math.sqrt(k.score) * 1.05)),
          color: PALETTE[(k.tag > 0 ? 2 : i % 3 === 0 ? 0 : i % 3 === 1 ? 1 : 4)],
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

  /* ═══════════ 4. 리포트 카드 PNG ═══════════ */
  C.reportPNG = function (a, opts) {
    opts = opts || {};
    const W = 1080, H = 1500;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    const F = '"Malgun Gothic","Apple SD Gothic Neo",sans-serif';

    // 배경
    let g = c.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#070b18'); g.addColorStop(0.55, '#080d1d'); g.addColorStop(1, '#05060f');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    const glow = c.createRadialGradient(W * 0.8, 60, 20, W * 0.8, 60, 760);
    glow.addColorStop(0, 'rgba(157,124,255,.30)'); glow.addColorStop(1, 'rgba(157,124,255,0)');
    c.fillStyle = glow; c.fillRect(0, 0, W, 700);
    const glow2 = c.createRadialGradient(W * 0.1, 380, 20, W * 0.1, 380, 620);
    glow2.addColorStop(0, 'rgba(79,214,255,.20)'); glow2.addColorStop(1, 'rgba(79,214,255,0)');
    c.fillStyle = glow2; c.fillRect(0, 0, W, 800);

    // 별
    for (let i = 0; i < 260; i++) {
      const x = Math.random() * W, y = Math.random() * H;
      c.fillStyle = 'rgba(210,230,255,' + (0.10 + Math.random() * 0.5).toFixed(2) + ')';
      c.beginPath(); c.arc(x, y, Math.random() < 0.1 ? 1.6 : 0.9, 0, 6.283); c.fill();
    }

    // 헤더
    c.fillStyle = '#8b98bd'; c.font = '600 20px ' + F; c.textAlign = 'left';
    c.fillText('BLOG CONTROL TOWER', 64, 82);
    c.fillStyle = 'rgba(120,180,255,.35)'; c.fillRect(64, 100, 120, 2);
    c.fillStyle = '#e8eeff'; c.font = '800 46px ' + F;
    const title = (a.meta.title || a.id || '블로그').slice(0, 26);
    let tfs = 46;
    while (c.measureText(title).width > 760 && tfs > 24) { tfs -= 2; c.font = '800 ' + tfs + 'px ' + F; }
    c.fillText(title, 64, 168);
    c.fillStyle = '#8b98bd'; c.font = '400 22px ' + F;
    c.fillText('blog.naver.com/' + a.id + '  ·  최근 ' + a.count + '편 기준  ·  ' + BT.niceDate(a.latest) + ' 스캔', 64, 206);

    // 점수
    const cx = W - 170, cy = 182, R = 84;
    c.beginPath(); c.arc(cx, cy, R, 0, 6.283); c.strokeStyle = 'rgba(120,180,255,.16)'; c.lineWidth = 16; c.stroke();
    c.beginPath(); c.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + (a.total / 100) * 6.283);
    const ag = c.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
    ag.addColorStop(0, '#4fd6ff'); ag.addColorStop(1, '#9d7cff');
    c.strokeStyle = ag; c.lineWidth = 16; c.lineCap = 'round'; c.stroke();
    c.fillStyle = '#e8eeff'; c.font = '800 56px ' + F; c.textAlign = 'center';
    c.fillText(String(a.total), cx, cy + 12);
    c.fillStyle = '#8b98bd'; c.font = '600 18px ' + F;
    c.fillText('HEALTH ' + a.grade, cx, cy + 40);

    // 레이더
    const rcx = 300, rcy = 700, RR = 172;
    const labels = a.axes.map(x => x.name);
    const vals = a.axes.map(x => x.score);
    const n = labels.length;
    const ang = i => (-Math.PI / 2) + (i * 2 * Math.PI / n);
    const pt = (i, v) => [rcx + Math.cos(ang(i)) * RR * (v / 100), rcy + Math.sin(ang(i)) * RR * (v / 100)];
    c.lineWidth = 1;
    [25, 50, 75, 100].forEach(v => {
      c.beginPath();
      for (let i = 0; i <= n; i++) {
        const p = pt(i % n, v);
        if (i === 0) c.moveTo(p[0], p[1]); else c.lineTo(p[0], p[1]);
      }
      c.strokeStyle = 'rgba(120,180,255,' + (v === 100 ? 0.34 : 0.14) + ')'; c.stroke();
    });
    for (let i = 0; i < n; i++) {
      const p = pt(i, 100);
      c.beginPath(); c.moveTo(rcx, rcy); c.lineTo(p[0], p[1]);
      c.strokeStyle = 'rgba(120,180,255,.12)'; c.stroke();
    }
    c.beginPath();
    for (let i = 0; i <= n; i++) { const p = pt(i % n, Math.max(vals[i % n], 3)); if (i === 0) c.moveTo(p[0], p[1]); else c.lineTo(p[0], p[1]); }
    c.closePath();
    const pg = c.createLinearGradient(rcx - RR, rcy - RR, rcx + RR, rcy + RR);
    pg.addColorStop(0, 'rgba(79,214,255,.42)'); pg.addColorStop(1, 'rgba(157,124,255,.18)');
    c.fillStyle = pg; c.fill();
    c.strokeStyle = '#4fd6ff'; c.lineWidth = 3; c.stroke();
    for (let i = 0; i < n; i++) {
      const p = pt(i, Math.max(vals[i], 3));
      c.beginPath(); c.arc(p[0], p[1], 5, 0, 6.283); c.fillStyle = '#8cf0ff'; c.fill();
      const lp = pt(i, 117);
      c.fillStyle = '#9fb0d6'; c.font = '600 19px ' + F;
      c.textAlign = Math.cos(ang(i)) > 0.3 ? 'left' : Math.cos(ang(i)) < -0.3 ? 'right' : 'center';
      c.fillText(labels[i], lp[0], lp[1] + 6);
      c.fillStyle = '#e8eeff'; c.font = '800 21px ' + F;
      c.fillText(String(vals[i]), lp[0], lp[1] + 30);
    }

    // 축 바
    let y = 330;
    a.axes.forEach(ax => {
      c.textAlign = 'left';
      c.fillStyle = '#c8d6f5'; c.font = '600 21px ' + F;
      c.fillText(ax.name, 660, y);
      c.fillStyle = '#e8eeff'; c.font = '800 21px ' + F; c.textAlign = 'right';
      c.fillText(String(ax.score), W - 64, y);
      c.fillStyle = 'rgba(120,180,255,.14)';
      roundRect(c, 660, y + 12, W - 64 - 660, 10, 5); c.fill();
      const bw = (W - 64 - 660) * (ax.score / 100);
      const bg2 = c.createLinearGradient(660, 0, W - 64, 0);
      bg2.addColorStop(0, '#4fd6ff'); bg2.addColorStop(1, '#9d7cff');
      c.fillStyle = bg2;
      roundRect(c, 660, y + 12, Math.max(bw, 6), 10, 5); c.fill();
      c.fillStyle = '#6f7da3'; c.font = '400 16px ' + F; c.textAlign = 'left';
      c.fillText(ax.note || '', 660, y + 44);
      y += 74;
    });

    // 하단: 제목 신호 + 키워드
    c.fillStyle = 'rgba(120,180,255,.22)'; c.fillRect(64, 980, W - 128, 1);
    c.fillStyle = '#e8eeff'; c.font = '700 24px ' + F; c.textAlign = 'left';
    c.fillText('제목 체질', 64, 1030);
    const sig = [
      ['숫자', a.titleStats.num + '%'], ['연도', a.titleStats.year + '%'],
      ['구분자', a.titleStats.sep + '%'], ['탐색 의도', a.titleStats.intent + '%'],
      ['평균 길이', a.titleStats.avgLen + '자'], [a.tagStats.available ? '태그/글' : '카테고리', a.tagStats.available ? a.tagStats.perPost + '개' : a.cats.length + '개']
    ];
    sig.forEach((s, i) => {
      const bx = 64 + (i % 3) * 320, by = 1058 + Math.floor(i / 3) * 92;
      c.fillStyle = 'rgba(120,180,255,.06)';
      roundRect(c, bx, by, 296, 74, 12); c.fill();
      c.strokeStyle = 'rgba(120,180,255,.16)'; c.lineWidth = 1; c.stroke();
      c.fillStyle = '#8b98bd'; c.font = '600 17px ' + F; c.fillText(s[0], bx + 18, by + 30);
      c.fillStyle = '#e8eeff'; c.font = '800 27px ' + F; c.fillText(s[1], bx + 18, by + 62);
    });

    c.fillStyle = '#e8eeff'; c.font = '700 24px ' + F;
    c.fillText('핵심 키워드', 64, 1260);
    let kx = 64, ky = 1292;
    (a.keywords.top || []).slice(0, 12).forEach(k => {
      c.font = '600 19px ' + F;
      const w = c.measureText(k.word).width + 34;
      if (kx + w > W - 64) { kx = 64; ky += 46; }
      c.fillStyle = 'rgba(79,214,255,.12)';
      roundRect(c, kx, ky - 22, w, 36, 18); c.fill();
      c.fillStyle = '#bfe6ff'; c.textAlign = 'left';
      c.fillText(k.word, kx + 17, ky + 3);
      kx += w + 10;
    });

    c.fillStyle = '#4f5b7d'; c.font = '600 18px ' + F; c.textAlign = 'left';
    c.fillText('🛸 블로그 관제탑 · BLOG CONTROL TOWER', 64, H - 42);
    c.textAlign = 'center';
    c.fillStyle = '#3d4869'; c.font = '400 16px ' + F;
    c.fillText('공개 RSS 기반 자동 진단 · ' + BT.ymd(Date.now()), W / 2, H - 42);

    function roundRect(ctx, x, y, w_, h_, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w_, y, x + w_, y + h_, r);
      ctx.arcTo(x + w_, y + h_, x, y + h_, r);
      ctx.arcTo(x, y + h_, x, y, r);
      ctx.arcTo(x, y, x + w_, y, r);
      ctx.closePath();
    }

    return new Promise(resolve => {
      cv.toBlob(b => resolve(b), 'image/png', 0.95);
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
