// 단체 그리기 (첫 화면): 켜져 있으면 「🎄 단체 그림 보기」 단추, 직접 그리기에 「🎄 단체 그림에 보내기」 단추.
// 꺼지면 둘 다 사라진다(1분마다 확인). 회원·비회원 모두 보낼 수 있고, 같은 사람(기기)이 다시 보내면 그림만 바뀐다.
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

  function renderPill() {
    let hidden = false; try { hidden = sessionStorage.getItem('ga_pill_hidden') === (state.id || ''); } catch (e) {}
    if (!state.on || hidden) { if (pill) { pill.remove(); pill = null; } return; }
    if (!pill) {
      pill = document.createElement('div');
      pill.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:9000;display:flex;align-items:center;gap:4px;background:#fbea1a;border:3px solid #000;border-radius:999px;box-shadow:0 6px 18px rgba(0,0,0,.35);padding:4px 6px 4px 14px;font:800 15px system-ui,sans-serif';
      const a = document.createElement('a'); a.href = '/group-art.html'; a.style.cssText = 'color:#000;text-decoration:none;padding:6px 4px';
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
    sendBtn.title = '「' + (state.title || '단체 그림') + '」에 지금 그림을 보내요. 다시 보내면 바뀌어요.';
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

  async function send() {
    if (busy) return;
    const img = prepareImage();
    if (!img) { toast('먼저 그림을 그려 주세요.', false); return; }
    if (!confirm('지금 그림을 「' + (state.title || '단체 그림') + '」에 보낼까요?\n\n· 단체 그림 화면에서 모두에게 보여요.\n· 다시 보내면 먼저 보낸 그림이 이 그림으로 바뀌어요.\n· 얼굴 사진이나 이름처럼 나를 알 수 있는 것은 그리지 마세요.')) return;
    busy = true; sendBtn.disabled = true; sendBtn.textContent = '보내는 중...';
    try {
      const headers = { 'Content-Type': 'application/json', 'X-Device-Id': deviceId() };
      try { const s = window.BoldAuth && await window.BoldAuth.session(); if (s) headers.Authorization = 'Bearer ' + s.access_token; } catch (e) {}
      const r = await fetch('/api/group-art', { method: 'POST', headers, body: JSON.stringify({ image: img.url, ar: img.ar }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast(d.error || '보내지 못했어요. 잠시 뒤 다시 해 주세요.', false);
        if (d.code === 'off' || d.code === 'closed') check();
        return;
      }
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
