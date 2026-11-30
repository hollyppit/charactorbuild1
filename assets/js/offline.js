// 볼드하다 오프라인 도우미 (index.html 맨 끝에서 불러옴, 빌드 없음).
// 1) 서비스 워커(/sw.js) 등록  2) 인터넷 끊김/연결 띠  3) 오프라인에서 AI·저장·로그인 요청이 실패하면 쉬운 안내
// 4) 상단 "📥" 버튼 — 수업 전에 꾸미기·템플릿 그림을 미리 받아 두기
(function () {
  const OK_OFFLINE = /^\/api\/(items|positions)(?:[?#]|$)/;
  const OFFLINE_CATS = { deco: ['bg', 'character', 'effect', 'prop'], all: ['bg', 'character', 'effect', 'prop', 'draw_template'] };

  // ── 1) 서비스 워커 등록 ──
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(e => console.warn('sw register:', e));
    });
  }

  // ── 2) 끊김/연결 띠 ──
  const css = document.createElement('style');
  css.textContent =
    '#boldNetBar{position:fixed;left:0;right:0;bottom:0;z-index:2147482000;padding:10px 14px;text-align:center;' +
    'font:700 14px/1.45 system-ui,sans-serif;color:#000;background:#fbea1a;box-shadow:0 -3px 12px rgba(0,0,0,.25);' +
    'transform:translateY(110%);transition:transform .25s}#boldNetBar.show{transform:none}#boldNetBar.on{background:#2ecc71;color:#fff}' +
    '#boldNetBar button{margin-left:8px;border:0;background:rgba(0,0,0,.12);border-radius:8px;padding:2px 8px;font:inherit;cursor:pointer}' +
    '#boldToast{position:fixed;left:50%;top:18px;transform:translateX(-50%);z-index:2147482001;background:#222;color:#fff;' +
    'padding:12px 18px;border-radius:12px;font:600 15px/1.4 system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.3);' +
    'max-width:calc(100% - 32px);text-align:center}' +
    '#boldPrep{position:fixed;inset:0;z-index:2147482002;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px}' +
    '#boldPrep .bx{background:#fff;color:#222;border-radius:18px;padding:22px 20px;width:100%;max-width:380px;box-sizing:border-box;font:15px/1.5 system-ui,sans-serif}' +
    '#boldPrep h3{margin:0 0 6px;font-size:19px}#boldPrep p{margin:0 0 12px;color:#555;font-size:14px}' +
    '#boldPrep .opt{display:block;width:100%;text-align:left;margin:0 0 8px;padding:12px 14px;border:2px solid #a11cee;border-radius:12px;' +
    'background:#fff;font:700 15px/1.4 system-ui,sans-serif;cursor:pointer;color:#222}#boldPrep .opt small{display:block;font-weight:400;color:#666}' +
    '#boldPrep .opt:disabled{opacity:.5;cursor:default}#boldPrep .bar{height:10px;background:#eee;border-radius:6px;overflow:hidden;margin:10px 0 6px}' +
    '#boldPrep .bar i{display:block;height:100%;width:0;background:#a11cee;transition:width .2s}' +
    '#boldPrep .close{margin-top:6px;width:100%;padding:10px;border:0;border-radius:10px;background:#eee;font:700 14px system-ui,sans-serif;cursor:pointer}';
  document.head.appendChild(css);

  let bar = null, hideT = 0;
  function showBar(online) {
    if (!document.body) return;
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'boldNetBar';
      bar.setAttribute('role', 'status');
      document.body.appendChild(bar);
    }
    clearTimeout(hideT);
    bar.textContent = '';
    if (online) {
      bar.className = 'on show';
      bar.textContent = '✅ 인터넷이 다시 연결됐어요!';
      hideT = setTimeout(() => { bar.className = 'on'; }, 3000);
    } else {
      bar.className = 'show';
      bar.appendChild(document.createTextNode('📴 인터넷이 끊겼어요. 그리기·꾸미기는 계속할 수 있어요. 그림은 이 기기에 저장돼요.'));
      const x = document.createElement('button');
      x.textContent = '닫기';
      x.onclick = () => { bar.className = ''; };
      bar.appendChild(x);
    }
  }
  window.addEventListener('offline', () => showBar(false));
  window.addEventListener('online', () => showBar(true));
  function boot() { if (navigator.onLine === false) showBar(false); addPrepButton(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  // ── 3) 오프라인에서 인터넷이 필요한 요청이 실패하면 안내 ──
  // 화면이 스스로 보내는 요청(알림 확인 등)이 실패할 때는 띄우지 않고, 아이가 방금 누른 뒤에만 안내한다.
  let lastToast = 0, lastTouch = 0;
  ['pointerdown', 'keydown'].forEach(t => window.addEventListener(t, () => { lastTouch = Date.now(); }, true));
  function toast(msg) {
    const now = Date.now();
    if (now - lastToast < 2500) return;
    lastToast = now;
    const old = document.getElementById('boldToast');
    if (old) old.remove();
    const t = document.createElement('div');
    t.id = 'boldToast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 4000);
  }
  window.BoldOffline = { toast };
  const prevFetch = window.fetch;
  window.fetch = function (input, init) {
    let path = '';
    try { path = new URL(typeof input === 'string' ? input : (input && input.url) || '', location.href); path = path.origin === location.origin ? path.pathname : ''; } catch (e) { path = ''; }
    const p = prevFetch.apply(this, arguments);
    if (!path.startsWith('/api/') || OK_OFFLINE.test(path)) return p;
    return p.catch(err => {
      const byUser = Date.now() - lastTouch < 5000;
      if (byUser && (navigator.onLine === false || (err && err.name === 'TypeError'))) toast('🌐 이 기능은 인터넷이 연결되면 쓸 수 있어요');
      throw err;
    });
  };

  // ── 4) 오프라인 준비(그림 미리 받기) ──
  function addPrepButton() {
    if (!('serviceWorker' in navigator) || !('caches' in window)) return;
    const login = document.getElementById('loginLink');
    if (!login || document.getElementById('offlinePrepBtn')) return;
    const b = document.createElement('button');
    b.id = 'offlinePrepBtn';
    b.className = 'admin-btn';
    b.type = 'button';
    b.title = '오프라인 준비 (인터넷 없이 쓰기)';
    b.setAttribute('aria-label', '오프라인 준비');
    b.textContent = '📥';
    b.onclick = openPrep;
    login.parentNode.insertBefore(b, login);
  }

  function mb(n) { return (n / 1048576).toFixed(0) + 'MB'; }

  async function openPrep() {
    if (document.getElementById('boldPrep')) return;
    const ov = document.createElement('div');
    ov.id = 'boldPrep';
    const bx = document.createElement('div');
    bx.className = 'bx';
    bx.setAttribute('role', 'dialog');
    bx.setAttribute('aria-modal', 'true');
    const h = document.createElement('h3'); h.textContent = '📥 오프라인 준비';
    const p = document.createElement('p');
    p.textContent = '인터넷이 끊겨도 꾸미기·템플릿을 쓸 수 있게 그림을 이 기기에 미리 받아 둬요. 와이파이에서 해 주세요. 한 번 본 그림은 자동으로 담겨요.';
    const o1 = document.createElement('button'); o1.className = 'opt';
    o1.innerHTML = '🧍 꾸미기 요소만<small>배경·캐릭터·효과·소품 (약 64MB)</small>';
    const o2 = document.createElement('button'); o2.className = 'opt';
    o2.innerHTML = '🖼 템플릿까지 모두<small>꾸미기 요소 + 그리기 템플릿 (약 152MB)</small>';
    const pr = document.createElement('div'); pr.className = 'bar'; pr.style.display = 'none';
    const fill = document.createElement('i'); pr.appendChild(fill);
    const st = document.createElement('div'); st.style.cssText = 'font-size:14px;color:#333;min-height:20px';
    const cl = document.createElement('button'); cl.className = 'close'; cl.textContent = '닫기';
    cl.onclick = () => { ov.remove(); navigator.serviceWorker.removeEventListener('message', onMsg); };
    bx.append(h, p, o1, o2, pr, st, cl);
    ov.appendChild(bx);
    ov.addEventListener('click', e => { if (e.target === ov) cl.onclick(); });
    document.body.appendChild(ov);

    function onMsg(e) {
      const d = e.data || {};
      if (d.type !== 'bold-precache-progress') return;
      pr.style.display = 'block';
      fill.style.width = Math.round(d.done / Math.max(1, d.total) * 100) + '%';
      if (d.done >= d.total) {
        st.textContent = d.fail
          ? '⚠ ' + (d.total - d.fail) + '장 받았어요. ' + d.fail + '장은 못 받았어요. 다시 눌러 주세요.'
          : '✅ 다 받았어요! (' + d.total + '장) 이제 인터넷이 끊겨도 쓸 수 있어요.';
        o1.disabled = o2.disabled = false;
      } else {
        st.textContent = '받는 중… ' + d.done + ' / ' + d.total + '장';
      }
    }
    navigator.serviceWorker.addEventListener('message', onMsg);

    async function start(kind) {
      if (navigator.onLine === false) { st.textContent = '📴 지금은 인터넷이 끊겨 있어요. 연결된 뒤 눌러 주세요.'; return; }
      o1.disabled = o2.disabled = true;
      st.textContent = '그림 목록을 받는 중…';
      try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {} // 기기가 저장본을 함부로 지우지 않게 요청
      try {
        const reg = await navigator.serviceWorker.ready;
        const sw = navigator.serviceWorker.controller || reg.active;
        if (!sw) throw new Error('no_sw');
        const rows = await (await fetch('/api/items')).json();
        if (!Array.isArray(rows)) throw new Error('bad_items');
        const cats = OFFLINE_CATS[kind];
        const urls = [...new Set(rows.filter(r => r && cats.includes(r.category) && r.src).map(r => r.src))];
        if (!urls.length) { st.textContent = '받을 그림이 없어요.'; o1.disabled = o2.disabled = false; return; }
        st.textContent = '받는 중… 0 / ' + urls.length + '장';
        sw.postMessage({ type: 'bold-precache-images', urls });
      } catch (e) {
        st.textContent = '⚠ 준비하지 못했어요. 페이지를 새로고침한 뒤 다시 눌러 주세요.';
        o1.disabled = o2.disabled = false;
      }
    }
    o1.onclick = () => start('deco');
    o2.onclick = () => start('all');

    try {
      if (navigator.storage && navigator.storage.estimate) {
        const est = await navigator.storage.estimate();
        if (est && est.usage != null) p.textContent += ' (지금 이 기기에 담긴 양: ' + mb(est.usage) + ')';
      }
    } catch (e) {}
  }
})();
