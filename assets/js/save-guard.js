// 회원 로그인 토큰 첨부(저장·AI). auth-client.js 다음에 불러온다.
// 직접 그리기의 "☁️ 새 저장 / 🔄 중간 저장"(이름+비밀번호 서버 저장)은 GUEST_SAVE_FROM(12/1)부터 다시 비회원도 쓸 수 있다.
// 그 전에는 비회원에게 여는 날 안내만 보여 준다. 로그인한 사용자의 요청에는 토큰을 그대로 붙인다.
(function () {
  if (!window.BoldAuth) return;

  function hasSessionHint() {
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && /^sb-.+-auth-token$/.test(k)) return true; } } catch (e) {}
    return false;
  }
  // 로그인 흔적이 없으면 서버·라이브러리를 부르지 않고 바로 "비회원"으로 판단
  async function currentSession() {
    if (!hasSessionHint()) return null;
    try { return await BoldAuth.session(); } catch (e) { return null; }
  }
  const isAdminNow = () => !!window._adminHash;

  // 여는 날 전에는 비회원에게 안내만 (functions/api/saves.js 의 GUEST_SAVE_FROM 과 같은 값)
  const GUEST_SAVE_FROM = '2026-12-01';
  const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  function guard(name) {
    const orig = window[name];
    if (typeof orig !== 'function') return;
    window[name] = async function () {
      if (kstToday() < GUEST_SAVE_FROM && !isAdminNow() && !(await currentSession())) {
        const [, m, d] = GUEST_SAVE_FROM.split('-').map(Number);
        if (confirm('로그인하지 않고 저장하기는 ' + m + '월 ' + d + '일부터 다시 열려요.\n지금은 로그인하거나 "📥 사진으로 내려받기"를 써 주세요.\n(지금 그림은 이 기기에 자동 저장돼 있어요)\n\n[확인] 로그인하러 가기')) {
          location.href = '/account.html?next=' + encodeURIComponent('/#draw');
        }
        return;
      }
      return orig.apply(this, arguments);
    };
  }
  ['openNewDrawSave', 'openQuickSave', 'doDrawSave'].forEach(guard);

  // 회원이면 AI 비밀번호 창을 건너뛴다 (서버가 로그인 토큰으로 확인하고 회원별 하루 한도를 적용)
  window._boldMember = false;
  currentSession().then(s => { window._boldMember = !!(s && s.access_token); });

  // 로그인한 사용자의 /api/saves 저장 요청과 AI 요청에 로그인 토큰 첨부
  const AI_PATH = /^\/api\/(?:imagine|storyboard|story-text|story-scene|story-direct|story-tts)(?:[?#]|$)/;
  const prevFetch = window.fetch;
  window.fetch = async function (input, init) {
    try {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      const method = String((init && init.method) || 'GET').toUpperCase();
      if ((/^\/api\/saves(?:[?#]|$)/.test(url) && (method === 'POST' || method === 'PUT')) || (AI_PATH.test(url) && method === 'POST')) {
        const s = await currentSession();
        if (s && s.access_token) {
          init = Object.assign({}, init);
          const h = new Headers(init.headers || {});
          if (!h.has('Authorization')) h.set('Authorization', 'Bearer ' + s.access_token);
          init.headers = h;
        }
      }
    } catch (e) {}
    return prevFetch.call(this, input, init);
  };
})();
