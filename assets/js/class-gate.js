// 비회원 AI "수업 시작" 창 + AI 요청에 기기 번호(X-Device-Id) 붙이기. save-guard.js 다음에 불러온다.
// 서버가 AI 요청을 403 {code:'class_required'} 로 막으면 "수업을 시작하시겠습니까?" 창을 띄우고,
// 비밀번호가 맞으면(/api/class-unlock) 같은 요청을 한 번 다시 보낸다. 같은 인터넷 주소의 다른 기기는 그 시간 동안 창 없이 쓴다.
(function () {
  const AI_PATH = /^\/api\/(?:imagine|storyboard|story-text|story-scene|story-direct|story-tts)(?:[?#]|$)/;
  const prevFetch = window.fetch;
  let pending = null; // 창이 이미 떠 있으면 같은 결과를 함께 기다림

  // 기기 번호(0029·0030): AI 를 "기기 한 대당 1시간 N번"(비회원 10·회원 20)으로 세기 위한 무작위 값. 이 기기 브라우저에만 저장.
  // 서버는 날짜·비밀값과 섞은 해시만 남긴다(처리방침 2조·10조). 저장이 막힌 브라우저는 이 창이 열려 있는 동안만 쓴다.
  let deviceId = '';
  function getDeviceId() {
    if (deviceId) return deviceId;
    try { deviceId = localStorage.getItem('bold_device_id') || ''; } catch (e) {}
    if (!/^[A-Za-z0-9-]{16,64}$/.test(deviceId)) {
      try { deviceId = crypto.randomUUID(); }
      catch (e) { deviceId = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''); }
      try { localStorage.setItem('bold_device_id', deviceId); } catch (e) {}
    }
    return deviceId;
  }
  function withDevice(init) {
    init = Object.assign({}, init);
    const h = new Headers(init.headers || {});
    if (!h.has('X-Device-Id')) h.set('X-Device-Id', getDeviceId());
    init.headers = h;
    return init;
  }

  function timeText(iso) {
    try { return new Date(iso).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; }
  }
  function toast(msg) {
    const t = document.createElement('div');
    t.textContent = msg;
    t.style.cssText = 'position:fixed;left:50%;top:18px;transform:translateX(-50%);z-index:2147483001;background:#1b7f4b;color:#fff;' +
      'padding:12px 18px;border-radius:12px;font:600 15px/1.4 system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.25);max-width:calc(100% - 32px);text-align:center';
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 4500);
  }

  function ask(info) {
    if (pending) return pending;
    pending = new Promise(resolve => {
      const hours = info.hours || 6;
      const ov = document.createElement('div');
      ov.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px';
      const box = document.createElement('div');
      box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
      box.style.cssText = 'background:#fff;color:#222;border-radius:18px;padding:22px 20px;width:100%;max-width:360px;box-sizing:border-box;' +
        'font:15px/1.5 system-ui,sans-serif;box-shadow:0 12px 40px rgba(0,0,0,.3)';
      const h = document.createElement('div');
      h.textContent = '🏫 수업을 시작하시겠습니까?';
      h.style.cssText = 'font-size:19px;font-weight:800;margin-bottom:8px';
      const p = document.createElement('div');
      p.textContent = '수업 비밀번호를 넣으면 이 와이파이(인터넷)에 연결된 기기 모두 ' + hours + '시간 동안 AI를 쓸 수 있어요.';
      p.style.cssText = 'color:#555;font-size:14px;margin-bottom:10px';
      const hint = document.createElement('div');
      hint.textContent = '💡 힌트: ' + (info.hint || '');
      hint.style.cssText = 'background:#fff6d6;border-radius:10px;padding:8px 10px;font-size:14px;margin-bottom:10px';
      if (!info.hint) hint.style.display = 'none';
      const inp = document.createElement('input');
      inp.type = 'password'; inp.autocomplete = 'off'; inp.maxLength = 60; inp.placeholder = '수업 비밀번호';
      inp.style.cssText = 'width:100%;box-sizing:border-box;padding:12px;border:2px solid #ddd;border-radius:10px;font-size:16px;margin-bottom:6px';
      const err = document.createElement('div');
      err.style.cssText = 'color:#E63946;font-size:13px;min-height:18px;margin-bottom:8px';
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;gap:8px';
      const cancel = document.createElement('button');
      cancel.type = 'button'; cancel.textContent = '취소';
      cancel.style.cssText = 'flex:1;padding:12px;border:0;border-radius:10px;background:#eee;color:#333;font-size:15px;cursor:pointer';
      const go = document.createElement('button');
      go.type = 'button'; go.textContent = '수업 시작';
      go.style.cssText = 'flex:2;padding:12px;border:0;border-radius:10px;background:#5b3df5;color:#fff;font-size:15px;font-weight:700;cursor:pointer';
      row.append(cancel, go);
      box.append(h, p, hint, inp, err, row);
      ov.appendChild(box);
      document.body.appendChild(ov);
      setTimeout(() => inp.focus(), 50);

      const done = v => { ov.remove(); pending = null; resolve(v); };
      cancel.onclick = () => done(false);
      let busy = false;
      async function submit() {
        if (busy) return;
        if (!inp.value.trim()) { err.textContent = '비밀번호를 넣어 주세요.'; return; }
        busy = true; go.disabled = true; err.style.color = '#555'; err.textContent = '확인 중...';
        try {
          const r = await prevFetch('/api/class-unlock', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pw: inp.value }),
          });
          const d = await r.json().catch(() => ({}));
          err.style.color = '#E63946';
          if (r.ok && d.ok) {
            done(true);
            toast(d.until ? '✅ 수업이 시작됐어요! ' + timeText(d.until) + '까지 AI를 쓸 수 있어요.' : '✅ 수업이 시작됐어요!');
            return;
          }
          if (d.reason === 'too_many') err.textContent = '너무 많이 틀렸어요. ' + Math.ceil((d.retry_after_sec || 900) / 60) + '분 뒤에 다시 해 주세요.';
          else if (d.reason === 'wrong') err.textContent = '비밀번호가 맞지 않아요 🔒' + (d.left != null ? ' (남은 기회 ' + d.left + '번)' : '');
          else err.textContent = d.error || '잠시 뒤 다시 해 주세요.';
          inp.select();
        } catch (e) {
          err.style.color = '#E63946'; err.textContent = '서버에 연결할 수 없어요. 잠시 뒤 다시 해 주세요.';
        }
        busy = false; go.disabled = false;
      }
      go.onclick = submit;
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') done(false); });
    });
    return pending;
  }

  window.fetch = async function (input, init) {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    const method = String((init && init.method) || 'GET').toUpperCase();
    const isAi = AI_PATH.test(url) && method === 'POST';
    if (isAi) { try { init = withDevice(init); } catch (e) {} }
    const res = await prevFetch.call(this, input, init);
    try {
      if (res.status !== 403 || !isAi) return res;
      const d = await res.clone().json().catch(() => null);
      if (!d || d.code !== 'class_required') return res;
      if (!(await ask(d))) return res;           // 취소하면 원래 응답(안내 문구)을 그대로 돌려줌
      return prevFetch.call(this, input, init);  // 수업 시작 뒤 한 번만 다시 보냄
    } catch (e) { return res; }
  };
})();
