// 단체 그리기 공통 그리기 모듈 (보기 화면·관리자 편집기·내보내기가 함께 씀). window.GroupArt
//  - 테두리 모양(원·둥근 사각·별·하트·없음): 화면(CSS clip-path)과 내보내기(캔버스)가 같은 모양
//  - 배치 틀(트리·원형·격자·하트·자유) → 자리 목록 [{x,y,s}] (가운데 좌표·폭, 0~1 비율)
//  - 배경 꾸밈(트리·눈·하트·별밤)
//  - 화면 만들기(buildStage) · 캔버스에 그리기(renderSlide)
(function () {
  const FRAMES = { circle: '⭕ 원형', rounded: '▢ 둥근 사각', star: '⭐ 별', heart: '❤️ 하트', none: '없음' };
  const LAYOUTS = { tree: '🎄 트리', circle: '⭕ 원형', grid: '▦ 격자', heart: '❤️ 하트', free: '자유 (아무 데나)' };
  const PRESETS = { none: '없음 (색만)', tree: '🎄 크리스마스 트리', snow: '❄️ 눈 오는 밤', heart: '❤️ 하트', stars: '✨ 별밤' };

  // 모양 점(0~1 상자 안)
  const STAR = (() => {
    const p = [];
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 0.2 : 0.5, a = -Math.PI / 2 + i * Math.PI / 5;
      p.push([0.5 + r * Math.cos(a), 0.53 + r * Math.sin(a)]);
    }
    return p;
  })();
  const HEART = (() => {
    const p = [];
    for (let i = 0; i < 48; i++) {
      const t = (i / 48) * Math.PI * 2;
      const x = 16 * Math.pow(Math.sin(t), 3);
      const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      p.push([0.5 + x / 34, 0.47 - y / 34]);
    }
    return p;
  })();
  const pct = v => (v * 100).toFixed(2) + '%';
  function clipCss(frame) {
    if (frame === 'circle') return 'circle(50% at 50% 50%)';
    if (frame === 'rounded') return 'inset(0 round 22%)';
    if (frame === 'star') return 'polygon(' + STAR.map(([x, y]) => pct(x) + ' ' + pct(y)).join(',') + ')';
    if (frame === 'heart') return 'polygon(' + HEART.map(([x, y]) => pct(x) + ' ' + pct(y)).join(',') + ')';
    return 'none';
  }
  // 캔버스: (cx,cy) 가운데, 한 변 size 인 상자에 모양 경로
  function shapePath(ctx, frame, cx, cy, size) {
    const x0 = cx - size / 2, y0 = cy - size / 2;
    ctx.beginPath();
    if (frame === 'circle') ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
    else if (frame === 'rounded') {
      const r = size * 0.22;
      if (ctx.roundRect) ctx.roundRect(x0, y0, size, size, r);
      else { ctx.moveTo(x0 + r, y0); ctx.arcTo(x0 + size, y0, x0 + size, y0 + size, r); ctx.arcTo(x0 + size, y0 + size, x0, y0 + size, r); ctx.arcTo(x0, y0 + size, x0, y0, r); ctx.arcTo(x0, y0, x0 + size, y0, r); }
    } else {
      const pts = frame === 'star' ? STAR : frame === 'heart' ? HEART : [[0, 0], [1, 0], [1, 1], [0, 1]];
      pts.forEach(([x, y], i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, x0 + x * size, y0 + y * size));
    }
    ctx.closePath();
  }

  // ── 배치 틀 → 자리 ──
  function slotsFor(layout, W, H) {
    const k = H / W;                         // 세로/가로
    const r4 = v => +v.toFixed(4);
    const out = [];
    if (layout === 'grid') {
      const N = 24;
      const cols = Math.max(2, Math.round(Math.sqrt(N / k))), rows = Math.ceil(N / cols);
      const s = Math.min(0.9 / cols, (0.9 / rows) / k) * 0.86;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        out.push({ x: r4(0.05 + (c + 0.5) * 0.9 / cols), y: r4(0.05 + (r + 0.5) * 0.9 / rows), s: r4(s) });
      }
    } else if (layout === 'tree') {
      // 트리(배경 '크리스마스 트리'와 맞춤): 꼭대기 y=0.1H, 밑동 y=0.86H, 밑동 반폭 0.42H
      const rows = 6, s = Math.min(0.11 * k, 0.13);
      for (let r = 0; r < rows; r++) {
        const y = 0.27 + r * 0.11;
        const half = ((y - 0.1) / 0.76) * 0.42 * k * 0.78;   // 그 높이의 트리 반폭(가로 비율), 가장자리 여유
        const n = r + 1;
        for (let j = 0; j < n; j++) out.push({ x: r4(0.5 + (n === 1 ? 0 : (j / (n - 1) - 0.5) * 2 * half)), y: r4(y), s: r4(s) });
      }
    } else if (layout === 'circle') {
      const m = Math.min(W, H), s = 0.11 * m / W;
      const ring = (n, rad, off) => { for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + off + i * 2 * Math.PI / n; out.push({ x: r4(0.5 + rad * m * Math.cos(a) / W), y: r4(0.5 + rad * m * Math.sin(a) / H), s: r4(s) }); } };
      ring(14, 0.38, 0); ring(7, 0.2, Math.PI / 7); out.push({ x: 0.5, y: 0.5, s: r4(s) });
    } else if (layout === 'heart') {
      const m = Math.min(W, H), s = 0.095 * m / W;
      for (let i = 0; i < 20; i++) {
        const t = (i / 20) * Math.PI * 2;
        const x = 16 * Math.pow(Math.sin(t), 3), y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
        out.push({ x: r4(0.5 + (x / 17) * 0.4 * m / W), y: r4(0.5 - (y / 17) * 0.4 * m / H), s: r4(s) });
      }
      out.push({ x: 0.5, y: r4(0.48), s: r4(s * 1.3) });
    }
    return out;
  }

  // ── 배경 꾸밈 ──
  function seeded(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
  function paintPreset(ctx, preset, W, H) {
    const m = Math.min(W, H);
    if (preset === 'tree') {
      const cx = W / 2, top = 0.1 * H, base = 0.86 * H, half = 0.42 * H;
      ctx.fillStyle = '#7a4a24'; ctx.fillRect(cx - 0.05 * H, base - 0.01 * H, 0.1 * H, 0.1 * H);
      const tiers = [[0, 0.42], [0.25, 0.72], [0.5, 1]];
      const greens = ['#2e8b3e', '#25803a', '#1f7334'];
      tiers.slice().reverse().forEach(([t0, t1], i) => {
        const y0 = top + (base - top) * t0 * 0.85, y1 = top + (base - top) * t1;
        const hw = half * t1;
        ctx.fillStyle = greens[i]; ctx.beginPath(); ctx.moveTo(cx, y0); ctx.lineTo(cx + hw, y1); ctx.lineTo(cx - hw, y1); ctx.closePath(); ctx.fill();
      });
      // 꼭대기 별
      ctx.fillStyle = '#ffd43b'; ctx.save(); ctx.translate(cx - 0.06 * H, top - 0.075 * H);
      ctx.beginPath(); STAR.forEach(([x, y], i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, x * 0.12 * H, y * 0.12 * H)); ctx.closePath(); ctx.fill(); ctx.restore();
    } else if (preset === 'snow' || preset === 'stars') {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, preset === 'snow' ? '#16324f' : '#0b1026'); g.addColorStop(1, preset === 'snow' ? '#3b6a91' : '#28215a');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      const rnd = seeded(preset === 'snow' ? 7 : 11);
      const n = Math.round((W * H) / (preset === 'snow' ? 9000 : 14000));
      for (let i = 0; i < n; i++) {
        const r = (preset === 'snow' ? 1.5 + rnd() * 4 : 0.6 + rnd() * 1.8) * m / 1000;
        ctx.fillStyle = preset === 'snow' ? 'rgba(255,255,255,' + (0.5 + rnd() * 0.5) + ')' : 'rgba(255,250,220,' + (0.4 + rnd() * 0.6) + ')';
        ctx.beginPath(); ctx.arc(rnd() * W, rnd() * H, Math.max(0.8, r), 0, Math.PI * 2); ctx.fill();
      }
      if (preset === 'snow') { ctx.fillStyle = '#f4f8ff'; ctx.beginPath(); ctx.ellipse(W / 2, H * 1.08, W * 0.8, H * 0.16, 0, 0, Math.PI * 2); ctx.fill(); }
    } else if (preset === 'heart') {
      ctx.fillStyle = '#ffb3c7'; ctx.save(); ctx.translate(W / 2 - 0.45 * m, H / 2 - 0.45 * m);
      ctx.beginPath(); HEART.forEach(([x, y], i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, x * 0.9 * m, y * 0.9 * m)); ctx.closePath(); ctx.fill(); ctx.restore();
    }
  }
  function drawCover(ctx, img, W, H) {
    const s = Math.max(W / img.naturalWidth, H / img.naturalHeight);
    const w = img.naturalWidth * s, h = img.naturalHeight * s;
    ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
  }
  // 이 장의 배경: 슬라이드마다 따로 정했으면 그것, 아니면 공통 배경 (art.slide_bgs[i] = {url, color, preset} | null)
  function slideArt(art, slide) {
    const o = art.kind === 'slides' && Array.isArray(art.slide_bgs) ? art.slide_bgs[slide || 0] : null;
    return o ? { ...art, bg_url: o.url || null, bg_color: o.color || '#ffffff', bg_preset: o.preset || 'none', own_bg: true } : art;
  }
  function paintBackground(ctx, art, bgImg) {
    const W = art.width, H = art.height;
    ctx.fillStyle = art.bg_color || '#ffffff'; ctx.fillRect(0, 0, W, H);
    if (bgImg) drawCover(ctx, bgImg, W, H);
    else paintPreset(ctx, art.bg_preset, W, H);
  }

  function loadImage(src) {
    return new Promise((resolve) => {
      if (!src) return resolve(null);
      const im = new Image(); im.crossOrigin = 'anonymous'; im.decoding = 'async';
      im.onload = () => resolve(im); im.onerror = () => resolve(null);
      im.src = src;
    });
  }

  // 그림 하나를 캔버스에: 테두리 색으로 모양 채우고, 안쪽(92%)을 흰색 + 그림(비율 유지)
  function drawItem(ctx, art, it, img, alpha) {
    const W = art.width, H = art.height;
    const size = it.s * W, cx = it.x * W, cy = it.y * H;
    const frame = it.frame || art.frame || 'circle';
    ctx.save(); ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.translate(cx, cy); ctx.rotate((it.rot || 0) * Math.PI / 180); ctx.translate(-cx, -cy);
    if (frame !== 'none') {
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.25)'; ctx.shadowBlur = size * 0.06; ctx.shadowOffsetY = size * 0.02;
      ctx.fillStyle = it.frame_color || art.frame_color || '#ffffff'; shapePath(ctx, frame, cx, cy, size); ctx.fill(); ctx.restore();
      ctx.save(); shapePath(ctx, frame, cx, cy, size * 0.9); ctx.clip();
      ctx.fillStyle = '#ffffff'; ctx.fillRect(cx - size / 2, cy - size / 2, size, size);
    } else ctx.save();
    if (img) {
      const inner = frame === 'none' ? size : size * (frame === 'star' ? 0.62 : frame === 'heart' ? 0.7 : 0.86);
      const ar = img.naturalWidth / img.naturalHeight;
      const w = ar >= 1 ? inner : inner * ar, h = ar >= 1 ? inner / ar : inner;
      const oy = frame === 'heart' ? -size * 0.04 : frame === 'star' ? size * 0.03 : 0;
      ctx.drawImage(img, cx - w / 2, cy - h / 2 + oy, w, h);
    }
    ctx.restore();
    if (art.show_names && it.name) {
      const fs = Math.max(12, size * 0.13);
      ctx.font = '700 ' + fs + 'px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.lineWidth = fs * 0.25; ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.strokeText(it.name, cx, cy + size / 2 + fs * 0.2);
      ctx.fillStyle = '#fff'; ctx.fillText(it.name, cx, cy + size / 2 + fs * 0.2);
    }
    ctx.restore();
  }

  // 슬라이드 하나를 캔버스에 (images: {url: Image})
  // 슬라이드 제목 (롤링페이퍼: 「민수에게」 등). 모든 장이 같은 모양 art.title_style {x, y(가운데, 0~1), s(글자 높이/그림 높이), font, color, bg}
  const slideTitle = (art, slide) => art.kind === 'slides' ? String((art.slide_titles || [])[slide] || '') : '';
  const TITLE_FONTS = {   // functions/api/group-art.js 의 TITLE_FONTS 와 같게
    system: { name: '기본 (굵게)', fam: 'system-ui, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif', w: 800 },
    jua: { name: '주아 (동글)', fam: '"Jua"', w: 400, q: 'Jua' },
    dohyeon: { name: '도현 (반듯)', fam: '"Do Hyeon"', w: 400, q: 'Do+Hyeon' },
    blackhan: { name: '검은고딕 (아주 굵게)', fam: '"Black Han Sans"', w: 400, q: 'Black+Han+Sans' },
    gaegu: { name: '개구 (손글씨)', fam: '"Gaegu"', w: 700, q: 'Gaegu:wght@700' },
    pen: { name: '나눔펜 (펜글씨)', fam: '"Nanum Pen Script"', w: 400, q: 'Nanum+Pen+Script' },
    gowun: { name: '고운돋움 (부드럽게)', fam: '"Gowun Dodum"', w: 400, q: 'Gowun+Dodum' },
  };
  const TITLE_BGS = { white: '흰 띠', dark: '어두운 띠', none: '띠 없음' };
  function titleStyle(art) {
    const t = art.title_style || {}, W = art.width, H = art.height;
    const font = TITLE_FONTS[t.font] ? t.font : 'system', bg = TITLE_BGS[t.bg] ? t.bg : 'white';
    const s = t.s > 0 ? t.s : Math.min(0.05, 0.06 * W / H);
    return { x: t.x != null ? t.x : 0.5, y: t.y != null ? t.y : 0.02 + s * 0.8, s, font, bg,
      color: /^#[0-9a-fA-F]{6}$/.test(t.color || '') ? t.color : bg === 'white' ? '#222222' : '#ffffff', f: TITLE_FONTS[font] };
  }
  const fontReady = {};
  function ensureFont(key) {
    const f = TITLE_FONTS[key];
    if (!f || !f.q) return Promise.resolve();
    if (!fontReady[key]) {
      const l = document.createElement('link'); l.rel = 'stylesheet';
      l.href = 'https://fonts.googleapis.com/css2?family=' + f.q + '&display=swap';
      document.head.append(l);
      fontReady[key] = new Promise(r => { l.onload = r; l.onerror = r; setTimeout(r, 4000); })
        .then(() => document.fonts && document.fonts.load(f.w + ' 40px ' + f.fam, '가나다')).catch(() => {});
    }
    return fontReady[key];
  }
  function drawTitle(ctx, art, slide) {
    const t = slideTitle(art, slide); if (!t) return;
    const st = titleStyle(art), W = art.width, H = art.height, fs = Math.round(st.s * H);
    ctx.save();
    ctx.font = st.f.w + ' ' + fs + 'px ' + st.f.fam;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const tw = Math.min(ctx.measureText(t).width, W * 0.95), padX = fs * 0.7, bh = fs * 1.6;
    const cx = st.x * W, cy = st.y * H;
    if (st.bg !== 'none') {
      ctx.fillStyle = st.bg === 'dark' ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.9)';
      const x0 = cx - tw / 2 - padX, y = cy - bh / 2, w0 = tw + padX * 2, r = bh / 2;
      ctx.beginPath(); ctx.moveTo(x0 + r, y); ctx.arcTo(x0 + w0, y, x0 + w0, y + bh, r); ctx.arcTo(x0 + w0, y + bh, x0, y + bh, r);
      ctx.arcTo(x0, y + bh, x0, y, r); ctx.arcTo(x0, y, x0 + w0, y, r); ctx.closePath(); ctx.fill();
    } else { ctx.shadowColor = 'rgba(0,0,0,0.75)'; ctx.shadowBlur = fs * 0.15; ctx.shadowOffsetY = fs * 0.04; }
    ctx.fillStyle = st.color; ctx.fillText(t, cx, cy, W * 0.95);
    ctx.restore();
  }
  function renderSlide(ctx, art, items, slide, images, bgImg, revealUntil) {
    const sa = slideArt(art, slide);
    paintBackground(ctx, sa, sa.own_bg ? (images[sa.bg_url] || null) : bgImg);
    const list = items.filter(it => (it.slide || 0) === slide).sort((a, b) => (a.z - b.z) || (a.id - b.id));
    list.forEach((it, i) => {
      if (revealUntil != null && i >= revealUntil) return;
      const a = revealUntil != null && i >= revealUntil - 1 ? Math.min(1, revealUntil - i) : 1;
      drawItem(ctx, art, it, images[it.url], a);
    });
    drawTitle(ctx, art, slide);
  }
  async function loadAll(art, items) {
    const images = {};
    await Promise.all([...new Set(items.map(it => it.url))].map(async u => { images[u] = await loadImage(u); }));
    const bgImg = await loadImage(art.bg_url);
    // 장마다 따로 올린 배경 그림도 미리 불러 둠 (images[url])
    await Promise.all([...new Set((art.slide_bgs || []).filter(o => o && o.url).map(o => o.url))].map(async u => { images[u] = await loadImage(u); }));
    if (art.kind === 'slides') await ensureFont(titleStyle(art).font);   // 내보내기 캔버스에 글씨체가 들어가게
    return { images, bgImg };
  }

  // ── 화면(DOM) ──
  // 반환: {root, update(art, items, slide)} — 그림은 % 위치라 화면 크기가 바뀌어도 그대로
  function buildStage(host) {
    const root = document.createElement('div');
    root.className = 'ga-stage';
    root.style.cssText = 'position:relative;width:100%;overflow:hidden;background:#fff;touch-action:none;user-select:none;-webkit-user-select:none';
    const bg = document.createElement('canvas'); bg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
    const layer = document.createElement('div'); layer.style.cssText = 'position:absolute;inset:0';
    const ttl = document.createElement('div'); ttl.className = 'ga-title';
    ttl.style.cssText = 'position:absolute;transform:translate(-50%,-50%);z-index:100000;border-radius:999px;white-space:nowrap;max-width:95%;overflow:hidden;text-overflow:ellipsis;pointer-events:none;display:none;line-height:1.6;box-sizing:border-box';
    root.style.containerType = 'inline-size';
    root.append(bg, layer, ttl); host.append(root);
    let lastBgKey = '', bgImg = null, bgUrl = '';
    const nodes = new Map();
    async function paintBg(art) {
      const key = [art.width, art.height, art.bg_color, art.bg_preset, art.bg_url].join('|');
      if (key === lastBgKey) return;
      lastBgKey = key;
      if (art.bg_url !== bgUrl) { bgUrl = art.bg_url; bgImg = await loadImage(art.bg_url); }
      const sc = Math.min(1, 1600 / Math.max(art.width, art.height));
      bg.width = Math.round(art.width * sc); bg.height = Math.round(art.height * sc);
      const c = bg.getContext('2d'); c.setTransform(sc, 0, 0, sc, 0, 0);
      paintBackground(c, art, bgImg);
    }
    function itemNode(it) {
      let n = nodes.get(it.id);
      if (!n) {
        n = document.createElement('div'); n.className = 'ga-item'; n.dataset.id = it.id;
        n.style.cssText = 'position:absolute;box-sizing:border-box';
        const outer = document.createElement('div'); outer.className = 'ga-outer'; outer.style.cssText = 'position:absolute;inset:0;filter:drop-shadow(0 2px 4px rgba(0,0,0,.3))';
        const shape = document.createElement('div'); shape.className = 'ga-shape'; shape.style.cssText = 'position:absolute;inset:0';
        const inner = document.createElement('div'); inner.className = 'ga-inner'; inner.style.cssText = 'position:absolute;inset:5%;background:#fff;display:flex;align-items:center;justify-content:center';
        const img = document.createElement('img'); img.alt = ''; img.draggable = false; img.decoding = 'async'; img.loading = 'lazy';
        img.style.cssText = 'max-width:100%;max-height:100%;object-fit:contain;pointer-events:none';
        const name = document.createElement('div'); name.className = 'ga-name';
        name.style.cssText = 'position:absolute;left:50%;top:100%;transform:translateX(-50%);white-space:nowrap;font:700 clamp(9px,1.4vw,15px)/1.3 system-ui,sans-serif;color:#fff;text-shadow:0 1px 3px #000;pointer-events:none';
        inner.append(img); shape.append(inner); outer.append(shape); n.append(outer, name);
        nodes.set(it.id, n);
      }
      return n;
    }
    function placeItem(n, art, it) {
      const W = art.width, H = art.height;
      const hFrac = it.s * W / H;
      n.style.left = pct(it.x - it.s / 2); n.style.top = pct(it.y - hFrac / 2);
      n.style.width = pct(it.s); n.style.height = pct(hFrac);
      n.style.transform = it.rot ? 'rotate(' + it.rot + 'deg)' : '';
      n.style.zIndex = String(1000 + (it.z || 0));
      const frame = it.frame || art.frame || 'circle';
      const shape = n.querySelector('.ga-shape'), inner = n.querySelector('.ga-inner'), img = n.querySelector('img');
      const clip = clipCss(frame);
      shape.style.clipPath = clip; shape.style.webkitClipPath = clip;
      shape.style.background = frame === 'none' ? 'transparent' : (it.frame_color || art.frame_color || '#ffffff');
      inner.style.clipPath = clip; inner.style.webkitClipPath = clip;
      inner.style.inset = frame === 'none' ? '0' : '5%';
      inner.style.background = frame === 'none' ? 'transparent' : '#fff';
      const pad = frame === 'none' ? 0 : frame === 'star' ? 19 : frame === 'heart' ? 15 : 7;
      inner.style.padding = pad + '%'; inner.style.boxSizing = 'border-box';
      inner.style.paddingBottom = frame === 'heart' ? (pad + 8) + '%' : inner.style.padding;
      inner.style.paddingTop = frame === 'star' ? (pad + 4) + '%' : frame === 'heart' ? (pad - 4) + '%' : inner.style.paddingTop;
      if (img.getAttribute('src') !== it.url) img.src = it.url;
      n.querySelector('.ga-name').textContent = art.show_names && it.name ? it.name : '';
    }
    return {
      root, nodes, title: ttl,
      async update(art, items, slide) {
        root.style.aspectRatio = art.width + ' / ' + art.height;
        await paintBg(slideArt(art, slide));
        const keep = new Set();
        items.filter(it => (it.slide || 0) === slide).forEach(it => {
          const n = itemNode(it); placeItem(n, art, it); keep.add(it.id);
          if (n.parentNode !== layer) layer.append(n);
        });
        for (const [id, n] of nodes) if (!keep.has(id)) { n.remove(); nodes.delete(id); }
        const t = slideTitle(art, slide);
        ttl.style.display = t ? '' : 'none';
        if (ttl.firstChild && ttl.firstChild.nodeType === 3) ttl.firstChild.nodeValue = t; else ttl.prepend(document.createTextNode(t));
        // 캔버스와 같은 모양 — cqw = 무대 너비의 1%
        const st = titleStyle(art), fq = st.s * art.height / art.width * 100;
        ensureFont(st.font);
        ttl.style.left = (st.x * 100) + '%'; ttl.style.top = (st.y * 100) + '%';
        ttl.style.fontSize = fq.toFixed(3) + 'cqw'; ttl.style.padding = '0 ' + (fq * 0.7).toFixed(3) + 'cqw';
        ttl.style.fontFamily = st.f.fam; ttl.style.fontWeight = String(st.f.w); ttl.style.color = st.color;
        ttl.style.background = st.bg === 'dark' ? 'rgba(0,0,0,.6)' : st.bg === 'white' ? 'rgba(255,255,255,.9)' : 'transparent';
        ttl.style.textShadow = st.bg === 'none' ? '0 0.04em 0.15em rgba(0,0,0,.75)' : '';
      },
    };
  }

  window.GroupArt = { slideArt, slideTitle, titleStyle, TITLE_FONTS, TITLE_BGS, ensureFont, FRAMES, LAYOUTS, PRESETS, clipCss, shapePath, slotsFor, paintBackground, drawItem, renderSlide, loadAll, loadImage, buildStage };
})();
