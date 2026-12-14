// 단체 그리기 (첫 화면): 켜져 있으면 「🎄 단체 그림 보기」 단추, 직접 그리기에 「🎄 단체 그림에 보내기」 단추.
// 꺼지면 둘 다 사라진다(1분마다 확인). 회원·비회원 모두 보낼 수 있고, 여러 번 보내면 그때마다 새 그림으로 들어간다.
(function () {
  let state = { on: false };
  let pill = null, sendBtn = null, busy = false;

  function deviceId() {
    let id = '';
    try { id = localStorage.getItem('bold_device_id') || ''; } catch (e) {}
    if (!/^[A-Za-z0-9-]{16,64}$/.test(id)) {
      try { id = crypto.randomUUID(); } catch (e) { id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''); }
      try { localStorage.setItem('bold_device_id', id); } catch (e) {}
    }
    return id;
  }
  function toast(text, ok) {
    const t = document.createElement('div');
    t.setAttribute('role', 'status');
    t.style.cssText = 'position:fixed;left:50%;top:18px;transform:translateX(-50%);z-index:2147483001;background:' + (ok ? '#1b7f4b' : '#a12a2a') +
      ';color:#fff;padding:12px 18px;border-radius:12px;font:600 15px/1.4 system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.25);max-width:calc(100% - 32px);text-align:center';
    t.textContent = text; document.body.appendChild(t); setTimeout(() => t.remove(), 4500);
  }

  // 단체 그림 보기: 새 창이 아니라 이 화면 위에 창(모달)으로
  let viewer = null, viewerOverflow = '';
  function closeViewer() {
    if (!viewer) return;
    viewer.remove(); viewer = null; document.body.style.overflow = viewerOverflow;
    document.removeEventListener('keydown', viewerKey, true);
    if (pill) { const a = pill.querySelector('a'); if (a) a.focus(); }
  }
  function viewerKey(e) { if (e.key === 'Escape') { e.preventDefault(); closeViewer(); } }
  function openViewer() {
    if (viewer) return;
    viewer = document.createElement('div');
    viewer.setAttribute('role', 'dialog'); viewer.setAttribute('aria-modal', 'true'); viewer.setAttribute('aria-label', (state.title || '단체 그림') + ' 보기');
    viewer.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center;padding:min(3vw,24px);box-sizing:border-box';
    const box = document.createElement('div');
    box.style.cssText = 'position:relative;width:min(1200px,100%);height:100%;border:3px solid #fbea1a;border-radius:14px;overflow:hidden;background:#12081a;box-shadow:0 10px 40px rgba(0,0,0,.6)';
    const fr = document.createElement('iframe');
    fr.src = '/group-art.html?modal=1'; fr.title = (state.title || '단체 그림') + ' 보기';
    fr.allow = 'fullscreen'; fr.allowFullscreen = true;
    fr.style.cssText = 'width:100%;height:100%;border:0;display:block;background:#12081a';
    fr.onload = () => { try { fr.contentWindow.focus(); } catch (e) {} };
    box.append(fr); viewer.append(box);
    viewer.addEventListener('click', e => { if (e.target === viewer) closeViewer(); });
    viewerOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', viewerKey, true);
    document.body.appendChild(viewer);
  }
  window.addEventListener('message', e => {
    if (e.origin === location.origin && e.data && e.data.type === 'ga-close') closeViewer();
  });

  function renderPill() {
    let hidden = false; try { hidden = sessionStorage.getItem('ga_pill_hidden') === (state.id || ''); } catch (e) {}
    if (!state.on || hidden) { if (pill) { pill.remove(); pill = null; } return; }
    if (!pill) {
      pill = document.createElement('div');
      pill.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:9000;display:flex;align-items:center;gap:4px;background:#fbea1a;border:3px solid #000;border-radius:999px;box-shadow:0 6px 18px rgba(0,0,0,.35);padding:4px 6px 4px 14px;font:800 15px system-ui,sans-serif';
      const a = document.createElement('a'); a.href = '/group-art.html'; a.style.cssText = 'color:#000;text-decoration:none;padding:6px 4px';
      a.onclick = e => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); openViewer(); };
      const x = document.createElement('button'); x.type = 'button'; x.textContent = '✕'; x.title = '이 단추 숨기기';
      x.style.cssText = 'border:0;background:transparent;font:800 15px system-ui;cursor:pointer;padding:6px 8px;color:#000';
      x.onclick = () => { try { sessionStorage.setItem('ga_pill_hidden', state.id || ''); } catch (e) {} renderPill(); };
      pill.append(a, x); document.body.appendChild(pill);
    }
    pill.firstChild.textContent = '🎄 ' + (state.title || '단체 그림') + ' 보기';
  }

  function renderSend() {
    const row = document.querySelector('button[onclick="saveDrawing()"]');
    const show = state.on && state.accepting && row;
    if (!show) { if (sendBtn) { sendBtn.remove(); sendBtn = null; } return; }
    if (!sendBtn) {
      sendBtn = document.createElement('button'); sendBtn.type = 'button'; sendBtn.className = 'btn btn-yellow'; sendBtn.id = 'btnGroupArtSend';
      sendBtn.style.cssText = 'background:#fbea1a;color:#000';
      sendBtn.onclick = send;
      row.insertAdjacentElement('afterend', sendBtn);
    }
    sendBtn.textContent = '🎄 단체 그림에 보내기';
    sendBtn.title = '「' + (state.title || '단체 그림') + '」에 지금 그림을 보내요. 여러 번 보내도 돼요.';
  }

  // 흰 여백을 잘라내고 긴 변 640px 로 줄인 그림
  function prepareImage() {
    if (typeof window.flattenDrawCanvas !== 'function') return null;
    const src = window.flattenDrawCanvas();
    const w = src.width, h = src.height;
    const d = src.getContext('2d').getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (d[i] < 240 || d[i + 1] < 240 || d[i + 2] < 240) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) return null;
    const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.06) + 4;
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
    const sc = Math.min(1, 640 / Math.max(cw, ch));
    const out = document.createElement('canvas'); out.width = Math.max(1, Math.round(cw * sc)); out.height = Math.max(1, Math.round(ch * sc));
    const c = out.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, out.width, out.height);
    c.imageSmoothingQuality = 'high'; c.drawImage(src, x0, y0, cw, ch, 0, 0, out.width, out.height);
    let url = out.toDataURL('image/webp', 0.9);
    if (!/^data:image\/webp/.test(url)) url = out.toDataURL('image/png');
    return { url, ar: out.width / out.height };
  }

  // 롤링페이퍼: 보낼 장 고르기 (이 기기에서 보낸 장은 ✓ 표시)
  const sentKey = () => 'ga_sent_' + (state.id || '');
  function sentPages() { try { return JSON.parse(localStorage.getItem(sentKey()) || '[]'); } catch (e) { return []; } }
  function markSent(i) { try { const a = sentPages(); if (!a.includes(i)) a.push(i); localStorage.setItem(sentKey(), JSON.stringify(a)); } catch (e) {} }
  // 슬라이드형: 보낼 장 고르기. 롤링페이퍼가 아니면 맨 위에 「아무 장이나」(-1 = 빈 자리에 알아서)
  function pickPage() {
    return new Promise(resolve => {
      const pages = state.pages || [], sent = sentPages();
      const ov = document.createElement('div');
      ov.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:16px';
      const box = document.createElement('div');
      box.style.cssText = 'background:#fff;color:#111;border-radius:16px;padding:16px;width:min(420px,100%);max-height:80vh;overflow:auto;font:15px/1.5 system-ui,sans-serif;box-shadow:0 10px 40px rgba(0,0,0,.4)';
      const h = document.createElement('div'); h.style.cssText = 'font-weight:800;font-size:17px;margin-bottom:4px';
      h.textContent = '📜 어느 장에 보낼까요?';
      const p = document.createElement('div'); p.style.cssText = 'color:#555;font-size:13px;margin-bottom:10px';
      p.textContent = '「' + (state.title || '단체 그림') + '」 · 어느 장이든, 여러 번 보내도 돼요.';
      box.append(h, p);
      const done = v => { ov.remove(); resolve(v); };
      if (!state.pick) {
        const b = document.createElement('button'); b.type = 'button';
        b.style.cssText = 'display:block;width:100%;text-align:left;margin:4px 0 8px;padding:10px 12px;border:2px solid #222;border-radius:10px;background:#fff9db;font:700 15px system-ui;cursor:pointer;color:#111';
        b.textContent = '🎲 아무 장이나 (빈 자리에 알아서)'; b.onclick = () => done(-1); box.append(b);
      }
      pages.forEach((t, i) => {
        const b = document.createElement('button'); b.type = 'button';
        b.style.cssText = 'display:flex;justify-content:space-between;align-items:center;width:100%;text-align:left;margin:4px 0;padding:10px 12px;border:2px solid #222;border-radius:10px;background:' + (sent.includes(i) ? '#e6fcf5' : '#fff') + ';font:700 15px system-ui;cursor:pointer;color:#111';
        const l = document.createElement('span'); l.textContent = (i + 1) + '. ' + (t || (i + 1) + '번째 장');
        const r = document.createElement('span'); r.textContent = sent.includes(i) ? '✓ 보냄' : ''; r.style.cssText = 'color:#2b8a3e;font-size:13px';
        b.append(l, r); b.onclick = () => done(i); box.append(b);
      });
      const c = document.createElement('button'); c.type = 'button'; c.textContent = '취소';
      c.style.cssText = 'margin-top:8px;width:100%;padding:10px;border:0;border-radius:10px;background:#eee;font:700 15px system-ui;cursor:pointer;color:#111';
      c.onclick = () => done(null);
      box.append(c); ov.append(box); ov.onclick = e => { if (e.target === ov) done(null); };
      document.body.appendChild(ov);
    });
  }

  // ── 붙일 자리·크기·테두리 정하기 (보내기 전 마지막 화면) ──
  function loadRender() {
    if (window.GroupArt) return Promise.resolve(true);
    return new Promise(res => { const sc = document.createElement('script'); sc.src = '/assets/js/group-art-render.js'; sc.onload = () => res(!!window.GroupArt); sc.onerror = () => res(false); document.head.appendChild(sc); });
  }
  const SWATCH = ['#ffffff', '#ffd43b', '#ff8787', '#f783ac', '#74c0fc', '#69db7c', '#b197fc', '#222222'];
  // 돌려줌: {x,y,s,frame,frame_color} (내가 정함) | {frame,frame_color} (알아서) | null (취소)
  async function placeDialog(img, page) {
    const okLib = await loadRender();
    let data = null;
    try { const r = await fetch('/api/group-art', { cache: 'no-store' }); const d = await r.json(); if (r.ok && d.on && d.art) data = d; } catch (e) {}
    const GA = window.GroupArt;
    const art = data && data.art;
    const sl = art ? (art.kind === 'slides' ? page : 0) : null;   // 슬라이드형 「아무 장이나」면 자리는 알아서
    const canPlace = !!(okLib && art && sl != null);
    const pic = new Image(); pic.src = img.url; await new Promise(r => { pic.onload = r; pic.onerror = r; });
    return new Promise(resolve => {
      const W = art ? art.width : 1, H = art ? art.height : 1;
      const st = { x: 0.5, y: 0.5, s: Math.min(0.6, Math.max(0.03, (art && art.item_size) || 0.12)), frame: (art && art.frame) || 'circle', color: (art && art.frame_color) || '#ffffff', own: canPlace, fTouched: false, cTouched: false };
      const ov = document.createElement('div');
      ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', '그림 붙일 자리 정하기');
      ov.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center;padding:10px;box-sizing:border-box';
      const box = document.createElement('div');
      box.style.cssText = 'background:#fff;color:#111;border-radius:16px;padding:14px;width:min(680px,100%);max-height:96vh;overflow:auto;font:15px/1.45 system-ui,sans-serif;box-shadow:0 10px 40px rgba(0,0,0,.4);box-sizing:border-box';
      const h = document.createElement('div'); h.style.cssText = 'font-weight:800;font-size:17px;margin-bottom:2px';
      const pt = page != null && state.pages ? (state.pages[page] || (page + 1) + '번째 장') : '';
      h.textContent = '📍 어디에 붙일까요?' + (pt ? ' · ' + pt : '');
      const sub = document.createElement('div'); sub.style.cssText = 'color:#555;font-size:13px;margin-bottom:8px';
      sub.textContent = canPlace ? '내 그림을 끌어서 옮기고, 노란 점을 끌어서 크기를 바꿔요. 테두리 모양과 색도 골라요.' : '테두리 모양과 색을 골라요. 자리는 빈 곳에 알아서 들어가요.';
      box.append(h, sub);
      // 무대: 그 장의 배경·다른 그림 + 내 그림
      let host = null, mine = null, mc = null;
      if (canPlace) {
        host = document.createElement('div');
        host.style.cssText = 'position:relative;margin:0 auto 8px;width:min(100%, calc(52vh * ' + (W / H).toFixed(4) + '));border:2px solid #222;border-radius:8px;overflow:hidden';
        const stg = GA.buildStage(host);
        stg.update(art, (data.items || []).map(it => ({ ...it })), sl);
        stg.root.style.pointerEvents = 'none';
        mine = document.createElement('div');
        mine.style.cssText = 'position:absolute;z-index:99999;cursor:grab;touch-action:none;outline:3px dashed #fbea1a;outline-offset:2px;border-radius:6px';
        mc = document.createElement('canvas'); mc.width = mc.height = 320; mc.style.cssText = 'width:100%;height:100%;display:block;pointer-events:none';
        const hd = document.createElement('div'); hd.className = 'ga-me-handle'; hd.title = '끌어서 크기 바꾸기';
        hd.style.cssText = 'position:absolute;right:-12px;bottom:-12px;width:24px;height:24px;border-radius:50%;background:#fbea1a;border:3px solid #222;cursor:nwse-resize;touch-action:none;box-sizing:border-box';
        mine.append(mc, hd); host.append(mine);
        box.append(host);
      }
      function paintMine() {
        if (!mc) return;
        const g = mc.getContext('2d'); g.clearRect(0, 0, 320, 320);
        GA.drawItem(g, { width: 320, height: 320, frame: st.frame, frame_color: st.color }, { x: 0.5, y: 0.5, s: 0.96, frame: st.frame, frame_color: st.color }, pic);
      }
      function placeMine() {
        if (!mine) return;
        const hf = st.s * W / H;
        st.x = Math.max(0, Math.min(1, st.x)); st.y = Math.max(0, Math.min(1, st.y));
        mine.style.left = ((st.x - st.s / 2) * 100) + '%'; mine.style.top = ((st.y - hf / 2) * 100) + '%';
        mine.style.width = (st.s * 100) + '%'; mine.style.height = (hf * 100) + '%';
        mine.style.display = st.own ? '' : 'none';
        if (size) size.value = String(Math.round(st.s * 100));
      }
      // 끌기: 옮기기·크기
      if (mine) mine.addEventListener('pointerdown', e => {
        e.preventDefault();
        const r = host.getBoundingClientRect(), resize = e.target.classList.contains('ga-me-handle');
        const sx = e.clientX, sy = e.clientY, ox = st.x, oy = st.y, os = st.s;
        mine.setPointerCapture && mine.setPointerCapture(e.pointerId);
        const mv = ev => {
          const dx = (ev.clientX - sx) / r.width, dy = (ev.clientY - sy) / r.height;
          if (resize) st.s = Math.max(0.03, Math.min(0.6, os + Math.max(dx, dy * H / W) * 2));
          else { st.x = ox + dx; st.y = oy + dy; }
          placeMine();
        };
        const up = () => { mine.removeEventListener('pointermove', mv); mine.removeEventListener('pointerup', up); mine.removeEventListener('pointercancel', up); };
        mine.addEventListener('pointermove', mv); mine.addEventListener('pointerup', up); mine.addEventListener('pointercancel', up);
      });
      const row = (label) => { const d = document.createElement('div'); d.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0'; const b = document.createElement('b'); b.textContent = label; b.style.cssText = 'font-size:14px;min-width:64px'; d.append(b); box.append(d); return d; };
      const chip = (txt, on) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = txt; b.style.cssText = 'padding:6px 10px;border-radius:10px;border:2px solid ' + (on ? '#222' : '#ccc') + ';background:' + (on ? '#fff3bf' : '#fff') + ';font:700 14px system-ui;cursor:pointer;color:#111'; return b; };
      let size = null;
      if (canPlace) {
        const r0 = row('자리');
        const draw0 = () => { r0.querySelectorAll('button').forEach(b => b.remove());
          const a = chip('✋ 내가 정하기', st.own), b = chip('🎲 알아서 놓기', !st.own);
          a.onclick = () => { st.own = true; draw0(); placeMine(); }; b.onclick = () => { st.own = false; draw0(); placeMine(); };
          r0.append(a, b); };
        draw0();
        const r1 = row('크기');
        size = document.createElement('input'); size.type = 'range'; size.min = '3'; size.max = '60'; size.step = '1'; size.style.cssText = 'flex:1;min-width:140px';
        size.oninput = () => { st.s = +size.value / 100; st.own = true; draw0(); placeMine(); };
        r1.append(size);
      }
      const r2 = row('테두리');
      const drawFrames = () => { r2.querySelectorAll('button').forEach(b => b.remove());
        Object.entries((GA && GA.FRAMES) || { circle: '⭕ 원형', rounded: '▢ 둥근 사각', star: '⭐ 별', heart: '❤️ 하트', none: '없음' }).forEach(([k, v]) => {
          const b = chip(v, st.frame === k); b.onclick = () => { st.frame = k; st.fTouched = true; drawFrames(); paintMine(); }; r2.append(b); }); };
      drawFrames();
      const r3 = row('테두리 색');
      const drawColors = () => { r3.querySelectorAll('button,input').forEach(b => b.remove());
        SWATCH.forEach(c => { const b = document.createElement('button'); b.type = 'button'; b.title = c; b.setAttribute('aria-label', '테두리 색 ' + c);
          b.style.cssText = 'width:30px;height:30px;border-radius:50%;cursor:pointer;background:' + c + ';border:' + (st.color.toLowerCase() === c ? '3px solid #e8590c' : '2px solid #999');
          b.onclick = () => { st.color = c; st.cTouched = true; drawColors(); paintMine(); }; r3.append(b); });
        const ci = document.createElement('input'); ci.type = 'color'; ci.value = st.color; ci.title = '다른 색'; ci.style.cssText = 'width:40px;height:32px;padding:0;border:0;background:none;cursor:pointer';
        ci.oninput = () => { st.color = ci.value; st.cTouched = true; paintMine(); }; ci.onchange = drawColors; r3.append(ci); };
      drawColors();
      const note = document.createElement('div'); note.style.cssText = 'color:#666;font-size:12.5px;margin:8px 0';
      note.textContent = '· 단체 그림 화면에서 모두에게 보여요. 선생님이 자리를 옮길 수도 있어요.\n· 여러 번 보내면 보낼 때마다 새 그림이 들어가요.\n· 얼굴 사진이나 이름처럼 나를 알 수 있는 것은 그리지 마세요.';
      note.style.whiteSpace = 'pre-line';
      const btns = document.createElement('div'); btns.style.cssText = 'display:flex;gap:8px';
      const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = '취소';
      cancel.style.cssText = 'flex:1;padding:12px;border:0;border-radius:10px;background:#eee;font:700 15px system-ui;cursor:pointer;color:#111';
      const go = document.createElement('button'); go.type = 'button'; go.textContent = '🎄 보내기';
      go.style.cssText = 'flex:2;padding:12px;border:3px solid #000;border-radius:10px;background:#fbea1a;font:800 16px system-ui;cursor:pointer;color:#000';
      btns.append(cancel, go); box.append(note, btns);
      const done = v => { document.removeEventListener('keydown', key, true); ov.remove(); resolve(v); };
      function key(e) { if (e.key === 'Escape') { e.preventDefault(); done(null); } }
      document.addEventListener('keydown', key, true);
      cancel.onclick = () => done(null);
      go.onclick = () => {
        const out = { frame: st.fTouched ? st.frame : null, frame_color: st.cTouched ? st.color : null };
        if (canPlace && st.own) Object.assign(out, { x: +st.x.toFixed(4), y: +st.y.toFixed(4), s: +st.s.toFixed(4) });
        done(out);
      };
      ov.onclick = e => { if (e.target === ov) done(null); };
      ov.append(box); document.body.appendChild(ov);
      paintMine(); placeMine();
    });
  }

  async function send() {
    if (busy) return;
    const img = prepareImage();
    if (!img) { toast('먼저 그림을 그려 주세요.', false); return; }
    let page = null;
    const choose = state.pages && (state.pick ? state.pages.length >= 1 : state.pages.length > 1);
    if (choose) page = await pickPage();
    if (choose && page == null) return;
    if (page === -1) page = null;
    const place = await placeDialog(img, page);
    if (!place) return;
    busy = true; sendBtn.disabled = true; sendBtn.textContent = '보내는 중...';
    try {
      const headers = { 'Content-Type': 'application/json', 'X-Device-Id': deviceId() };
      try { const s = window.BoldAuth && await window.BoldAuth.session(); if (s) headers.Authorization = 'Bearer ' + s.access_token; } catch (e) {}
      const r = await fetch('/api/group-art', { method: 'POST', headers, body: JSON.stringify(Object.assign({ image: img.url, ar: img.ar }, page == null ? {} : { slide: page }, place)) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast(d.error || '보내지 못했어요. 잠시 뒤 다시 해 주세요.', false);
        if (d.code === 'off' || d.code === 'closed' || d.code === 'pick_slide') check();
        return;
      }
      if (page != null) markSent(page);
      toast(d.pending ? (d.replaced ? '🎄 새 그림으로 바꿨어요! 선생님이 확인하면 단체 그림에 나와요.' : '🎄 보냈어요! 선생님이 확인하면 단체 그림에 나와요.')
        : d.replaced ? '🎄 단체 그림의 내 그림을 바꿨어요!' : '🎄 단체 그림에 보냈어요! 「단체 그림 보기」에서 확인해요.', true);
    } catch (e) { toast('보내지 못했어요. 인터넷을 확인해 주세요.', false); }
    finally { busy = false; if (sendBtn) { sendBtn.disabled = false; sendBtn.textContent = '🎄 단체 그림에 보내기'; } }
  }

  async function check() {
    try {
      const r = await fetch('/api/group-art?peek=1', { cache: 'no-store' });
      const d = await r.json();
      state = r.ok && d && d.on ? d : { on: false };
    } catch (e) { /* 오프라인 등: 지금 상태 유지 */ }
    renderPill(); renderSend();
  }
  function start() { check(); setInterval(() => { if (!document.hidden) check(); }, 60000); document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
