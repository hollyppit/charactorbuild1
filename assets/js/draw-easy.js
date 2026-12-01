// 직접 그리기 — 초등학생도 쉽게 (assets/css/draw-easy.css 와 함께)
// index.html 의 전역 함수(setDrawTool, setPenBrush, setBrushSize, undoDraw, redoDraw, clearDraw,
// initDrawCanvas, openDrawTemplatePicker, triggerDrawLayerUpload 등)를 그대로 부른다. 그리는 방식·저장 형식은 바꾸지 않는다.
//  - 쉬운 모드(기본): 꼭 필요한 도구만, 레이어 판 숨김, 굵기 점 4개, 휴대폰은 그림판이 먼저
//  - 「🎨 더 많은 도구」: 지금까지의 모든 도구 (기기별로 기억)
//  - 두 모드 공통: 그림판 옆 큰 ↩ 되돌리기 · ↪ 다시 하기 · 🧽 새 종이, 저장 단추 정리, 쉬운 말
(function () {
  'use strict';
  const MODE_KEY = 'drawEasyMode';      // '0' = 더 많은 도구, 그 밖 = 쉬운 모드
  const INTRO_KEY = 'drawEasyIntroV1';  // 처음 한 번 안내를 봤는지
  const EASY_PENS = ['round', 'pencil', 'crayon', 'marker', 'rainbow'];
  const HARD_TOOLS = ['airbrush', 'blur', 'liquify', 'select', 'eyedropper'];
  const SIZES = [{ v: 3, d: 6, t: '작게' }, { v: 8, d: 11, t: '보통' }, { v: 16, d: 17, t: '크게' }, { v: 32, d: 25, t: '아주 크게' }];

  const $ = (id) => document.getElementById(id);
  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (_) {} },
  };
  const isEasy = () => ls.get(MODE_KEY) !== '0';
  let panel, modeBtn, sizesBox;

  function el(tag, attrs, html) {
    const e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(k => {
      if (k === 'onclick') e.addEventListener('click', attrs[k]);
      else e.setAttribute(k, attrs[k]);
    });
    if (html != null) e.innerHTML = html;
    return e;
  }
  function byOnclick(root, re) {
    return Array.from(root.querySelectorAll('[onclick]')).filter(b => re.test(b.getAttribute('onclick') || ''));
  }

  let toastTimer = null;
  function toast(msg) {
    let t = document.querySelector('.de-toast');
    if (!t) { t = el('div', { class: 'de-toast', role: 'status', 'aria-live': 'polite' }); document.body.appendChild(t); }
    t.textContent = msg; t.style.display = '';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.style.display = 'none'; }, 2200);
  }

  /* ── 쉬운 말·아이콘 ── */
  function setLabel(btn, text, title) {
    if (!btn) return;
    btn.textContent = text;
    if (title) btn.title = title;
  }
  function renameThings() {
    setLabel($('tool-pen'), '🖊️ 펜', '펜으로 그리기 [P]');
    setLabel($('tool-eraser'), '🧹 지우개', '문질러서 지우기 [E]');
    setLabel($('tool-fill'), '🪣 채우기', '닫힌 곳을 눌러 한 번에 칠하기');
    setLabel($('tool-bubble'), '💬 말풍선', '그림판을 눌러 말풍선 글쓰기 (끌면 꼬리 방향)');
    setLabel($('tool-eyedropper'), '🎯 색 따오기', '그림에서 누른 곳의 색을 가져와요');
    setLabel($('tool-liquify'), '👐 주무르기', '그림을 밀고 부풀리고 비틀어요');
    setLabel($('tool-blur'), '☁️ 흐리게', '문지른 곳을 부드럽게 흐리게');
    byOnclick(panel, /openBlurAreaModal/).forEach(b => setLabel(b, '☁️ 전체 흐리게', '지금 층 전체를 흐리게'));
    const press = $('pressToggleLabel'); const ps = press && press.querySelector('span');
    if (ps) ps.textContent = '🖊️ 필압(누르는 힘)';
    const title = panel.querySelector('.dl-title'); if (title) title.textContent = '🧱 층(레이어)';
    byOnclick(panel, /addBlankDrawLayer/).forEach(b => setLabel(b, '➕ 빈 층'));
    const hint = $('gestureHint'); if (hint) hint.textContent = '💡 두 손가락으로 벌리면 크게 · 두 손가락으로 콕 = 되돌리기';
  }

  /* ── 그림판 옆 빠른 줄 ── */
  function buildQuickBar(toolbox) {
    const bar = el('div', { class: 'de-quick', id: 'deQuick' });
    bar.appendChild(el('button', { type: 'button', class: 'de-btn', title: '방금 그린 것 되돌리기 (Ctrl+Z)', onclick: () => window.undoDraw && window.undoDraw() }, '↩ 되돌리기'));
    bar.appendChild(el('button', { type: 'button', class: 'de-btn de-soft', title: '되돌린 것 다시 하기 (Ctrl+Shift+Z)', onclick: () => window.redoDraw && window.redoDraw() }, '↪ 다시 하기'));
    bar.appendChild(el('button', { type: 'button', class: 'de-btn de-soft', title: '모두 지우고 새 종이로', onclick: () => window.clearDraw && window.clearDraw() }, '🧽 새 종이'));
    modeBtn = el('button', { type: 'button', class: 'de-btn de-mode', onclick: () => setMode(!isEasy(), true) });
    bar.appendChild(modeBtn);
    toolbox.insertBefore(bar, toolbox.firstChild);
  }

  /* ── 굵기 점 4개 ── */
  function syncSizes() {
    if (!sizesBox) return;
    const cur = typeof brushSize === 'number' ? brushSize : 8;
    let best = SIZES[0];
    SIZES.forEach(s => { if (Math.abs(s.v - cur) < Math.abs(best.v - cur)) best = s; });
    sizesBox.querySelectorAll('.de-size').forEach(b => b.classList.toggle('active', Number(b.dataset.v) === best.v));
  }
  function buildSizes(toolbar) {
    sizesBox = el('div', { class: 'de-sizes', id: 'deSizes' });
    sizesBox.appendChild(el('span', { class: 'de-size-label' }, '굵기'));
    SIZES.forEach(s => {
      const b = el('button', { type: 'button', class: 'de-size', 'data-v': String(s.v), title: s.t, 'aria-label': '굵기 ' + s.t,
        onclick: () => { if (window.setBrushSize) window.setBrushSize(s.v); syncSizes(); } });
      b.appendChild(el('i', { style: 'width:' + s.d + 'px;height:' + s.d + 'px' }));
      sizesBox.appendChild(b);
    });
    toolbar.appendChild(sizesBox);
    // 슬라이더·단축키로 굵기를 바꿔도 점 표시가 따라가게
    if (typeof window.setBrushSize === 'function') {
      const orig = window.setBrushSize;
      window.setBrushSize = function (s) { const r = orig.apply(this, arguments); syncSizes(); return r; };
    }
    syncSizes();
  }

  /* ── 도안·사진 넣기 (쉬운 모드에서 레이어 판 대신) ── */
  function buildExtra(toolbox) {
    const box = el('div', { class: 'de-extra', id: 'deExtra' });
    box.appendChild(el('button', { type: 'button', class: 'tool-btn', title: '색칠할 그림 고르기', onclick: () => window.openDrawTemplatePicker && window.openDrawTemplatePicker() }, '🖼️ 색칠 도안'));
    box.appendChild(el('button', { type: 'button', class: 'tool-btn', title: '사진을 넣고 그 위에 그리기', onclick: () => window.triggerDrawLayerUpload && window.triggerDrawLayerUpload() }, '📷 사진 넣기'));
    const pal = toolbox.querySelector('.palette');
    if (pal && pal.nextSibling) toolbox.insertBefore(box, pal.nextSibling); else toolbox.appendChild(box);
  }

  /* ── 저장 줄 정리 ── */
  function tidySaveRow() {
    const row = panel.querySelector('.btn-row');
    if (!row) return;
    byOnclick(row, /^clearDraw/).forEach(b => { b.style.display = 'none'; });        // 「🧽 새 종이」로 합침
    byOnclick(row, /^saveDrawing/).forEach(b => setLabel(b, '📥 사진으로 내려받기', '그림을 이 기기에 사진(PNG)으로 내려받아요'));
    setLabel($('btnCloudOpen'), '📂 내 그림 열기', '내 계정에 저장한 그림 열기');

    // 이름+비밀번호 저장: 로그인 없이도 쓸 수 있어 기본으로 펼쳐 둔다
    const old = el('details', { class: 'de-old', open: '' });
    old.appendChild(el('summary', null, '🔐 이름+비밀번호로 저장 (로그인 없이) ▾'));
    const oldRow = el('div', { class: 'de-old-row' });
    [$('btnDrawNewSave'), $('btnDrawQuickSave')].concat(byOnclick(row, /^openDrawSavesList/)).forEach(b => { if (b) oldRow.appendChild(b); });
    old.appendChild(oldRow);

    // 순서: 계정 저장 · 내 그림 열기 · 내려받기 · 게시 · 상태 · (로그인 안내) · 예전 저장
    const login = el('a', { class: 'de-login', href: '/account.html?next=' + encodeURIComponent('/#draw') }, '🔑 로그인하면 내 계정에도 저장할 수 있어요');
    ['btnCloudSave', 'btnCloudOpen'].forEach(id => { const b = $(id); if (b) row.appendChild(b); });
    byOnclick(row, /^saveDrawing/).forEach(b => row.appendChild(b));
    ['btnDrawPublish', 'cloudStatus'].forEach(id => { const b = $(id); if (b) row.appendChild(b); });
    row.appendChild(login);
    row.appendChild(old);

    // 로그인하면(draw-cloud.js 가 계정 저장 단추를 보이면) 로그인 안내는 숨김
    const cs = $('btnCloudSave');
    const syncLogin = () => { login.style.display = cs && cs.style.display !== 'none' ? 'none' : ''; };
    syncLogin();
    if (cs && window.MutationObserver) new MutationObserver(syncLogin).observe(cs, { attributes: true, attributeFilter: ['style'] });
  }

  /* ── 모드 바꾸기 ── */
  function leaveHardTools() {
    if (typeof drawTool !== 'undefined' && HARD_TOOLS.includes(drawTool) && window.setDrawTool) window.setDrawTool('pen', $('tool-pen'));
    if (typeof penBrush !== 'undefined' && !EASY_PENS.includes(penBrush) && window.setPenBrush) {
      const b = document.querySelector('#penBrushGroup [data-brush=round]');
      if (b) window.setPenBrush('round', b);
    }
    if (typeof symH !== 'undefined' && symH && window.toggleSym) window.toggleSym('h', $('btnSymH'));
    if (typeof symV !== 'undefined' && symV && window.toggleSym) window.toggleSym('v', $('btnSymV'));
  }
  function setMode(easy, byUser) {
    panel.classList.toggle('de-easy', easy);
    if (modeBtn) modeBtn.innerHTML = easy ? '🎨 더 많은 도구' : '🧒 쉬운 모드';
    if (modeBtn) modeBtn.title = easy ? '어려운 도구와 층(레이어)까지 모두 보기' : '꼭 필요한 도구만 크게 보기';
    if (easy) leaveHardTools();
    if (byUser) {
      ls.set(MODE_KEY, easy ? '1' : '0');
      toast(easy ? '🧒 쉬운 모드: 꼭 필요한 도구만 보여요' : '🎨 모든 도구가 보여요 (층·흐리게·선택 등)');
      // 도구상자 크기가 바뀌므로 그림판 크기 다시 맞추기 (그림은 그대로)
      requestAnimationFrame(() => { if (typeof currentMode !== 'undefined' && currentMode === 'draw' && window.initDrawCanvas) window.initDrawCanvas(); });
    }
  }

  /* ── 처음 한 번 안내 ── */
  function showIntro() {
    if (ls.get(INTRO_KEY) || !isEasy() || document.querySelector('.de-intro')) return;
    const wrap = el('div', { class: 'de-intro', role: 'dialog', 'aria-modal': 'true', 'aria-label': '직접 그리기 사용법' });
    wrap.innerHTML =
      '<div class="de-intro-card"><h3>🎨 이렇게 그려요!</h3><ol>' +
      '<li><b>1</b><span>🎨 색 칸에서 마음에 드는 색을 골라요</span></li>' +
      '<li><b>2</b><span>✏️ 손가락이나 마우스로 그림판에 그려요</span></li>' +
      '<li><b>3</b><span>↩ 틀리면 <u>되돌리기</u>를 눌러요</span></li>' +
      '</ol><p>더 많은 도구는 「🎨 더 많은 도구」 단추에 있어요.</p>' +
      '<button type="button">알겠어요! 그리러 가기</button></div>';
    const close = () => { ls.set(INTRO_KEY, '1'); wrap.remove(); };
    wrap.querySelector('button').addEventListener('click', close);
    wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
    document.body.appendChild(wrap);
    setTimeout(() => { try { wrap.querySelector('button').focus(); } catch (_) {} }, 50);
  }
  function watchPanel() {
    const check = () => { if (panel.classList.contains('active')) showIntro(); };
    check();
    if (window.MutationObserver) new MutationObserver(check).observe(panel, { attributes: true, attributeFilter: ['class'] });
  }

  // 주소가 /#draw 이면 직접 그리기 탭을 바로 연다 (로그인 뒤 돌아올 때)
  function openFromHash() {
    if (location.hash !== '#draw' || panel.classList.contains('active')) return;
    const tab = Array.from(document.querySelectorAll('[onclick]')).find(b => /switchMode\(\s*'draw'/.test(b.getAttribute('onclick') || ''));
    if (tab) tab.click();
  }

  function init() {
    panel = $('panel-draw');
    const toolbox = $('drawToolbox');
    const toolbar = panel && panel.querySelector('.draw-toolbar');
    if (!panel || !toolbox || !toolbar || panel.dataset.deReady) return;
    panel.dataset.deReady = '1';

    // 쉬운 모드에서 숨길 도구 표시, 빠른 줄과 겹치는 단추는 숨김
    byOnclick(toolbar, /openBlurAreaModal|openPressureSettings|openCanvasSizeModal|flipDrawCanvasH/).forEach(b => b.classList.add('de-hard'));
    const vf = $('btnViewFlip'); if (vf) vf.classList.add('de-hard');
    byOnclick(toolbar, /^undoDraw|^clearDraw/).forEach(b => { b.style.display = 'none'; });

    renameThings();
    buildQuickBar(toolbox);
    buildSizes(toolbar);
    buildExtra(toolbox);
    tidySaveRow();
    setMode(isEasy(), false);
    watchPanel();
    if (document.readyState === 'complete') setTimeout(openFromHash, 0); else window.addEventListener('load', openFromHash);
    window.addEventListener('hashchange', openFromHash);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.DrawEasy = { setMode: (easy) => setMode(!!easy, true), showIntro: () => { ls.set(INTRO_KEY, ''); showIntro(); } };
})();
