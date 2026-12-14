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

  async function send() {
    if (busy) return;
    const img = prepareImage();
    if (!img) { toast('먼저 그림을 그려 주세요.', false); return; }
    let page = null;
    const choose = state.pages && (state.pick ? state.pages.length >= 1 : state.pages.length > 1);
    if (choose) page = await pickPage();
    if (choose && page == null) return;
    if (page === -1) page = null;
    if (page != null) {
      const pt = state.pages[page] || (page + 1) + '번째 장';
      if (!confirm('지금 그림을 「' + pt + '」 장에 보낼까요?\n\n· 단체 그림 화면에서 모두에게 보여요.\n· 보낸 그림은 그대로 있고, 새 그림이 하나 더 들어가요.\n· 얼굴 사진이나 이름처럼 나를 알 수 있는 것은 그리지 마세요.')) return;
    } else if (!confirm('지금 그림을 「' + (state.title || '단체 그림') + '」에 보낼까요?\n\n· 단체 그림 화면에서 모두에게 보여요.\n· 여러 번 보내면 보낼 때마다 새 그림이 들어가요.\n· 얼굴 사진이나 이름처럼 나를 알 수 있는 것은 그리지 마세요.')) return;
    busy = true; sendBtn.disabled = true; sendBtn.textContent = '보내는 중...';
    try {
      const headers = { 'Content-Type': 'application/json', 'X-Device-Id': deviceId() };
      try { const s = window.BoldAuth && await window.BoldAuth.session(); if (s) headers.Authorization = 'Bearer ' + s.access_token; } catch (e) {}
      const r = await fetch('/api/group-art', { method: 'POST', headers, body: JSON.stringify(page == null ? { image: img.url, ar: img.ar } : { image: img.url, ar: img.ar, slide: page }) });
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
