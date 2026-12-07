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
    let wasActive = false;
    const check = () => {
      const on = panel.classList.contains('active');
      if (on) showIntro();
      if (on && !wasActive) scrollCanvasIntoView();   // 탭을 새로 열 때만
      if (!on) { hideUndoBar(); deselect(); }
      wasActive = on;
    };
    check();
    if (window.MutationObserver) new MutationObserver(check).observe(panel, { attributes: true, attributeFilter: ['class'] });
  }

  // 주소가 /#draw 이면 직접 그리기 탭을 바로 연다 (로그인 뒤 돌아올 때)
  function openFromHash() {
    if (location.hash !== '#draw' || panel.classList.contains('active')) return;
    const tab = Array.from(document.querySelectorAll('[onclick]')).find(b => /switchMode\(\s*'draw'/.test(b.getAttribute('onclick') || ''));
    if (tab) tab.click();
  }

  /* ── 2차 다듬기 (2026-12-01) ── */

  // 전역 함수 감싸기 (index.html 안에서 부르는 것도 같은 전역 이름을 거치므로 함께 바뀜)
  function wrapGlobal(name, after) {
    const orig = window[name];
    if (typeof orig !== 'function' || orig.__de) return;
    const w = function () { const r = orig.apply(this, arguments); try { after.apply(this, arguments); } catch (_) {} return r; };
    w.__de = true;
    window[name] = w;
  }

  // F. 지금 무엇으로 그리는지: "지금: 🖍️ 크레용 · ● · 보통"
  let nowBox;
  const TOOL_NAMES = { eraser: '🧹 지우개', fill: '🪣 채우기', bubble: '💬 말풍선', shape: '🔷 도형', airbrush: '💨 에어브러쉬',
    blur: '☁️ 흐리게', liquify: '👐 주무르기', select: '🔲 선택', eyedropper: '🎯 색 따오기' };
  const SHAPE_NAMES = { line: '직선', arrow: '화살표', rect: '사각형', ellipse: '원', triangle: '삼각형' };
  function syncNow() {
    if (!nowBox) return;
    const t = typeof drawTool !== 'undefined' ? drawTool : 'pen';
    let tool = TOOL_NAMES[t] || '🖊️ 펜';
    if (t === 'pen') {
      const b = document.querySelector('#penBrushGroup [data-brush="' + (typeof penBrush !== 'undefined' ? penBrush : 'round') + '"]');
      tool = b ? b.textContent.trim() : '🖊️ 펜';
      if (tool.indexOf('기본') >= 0) tool = '🖊️ 펜';
    }
    if (t === 'shape' && typeof shapeKind !== 'undefined') tool += '(' + (SHAPE_NAMES[shapeKind] || '') + ')';
    const usesColor = !['eraser', 'blur', 'liquify', 'select', 'eyedropper'].includes(t);
    const color = ($('colorPicker') || {}).value || '#000000';
    const cur = typeof brushSize === 'number' ? brushSize : 8;
    const sz = SIZES.find(s => s.v === cur);
    const usesSize = !['fill', 'bubble', 'select', 'eyedropper'].includes(t);
    nowBox.innerHTML = '';
    nowBox.appendChild(el('span', { class: 'de-now-label' }, '지금'));
    nowBox.appendChild(el('b', null, '')).textContent = tool;
    if (usesColor) { const sw = el('i', { class: 'de-now-color', title: '지금 색' }); sw.style.background = color; nowBox.appendChild(sw); }
    if (usesSize) nowBox.appendChild(el('span', { class: 'de-now-size' }, '')).textContent = '굵기 ' + (sz ? sz.t : cur + 'px');
  }
  function buildNow() {
    const bar = $('deQuick');
    if (!bar) return;
    nowBox = el('div', { class: 'de-now', id: 'deNow', role: 'status', 'aria-live': 'polite' });
    bar.appendChild(nowBox);
    syncNow();
  }

  // C. 지우개처럼 색을 안 쓰는 도구에서 색을 고르면 펜으로 돌아오기
  const NO_COLOR_TOOLS = ['eraser', 'blur', 'liquify', 'select'];
  function backToPenForColor() {
    if (typeof drawTool !== 'undefined' && NO_COLOR_TOOLS.includes(drawTool) && window.setDrawTool) {
      if (drawTool === 'select' && typeof selection !== 'undefined' && selection) return; // 선택 작업 중이면 그대로
      window.setDrawTool('pen', $('tool-pen'));
      toast('🖊️ 펜으로 바꿨어요');
    }
  }

  function watchTools() {
    wrapGlobal('setDrawTool', (t) => { panel.dataset.deTool = t; syncNow(); });
    wrapGlobal('setPenBrush', () => {
      // D. 쉬운 모드에서는 펜 종류를 누르면 바로 그 펜으로
      if (isEasy() && typeof drawTool !== 'undefined' && drawTool !== 'pen' && window.setDrawTool) window.setDrawTool('pen', $('tool-pen'));
      syncNow();
    });
    wrapGlobal('setPalColor', () => { backToPenForColor(); syncNow(); });
    wrapGlobal('setShapeKind', syncNow);
    wrapGlobal('setBrushSize', syncNow);
    const cp = $('colorPicker');
    if (cp) { cp.addEventListener('input', () => { backToPenForColor(); syncNow(); }); cp.addEventListener('change', syncNow); }
    panel.dataset.deTool = typeof drawTool !== 'undefined' ? drawTool : 'pen';
  }

  // B. 불러오기 목록에서 내 별명으로 찾기
  function buildSaveSearch() {
    const list = $('dsSavesList');
    if (!list || $('deSaveSearch')) return;
    const box = el('div', { class: 'de-search' });
    const input = el('input', { type: 'search', id: 'deSaveSearch', class: 'ds-input', placeholder: '🔍 내 별명으로 찾기', autocomplete: 'off', 'aria-label': '내 별명으로 찾기' });
    const count = el('div', { class: 'de-search-count', role: 'status', 'aria-live': 'polite' });
    box.appendChild(input); box.appendChild(count);
    list.parentNode.insertBefore(box, list);
    const nameOf = (card) => { const b = card.querySelector('[data-name]'); return b ? b.dataset.name : ''; };
    const norm = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();
    function apply() {
      const q = norm(input.value);
      const cards = list.querySelectorAll('.ds-card');
      let shown = 0;
      cards.forEach(c => { const ok = !q || norm(nameOf(c)).indexOf(q) >= 0; c.style.display = ok ? '' : 'none'; if (ok) shown++; });
      let empty = list.querySelector('.de-search-empty');
      if (q && cards.length && !shown) {
        if (!empty) { empty = el('div', { class: 'ds-empty de-search-empty' }); list.appendChild(empty); }
        empty.textContent = '"' + input.value.trim() + '" 별명으로 저장한 그림이 없어요.';
      } else if (empty) empty.remove();
      count.textContent = cards.length ? (q ? shown + '개 찾음 (전체 ' + cards.length + '개)' : '전체 ' + cards.length + '개 · 별명을 넣으면 내 그림만 보여요') : '';
    }
    input.addEventListener('input', apply);
    // 목록을 새로 그리면 찾기를 다시 적용
    if (window.MutationObserver) new MutationObserver((muts) => {
      if (muts.some(m => Array.from(m.addedNodes).some(n => n.classList && n.classList.contains('ds-card')))) apply();
    }).observe(list, { childList: true });
    const orig = window.openDrawSavesList;
    if (typeof orig === 'function') {
      window.openDrawSavesList = function () { input.value = ''; count.textContent = ''; const r = orig.apply(this, arguments); setTimeout(() => { try { input.focus(); } catch (_) {} }, 120); return r; };
    }
  }

  // E. 저장 단추 이름: 새로 저장 / 이어서 저장
  function tidySaveLabels() {
    setLabel($('btnDrawNewSave'), '💾 새로 저장', '새 그림으로 하나 더 저장해요');
    const q = $('btnDrawQuickSave');
    if (!q) return;
    q.title = '아까 저장한(또는 불러온) 그림에 덮어써요';
    const fix = () => {
      const t = q.textContent;
      if (t === '🔄 중간 저장') q.textContent = '🔄 이어서 저장';
      else if (/^🔄 /.test(t) && !/^🔄 이어서 저장/.test(t)) q.textContent = '🔄 이어서 저장: ' + t.slice(2).trim();
    };
    fix();
    if (window.MutationObserver) new MutationObserver(fix).observe(q, { childList: true, characterData: true, subtree: true });
    const row = q.parentNode;
    if (row && !row.parentNode.querySelector('.de-save-help')) {
      row.parentNode.insertBefore(el('div', { class: 'de-save-help' }, '💾 새로 저장 = 새 그림으로 하나 더 · 🔄 이어서 저장 = 아까 저장한 그림에 덮어쓰기 · 📂 불러오기 = 별명으로 찾아서 열기'), row.nextSibling);
    }
  }

  /* ── 3차 다듬기 (2026-12-01) ── */

  // A. 똑똑한 채우기: 작은 틈(약 6px까지)은 막힌 것으로 보고, 선 가장자리 밑까지 채워 흰 테두리를 없앤다.
  //    index.html 의 floodFill(ctx, x, y, hex) 와 같은 모양이라 그대로 바꿔 끼운다(되돌리기는 부르는 쪽이 이미 저장).
  const GAP = 3;        // 틈 막기 반경(px): 지름 약 6px 까지의 틈
  const TOL = 30;       // 기존 채우기와 같은 색 차이 허용치
  function dilate(mask, w, h, r) {
    // 정사각형 창 최대값: 가로 → 세로 두 번 (O(n))
    const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const row = y * w; let cnt = 0;
      for (let x = 0; x <= Math.min(r, w - 1); x++) cnt += mask[row + x];
      for (let x = 0; x < w; x++) {
        tmp[row + x] = cnt > 0 ? 1 : 0;
        const add = x + r + 1, rem = x - r;
        if (add < w) cnt += mask[row + add];
        if (rem >= 0) cnt -= mask[row + rem];
      }
    }
    for (let x = 0; x < w; x++) {
      let cnt = 0;
      for (let y = 0; y <= Math.min(r, h - 1); y++) cnt += tmp[y * w + x];
      for (let y = 0; y < h; y++) {
        out[y * w + x] = cnt > 0 ? 1 : 0;
        const add = y + r + 1, rem = y - r;
        if (add < h) cnt += tmp[add * w + x];
        if (rem >= 0) cnt -= tmp[rem * w + x];
      }
    }
    return out;
  }
  function floodMask(block, w, h, sx, sy) {
    const R = new Uint8Array(w * h), stack = new Int32Array(w * h);
    let sp = 0, n = 0;
    const s0 = sy * w + sx;
    if (block[s0]) return { R, n: 0 };
    stack[sp++] = s0; R[s0] = 1;
    while (sp) {
      const i = stack[--sp]; n++;
      const x = i % w;
      if (x > 0 && !R[i - 1] && !block[i - 1]) { R[i - 1] = 1; stack[sp++] = i - 1; }
      if (x < w - 1 && !R[i + 1] && !block[i + 1]) { R[i + 1] = 1; stack[sp++] = i + 1; }
      if (i >= w && !R[i - w] && !block[i - w]) { R[i - w] = 1; stack[sp++] = i - w; }
      if (i < w * (h - 1) && !R[i + w] && !block[i + w]) { R[i + w] = 1; stack[sp++] = i + w; }
    }
    return { R, n };
  }
  function hexRgb(hex) {
    const h = String(hex || '#000').replace('#', '');
    const f = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
    const v = parseInt(f, 16) || 0;
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  // 쉬운 모드에서는 눈에 보이는 그림 전체(모든 층을 합친 것)를 보고 칸을 찾는다.
  // 고른 층 위에 있는 층(예: 🖼️ 도안 선)이 덮는 점은 aboveA 로 알려 준다.
  function fillRefs(ctx, w, h) {
    if (!isEasy() || typeof drawLayers === 'undefined' || drawLayers.length < 2 || typeof flattenDrawCanvas !== 'function') return null;
    const idx = drawLayers.findIndex(l => l.canvas === ctx.canvas);
    if (idx < 0) return null;
    const flat = flattenDrawCanvas();
    if (flat.width !== w || flat.height !== h) return null;
    const ref = flat.getContext('2d').getImageData(0, 0, w, h).data;
    let aboveA = null;
    const above = drawLayers.slice(idx + 1).filter(l => l.visible && l.opacity > 0);
    if (above.length) {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const cx = c.getContext('2d');
      above.forEach(l => { cx.globalAlpha = l.opacity; cx.drawImage(l.canvas, 0, 0, w, h); });
      aboveA = cx.getImageData(0, 0, w, h).data;
    }
    return { ref, aboveA };
  }
  function smartFill(ctx, x, y, fillHex) {
    const canvas = ctx.canvas, w = canvas.width, h = canvas.height;
    x = Math.max(0, Math.min(w - 1, x | 0)); y = Math.max(0, Math.min(h - 1, y | 0));
    const img = ctx.getImageData(0, 0, w, h), d = img.data;
    const refs = fillRefs(ctx, w, h);
    const rd = refs ? refs.ref : d;            // 칸을 찾을 때 보는 그림
    const aboveA = refs ? refs.aboveA : null;  // 위 층이 덮는 정도
    const si = (y * w + x) * 4;
    const tR = rd[si], tG = rd[si + 1], tB = rd[si + 2], tA = rd[si + 3];
    const [fR, fG, fB] = hexRgb(fillHex);
    if (tR === fR && tG === fG && tB === fB && tA === 255 && (!refs || (d[si] === fR && d[si + 3] === 255))) return;
    // 선(경계) = 누른 곳 색과 많이 다른 점
    const B = new Uint8Array(w * h); let bCount = 0;
    for (let i = 0, p = 0; i < w * h; i++, p += 4) {
      if (Math.abs(rd[p] - tR) > TOL || Math.abs(rd[p + 1] - tG) > TOL || Math.abs(rd[p + 2] - tB) > TOL || Math.abs(rd[p + 3] - tA) > TOL) { B[i] = 1; bCount++; }
    }
    // 1) 선을 GAP 만큼 두껍게 한 뒤 칠할 곳 찾기 → 2) 칠할 곳을 GAP 만큼 넓히되 선 위는 제외
    let R;
    const Bd = bCount ? dilate(B, w, h, GAP) : B;
    let f = floodMask(Bd, w, h, x, y);
    if (f.n > 0 && bCount) {
      const grown = dilate(f.R, w, h, GAP + 1);
      R = new Uint8Array(w * h);
      for (let i = 0; i < w * h; i++) R[i] = grown[i] && !B[i] ? 1 : 0;
      // 넓힌 칠이 누른 곳과 이어진 부분만 (틈 건너편으로 새는 것 막기)
      R = floodMask(R.map(v => v ? 0 : 1), w, h, x, y).R;
    } else {
      // 누른 곳이 아주 좁은 틈 안이면 예전 방식 그대로
      R = floodMask(B, w, h, x, y).R;
    }
    // 칠하기 + 선 가장자리(반투명 점)는 선 밑에 색을 깔아 흰 테두리 없애기
    const edge = dilate(R, w, h, 3);
    // 색칠 도안처럼 불투명한 밝은 바탕을 칠할 때는 선 가장자리 회색 점에 색을 곱해(곱하기 섞기) 밝은 테두리를 없앤다
    // (고른 층 자체가 불투명한 밝은 바탕일 때만 — 다른 층을 보고 칠할 때는 해당 없음)
    const lightOpaque = !refs && tA === 255 && (tR + tG + tB) / 3 > 200;
    let filled = 0;
    for (let i = 0, p = 0; i < w * h; i++, p += 4) {
      if (R[i]) { d[p] = fR; d[p + 1] = fG; d[p + 2] = fB; d[p + 3] = 255; filled++; }
      else if (aboveA && edge[i] && B[i] && aboveA[p + 3] > 0 && d[p + 3] === 0) {
        // 선이 위 층(도안)에 있으면 선 밑까지 칠해도 선이 그대로 보인다 → 흰 테두리 없음
        d[p] = fR; d[p + 1] = fG; d[p + 2] = fB; d[p + 3] = 255;
      }
      else if (edge[i] && B[i] && d[p + 3] > 0 && d[p + 3] < 255) {
        const a = d[p + 3] / 255;
        d[p] = Math.round(d[p] * a + fR * (1 - a)); d[p + 1] = Math.round(d[p + 1] * a + fG * (1 - a));
        d[p + 2] = Math.round(d[p + 2] * a + fB * (1 - a)); d[p + 3] = 255;
      } else if (lightOpaque && edge[i] && B[i] && (d[p] + d[p + 1] + d[p + 2]) / 3 > 40) {
        d[p] = Math.round(d[p] * fR / Math.max(1, tR)); d[p + 1] = Math.round(d[p + 1] * fG / Math.max(1, tG));
        d[p + 2] = Math.round(d[p + 2] * fB / Math.max(1, tB));
      }
    }
    ctx.putImageData(img, 0, 0);
    if (bCount > 50 && filled > w * h * 0.85) toast('🪣 틈이 있어서 넓게 칠해졌어요. ↩ 되돌리기를 눌러요');
  }

  // B. 「새 종이」 뒤 4초 동안 ↩ 되살리기 (그 사이 다른 곳을 누르거나 그리기 시작하면 바로 닫힘)
  let undoBar = null, undoTimer = null;
  function onOutsideDown(e) { if (undoBar && !undoBar.contains(e.target)) hideUndoBar(); }
  function hideUndoBar() {
    clearTimeout(undoTimer);
    document.removeEventListener('pointerdown', onOutsideDown, true);
    if (undoBar) { undoBar.remove(); undoBar = null; }
  }
  function snapshotDraw() {
    if (typeof drawLayers === 'undefined' || !drawLayers.length) return null;
    const activeIdx = drawLayers.findIndex(l => l.id === activeDrawLayerId);
    return {
      first: drawLayers[0], activeIdx,
      layers: drawLayers.map(l => {
        const c = document.createElement('canvas'); c.width = l.canvas.width; c.height = l.canvas.height;
        c.getContext('2d').drawImage(l.canvas, 0, 0);
        return { name: l.name, kind: l.kind, opacity: l.opacity, visible: l.visible, locked: l.locked, src: l.src, canvas: c,
          bubbles: isBubbleLayer(l) ? JSON.parse(JSON.stringify(l.bubbles)) : null };
      }),
    };
  }
  function restoreDraw(snap) {
    hideUndoBar();
    if (!snap) return;
    drawLayers = []; drawLayerCounter = 0; activeDrawLayerId = '';
    const stack = $('drawCanvasStack'); if (stack) stack.innerHTML = '';
    const made = snap.layers.map(m => {
      const layer = _createDrawLayer({ kind: m.kind, name: m.name, opacity: m.opacity ?? 1, locked: !!m.locked, src: m.src || '' });
      layer.visible = m.visible ?? true;
      if (m.bubbles) layer.bubbles = m.bubbles;
      const ctx = layer.canvas.getContext('2d');
      ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
      ctx.drawImage(m.canvas, 0, 0, layer.canvas.width, layer.canvas.height);
      return layer;
    });
    const act = made[snap.activeIdx];
    if (act && !act.locked) activeDrawLayerId = act.id;
    _rebuildDrawLayerStackDOM();
    _renderDrawLayersList();
    if (typeof getActiveDrawCtx === 'function') drawCtx = getActiveDrawCtx();
    if (typeof _autosaveLoaded !== 'undefined' && _autosaveLoaded) _autosaveDirty = true;
    toast('↩ 그림을 되살렸어요');
  }
  function showUndoBar(snap) {
    hideUndoBar();
    undoBar = el('div', { class: 'de-undo-bar', role: 'status' });
    undoBar.appendChild(el('span', null, '🧽 새 종이로 바꿨어요'));
    undoBar.appendChild(el('button', { type: 'button', onclick: () => restoreDraw(snap) }, '↩ 되살리기'));
    document.body.appendChild(undoBar);
    undoTimer = setTimeout(hideUndoBar, 4000);
    // 「새 종이」를 누른 그 클릭이 바로 닫지 않도록 다음 순간부터 듣기
    setTimeout(() => { if (undoBar) document.addEventListener('pointerdown', onOutsideDown, true); }, 0);
  }
  function guardNewPaper() {
    const orig = window.clearDraw;
    if (typeof orig !== 'function' || orig.__deNew) return;
    const w = function () {
      const snap = snapshotDraw();
      const r = orig.apply(this, arguments);
      // 확인 창에서 「확인」을 눌러 실제로 지워졌을 때만
      if (snap && drawLayers[0] !== snap.first) showUndoBar(snap);
      return r;
    };
    w.__deNew = true;
    window.clearDraw = w;
  }

  /* ── 4차 다듬기 (2026-12-01): 색칠 도안 선은 늘 맨 위에 ── */
  // 도안 층은 이름 앞에 🖼️ 를 붙여 표시한다(저장·불러오기 뒤에도 남음).
  // 쉬운 모드에서는 도안 층이 "지금 층"이 되면 그 바로 밑의 그리기 층으로 바꿔, 칠한 것이 선 밑으로 가고 지우개가 선을 지우지 않게 한다.
  const TPL = '🖼️ ';
  const isTpl = (l) => !!(l && typeof l.name === 'string' && l.name.indexOf(TPL) === 0);
  // 고칠 수 있는 말풍선 층 (bubbles 배열을 가진 층) — 도안처럼 위에 두고, 쉬운 모드에서는 그 밑에 칠한다
  const isBubbleLayer = (l) => !!(l && Array.isArray(l.bubbles));
  const isOverlay = (l) => isTpl(l) || isBubbleLayer(l);
  let deBypass = false;   // 말풍선 도구가 직접 말풍선 층을 다룰 때 잠깐 켬
  function layerUnder(tpl) {
    const i = drawLayers.indexOf(tpl);
    for (let j = i - 1; j >= 0; j--) {
      const c = drawLayers[j];
      if (!c.locked && c.kind === 'draw' && !isOverlay(c)) return c;
    }
    return null;
  }
  function guardTemplates() {
    const origPick = window.pickDrawTemplate;
    if (typeof origPick === 'function' && !origPick.__de) {
      const w = function (t) {
        if (!t || !t.src) return origPick.apply(this, arguments);
        const label = String(t.label || '도안');
        return origPick.call(this, Object.assign({}, t, { label: isTpl({ name: label }) ? label : TPL + label }));
      };
      w.__de = true;
      window.pickDrawTemplate = w;
    }
    const origGet = window.getActiveDrawLayer;
    if (typeof origGet === 'function' && !origGet.__de) {
      const g = function () {
        const l = origGet.apply(this, arguments);
        if (deBypass || !isEasy() || !isOverlay(l)) return l;
        let under = layerUnder(l);
        if (!under && typeof _createDrawLayer === 'function') {
          // 밑에 그릴 층이 없으면 하나 만들어 도안 바로 밑에 둔다
          under = _createDrawLayer({ kind: 'draw', name: '색칠' });
          drawLayers.splice(drawLayers.indexOf(under), 1);
          drawLayers.splice(drawLayers.indexOf(l), 0, under);
          _rebuildDrawLayerStackDOM();
        }
        if (!under) return l;
        activeDrawLayerId = under.id;
        return under;
      };
      g.__de = true;
      window.getActiveDrawLayer = g;
    }
  }

  /* ── 5차 다듬기 (2026-12-01) ── */

  // A. 색 늘리기 + 최근에 직접 고른 색 4개 기억
  const MORE_COLORS = [['#000000', '검정'], ['#E53935', '진한 빨강'], ['#FB8C00', '주황'], ['#2E7D32', '진한 초록'],
    ['#4FC3F7', '하늘'], ['#1E40AF', '진한 파랑'], ['#6A1B9A', '진한 보라']];
  const RECENT_KEY = 'drawRecentColors';
  let recentBox = null;
  const paletteHexes = () => Array.from(document.querySelectorAll('#panel-draw .palette .pal-dot:not(.de-recent-dot)'))
    .map(d => (d.dataset.hex || rgbToHex(getComputedStyle(d).backgroundColor)).toLowerCase());
  function rgbToHex(rgb) {
    const m = String(rgb).match(/\d+/g); if (!m) return '';
    return '#' + m.slice(0, 3).map(n => Number(n).toString(16).padStart(2, '0')).join('');
  }
  function makeDot(hex, title, extraClass) {
    const dot = el('div', { class: 'pal-dot' + (extraClass ? ' ' + extraClass : ''), title, role: 'button', 'aria-label': title, 'data-hex': hex, tabindex: '0' });
    dot.style.background = hex;
    if (hex.toLowerCase() === '#ffffff') dot.style.border = '1px solid #ccc';
    const pick = () => { if (window.setPalColor) window.setPalColor(hex, dot); };
    dot.addEventListener('click', pick);
    dot.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
    return dot;
  }
  function renderRecent() {
    if (!recentBox) return;
    let list = [];
    try { list = JSON.parse(ls.get(RECENT_KEY) || '[]'); } catch (_) {}
    recentBox.innerHTML = '';
    if (!list.length) { recentBox.style.display = 'none'; return; }
    recentBox.style.display = '';
    recentBox.appendChild(el('span', { class: 'de-recent-label' }, '최근'));
    list.forEach(hex => recentBox.appendChild(makeDot(hex, '최근에 고른 색 ' + hex, 'de-recent-dot')));
  }
  function rememberColor(hex) {
    hex = String(hex || '').toLowerCase();
    if (!/^#[0-9a-f]{6}$/.test(hex) || paletteHexes().includes(hex)) return;
    let list = [];
    try { list = JSON.parse(ls.get(RECENT_KEY) || '[]'); } catch (_) {}
    list = [hex].concat(list.filter(h => h !== hex)).slice(0, 4);
    ls.set(RECENT_KEY, JSON.stringify(list));
    renderRecent();
  }
  function buildColors() {
    const pal = panel.querySelector('.palette');
    if (!pal || pal.querySelector('.de-more-dot')) return;
    const pickerWrap = pal.querySelector('.color-picker-wrap');
    MORE_COLORS.forEach(([hex, name]) => pal.insertBefore(makeDot(hex, name, 'de-more-dot'), pickerWrap));
    recentBox = el('div', { class: 'de-recent' });
    pal.appendChild(recentBox);
    renderRecent();
    const cp = $('colorPicker');
    if (cp) cp.addEventListener('change', () => rememberColor(cp.value));
  }

  // B. 고칠 수 있는 말풍선 (2026-12-01)
  //  - 만들기: 💬 도구로 빈 곳을 끌어 크기를 정함(원 선택처럼) → 글 쓰기 창 → 맨 위 「💬 말풍선」 층에 들어감
  //  - 고르기: 말풍선을 콕 → 점선 상자 + 노란 꼬리 점 + 크기 모서리. 몸통 끌기=옮기기, 노란 점=꼬리, 모서리=크기, 한 번 더 콕=글 고치기
  //  - 말풍선 정보(글·모양·자리·꼬리·색)는 층에 bubbles 로 남고, 저장할 때 함께 저장 → 다시 열어도 고칠 수 있음
  //  - 붓·지우개 등으로 이 층에 직접 손대면 그림으로 굳힘(되돌리기로 다시 고칠 수 있게 돌아옴)
  const BUBBLE_LAYER = '💬 말풍선';
  const B_STYLES = ['round', 'rect', 'cloud', 'shout'];
  const HEX6 = /^#[0-9a-fA-F]{6}$/;
  const byId = (id) => drawLayers.find(l => l.id === id);
  let bSel = null;        // { layerId, id }  고른 말풍선
  let bOp = null;         // 끌기 중 { kind:'new'|'move'|'tail'|'size', layer, b, x0, y0, start, moved, pointerId }
  let bPending = null;    // 새 말풍선 상자 { x, y, w, h }
  let bEditing = null;    // 고치는 중 { layerId, id }
  let bubbleOpFlag = false;
  // ↩/↪ 순서: 어느 층에서 한 일인지 차례대로 기억 → 말풍선 층(쉬운 모드는 모든 층)도 한 일 순서대로 되돌림
  const opOrder = [], redoOrder = [];
  const routeTo = (l) => !!l && (isBubbleLayer(l) || isEasy());

  const num = (v, d) => (Number.isFinite(+v) ? Math.max(-100000, Math.min(100000, +v)) : d);
  function cleanBubble(o) {
    if (!o || typeof o !== 'object') return null;
    const text = String(o.text == null ? '' : o.text).slice(0, 120);
    if (!text.trim()) return null;
    return {
      id: String(o.id || ('b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6))).slice(0, 40),
      text, style: B_STYLES.includes(o.style) ? o.style : 'round',
      x: num(o.x, 0), y: num(o.y, 0), w: Math.max(20, num(o.w, 200)), h: Math.max(20, num(o.h, 120)),
      tx: num(o.tx, 0), ty: num(o.ty, 0), tail: o.tail !== false,
      fontSize: Math.max(8, Math.min(120, num(o.fontSize, 24))),
      fill: HEX6.test(o.fill) ? o.fill : '#ffffff', ink: HEX6.test(o.ink) ? o.ink : '#1a1a2e',
    };
  }
  // 저장용: 그림판 크기와 함께 (다른 크기로 열면 비율대로 맞춤)
  function packBubbles(layer) {
    if (!isBubbleLayer(layer)) return undefined;
    return { v: 1, w: layer.canvas.width, h: layer.canvas.height, items: layer.bubbles.map(b => Object.assign({}, b)) };
  }
  function unpackBubbles(layer, data) {
    if (!layer || !data || typeof data !== 'object' || !Array.isArray(data.items)) return;
    const W = +data.w, H = +data.h;
    if (!(W > 0 && H > 0)) return;
    const sx = layer.canvas.width / W, sy = layer.canvas.height / H, sf = Math.min(sx, sy);
    layer.bubbles = data.items.slice(0, 50).map(cleanBubble).filter(Boolean).map(b => Object.assign(b, {
      x: b.x * sx, y: b.y * sy, w: b.w * sx, h: b.h * sy, tx: b.tx * sx, ty: b.ty * sy, fontSize: Math.max(8, b.fontSize * sf),
    }));
    if (sx !== 1 || sy !== 1) renderBubbleLayer(layer);
  }

  // 말풍선 그리기 (상자 크기에 맞춰 모양, 글은 상자 안에 맞게 줄바꿈·작게)
  function shapeRadii(b) {
    const k = b.style === 'shout' ? 1.2 : b.style === 'cloud' ? 1.18 : 1;
    return { cx: b.x + b.w / 2, cy: b.y + b.h / 2, hw: b.w / 2 / k, hh: b.h / 2 / k };
  }
  function drawBubble(ctx, b) {
    const { cx, cy, hw, hh } = shapeRadii(b);
    const lw = Math.max(2, Math.min(b.fontSize, Math.min(hw, hh) / 2) * 0.12);
    ctx.save();
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    ctx.fillStyle = b.fill; ctx.strokeStyle = b.ink; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const unit = Math.max(10, Math.min(hw, hh) / 3);
    const shapePath = () => {
      ctx.beginPath();
      if (b.style === 'rect') {
        const r = Math.min(unit, hw, hh);
        ctx.moveTo(cx - hw + r, cy - hh);
        ctx.arcTo(cx + hw, cy - hh, cx + hw, cy + hh, r); ctx.arcTo(cx + hw, cy + hh, cx - hw, cy + hh, r);
        ctx.arcTo(cx - hw, cy + hh, cx - hw, cy - hh, r); ctx.arcTo(cx - hw, cy - hh, cx + hw, cy - hh, r);
        ctx.closePath();
      } else if (b.style === 'cloud') {
        const n = Math.max(8, Math.round((hw + hh) / (unit * 0.9)));
        const pt = (a, s) => [cx + Math.cos(a) * hw * s, cy + Math.sin(a) * hh * s];
        ctx.moveTo(...pt(0, 1));
        for (let i = 0; i < n; i++) { const c = pt((i + 0.5) / n * Math.PI * 2, 1.18), e = pt((i + 1) / n * Math.PI * 2, 1); ctx.quadraticCurveTo(c[0], c[1], e[0], e[1]); }
        ctx.closePath();
      } else if (b.style === 'shout') {
        const n = Math.max(14, Math.round((hw + hh) / (unit * 0.55)));
        for (let i = 0; i < n * 2; i++) {
          const a = i / (n * 2) * Math.PI * 2, s2 = i % 2 ? 0.9 : 1.2;
          const x = cx + Math.cos(a) * hw * s2, y = cy + Math.sin(a) * hh * s2;
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.closePath();
      } else ctx.ellipse(cx, cy, hw, hh, 0, 0, Math.PI * 2);
    };
    const dx = b.tx - cx, dy = b.ty - cy, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
    const bt = b.style === 'rect' ? Math.min(hw / (Math.abs(ux) || 1e-6), hh / (Math.abs(uy) || 1e-6)) : 1 / Math.sqrt((ux / hw) ** 2 + (uy / hh) ** 2);
    const bd = bt * (b.style === 'shout' ? 1.05 : 1);
    const tailVis = b.tail && len > bd + 4;
    shapePath(); ctx.fill(); ctx.stroke();
    if (tailVis) {
      if (b.style === 'cloud') {
        const start = bd * 1.18, total = Math.max(0, len - start);
        [unit * 0.5, unit * 0.34, unit * 0.22].forEach((r, i) => {
          const t = (i + 0.5) / 3, px = cx + ux * (start + total * t * 0.95), py = cy + uy * (start + total * t * 0.95);
          ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        });
      } else {
        const bh = Math.min(unit * 0.7, Math.min(hw, hh) * 0.5), px = -uy, py = ux;
        const bx = cx + ux * bd, by = cy + uy * bd;
        const p1 = [bx + px * bh, by + py * bh], p2 = [bx - px * bh, by - py * bh], back = bh * 1.6;
        const q1 = [p1[0] - ux * back, p1[1] - uy * back], q2 = [p2[0] - ux * back, p2[1] - uy * back];
        ctx.beginPath(); ctx.moveTo(...q1); ctx.lineTo(...p1); ctx.lineTo(b.tx, b.ty); ctx.lineTo(...p2); ctx.lineTo(...q2); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(...p1); ctx.lineTo(b.tx, b.ty); ctx.lineTo(...p2); ctx.stroke();
      }
    }
    // 글: 모양 안쪽 네모에 맞게, 넘치면 글자를 줄임
    const k = b.style === 'rect' ? 1 : Math.SQRT1_2;
    const innerW = Math.max(10, hw * 2 * k - lw * 4), innerH = Math.max(10, hh * 2 * k - lw * 4);
    let fsz = b.fontSize, lines = [];
    for (; fsz >= 8; fsz = Math.floor(fsz * 0.9)) {
      ctx.font = '700 ' + fsz + 'px "Jua","Noto Sans KR","Malgun Gothic","Apple SD Gothic Neo",sans-serif';
      lines = typeof _wrapBubbleText === 'function' ? _wrapBubbleText(ctx, b.text, innerW) : String(b.text).split('\n');
      const widest = Math.max(0, ...lines.map(l => ctx.measureText(l).width));
      if (lines.length * fsz * 1.3 <= innerH && widest <= innerW + 1) break;
      if (fsz <= 8) break;
    }
    ctx.fillStyle = b.ink; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    const lh = fsz * 1.3, th = lines.length * lh;
    lines.forEach((l, i) => ctx.fillText(l, cx, cy - th / 2 + lh * (i + 0.5)));
    ctx.restore();
  }
  function renderBubbleLayer(layer) {
    if (!isBubbleLayer(layer)) return;
    const ctx = layer.canvas.getContext('2d');
    ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
    layer.bubbles.forEach(b => drawBubble(ctx, b));
  }

  // 화면 표시(고른 말풍선 점선 상자·손잡이, 새 상자 미리보기)는 선택 오버레이 캔버스에
  function ovCtx() { return typeof _selOverlayCtx !== 'undefined' ? _selOverlayCtx : null; }
  function handleR() {
    const c = ovCtx(); if (!c) return 10;
    const r = c.canvas.getBoundingClientRect();
    return Math.max(6, 11 * (c.canvas.width / (r.width || c.canvas.width)));
  }
  function clearOverlay() { const c = ovCtx(); if (c) c.clearRect(0, 0, c.canvas.width, c.canvas.height); }
  function drawOverlay() {
    const c = ovCtx(); if (!c) return;
    clearOverlay();
    const R = handleR();
    c.save();
    if (bOp && bOp.kind === 'new' && bPending) {
      const p = bPending;
      c.strokeStyle = '#FF6B9D'; c.lineWidth = Math.max(2, R / 4); c.setLineDash([R, R * 0.6]);
      c.beginPath(); c.ellipse(p.x + p.w / 2, p.y + p.h / 2, Math.abs(p.w) / 2, Math.abs(p.h) / 2, 0, 0, Math.PI * 2); c.stroke();
      c.setLineDash([]); c.strokeStyle = 'rgba(255,107,157,.5)'; c.strokeRect(p.x, p.y, p.w, p.h);
    }
    const s = selBubble();
    if (s) {
      const b = s.b;
      c.strokeStyle = '#7B2CBF'; c.lineWidth = Math.max(2, R / 4); c.setLineDash([R * 0.8, R * 0.5]);
      c.strokeRect(b.x, b.y, b.w, b.h); c.setLineDash([]);
      // 크기 모서리(오른쪽 아래)
      c.fillStyle = '#fff'; c.strokeStyle = '#7B2CBF';
      c.fillRect(b.x + b.w - R, b.y + b.h - R, R * 2, R * 2); c.strokeRect(b.x + b.w - R, b.y + b.h - R, R * 2, R * 2);
      // 꼬리 점
      c.beginPath(); c.arc(b.tx, b.ty, R, 0, Math.PI * 2); c.fillStyle = '#FBEA1A'; c.fill(); c.lineWidth = Math.max(2, R / 4); c.strokeStyle = '#1a1a2e'; c.stroke();
    }
    c.restore();
  }
  function selBubble() {
    if (!bSel) return null;
    const layer = byId(bSel.layerId);
    if (!isBubbleLayer(layer)) return null;
    const b = layer.bubbles.find(x => x.id === bSel.id);
    return b ? { layer, b } : null;
  }

  // 말풍선 층: 맨 위(잠기지 않은 층 중)에 하나
  function bubbleLayer(create) {
    let bl = null;
    for (let i = drawLayers.length - 1; i >= 0; i--) if (isBubbleLayer(drawLayers[i])) { bl = drawLayers[i]; break; }
    if (!bl && create) {
      const prev = activeDrawLayerId;
      bl = _createDrawLayer({ kind: 'draw', name: BUBBLE_LAYER });
      bl.bubbles = [];
      activeDrawLayerId = prev;
      _rebuildDrawLayerStackDOM();          // 새 층 캔버스를 화면에 붙임
      if (typeof _renderDrawLayersList === 'function') _renderDrawLayersList();
    }
    if (bl && drawLayers[drawLayers.length - 1] !== bl) {   // 도안이 나중에 들어왔으면 말풍선 층을 다시 맨 위로
      drawLayers.splice(drawLayers.indexOf(bl), 1); drawLayers.push(bl);
      _rebuildDrawLayerStackDOM();
    }
    return bl;
  }
  // 말풍선 작업 시작: 지금 모습을 되돌리기에 기록
  function beginOp(layer) {
    const prevLayer = byId(activeDrawLayerId);
    const color = prevLayer && prevLayer !== layer ? prevLayer : layerUnder(layer);
    deBypass = true; bubbleOpFlag = true;
    try { activeDrawLayerId = layer.id; window.saveDrawHistory(); }
    finally { bubbleOpFlag = false; deBypass = false; }
    activeDrawLayerId = color ? color.id : layer.id;   // 다음 칠하기는 원래 층(도안·말풍선 밑)으로
    return color;
  }
  function endOp(layer, colorLayer) {
    renderBubbleLayer(layer);
    if (typeof _renderDrawLayersList === 'function') _renderDrawLayersList();
    if (typeof _autosaveLoaded !== 'undefined' && _autosaveLoaded) _autosaveDirty = true;
    drawOverlay(); syncSelBar();
  }

  // 고른 말풍선 아래 띠: 글 고치기 · 지우기 · 다 했어요
  let selBar = null;
  function syncSelBar() {
    const s = selBubble();
    if (!s || !panel.classList.contains('active')) { if (selBar) { selBar.remove(); selBar = null; } return; }
    if (selBar) return;
    selBar = el('div', { class: 'de-undo-bar de-bubble-bar', role: 'toolbar', 'aria-label': '고른 말풍선' });
    selBar.appendChild(el('span', null, '💬'));
    selBar.appendChild(el('button', { type: 'button', onclick: () => openEdit() }, '✏️ 글 고치기'));
    selBar.appendChild(el('button', { type: 'button', class: 'de-bar-soft', onclick: () => deleteSelected() }, '🗑 지우기'));
    selBar.appendChild(el('button', { type: 'button', class: 'de-bar-soft', onclick: () => deselect() }, '✔ 다 했어요'));
    document.body.appendChild(selBar);
  }
  function deselect() { bSel = null; clearOverlay(); syncSelBar(); }
  function deleteSelected() {
    const s = selBubble(); if (!s) return;
    const color = beginOp(s.layer);
    s.layer.bubbles = s.layer.bubbles.filter(x => x !== s.b);
    bSel = null;
    endOp(s.layer, color);
    toast('🗑 말풍선을 지웠어요 (↩ 되돌리기로 되살려요)');
  }

  // 글 쓰기 창 (index.html 의 #bubbleModal 을 그대로 씀)
  function modalSet(editing) {
    const m = $('bubbleModal'); if (!m) return;
    const h = m.querySelector('h2'); if (h) h.textContent = editing ? '💬 말풍선 고치기' : '💬 말풍선에 쓸 글';
    const ok = m.querySelector('.modal-btns .btn-blue'); if (ok) ok.textContent = editing ? '고치기' : '넣기';
    let del = m.querySelector('.de-bubble-del');
    if (!del) {
      del = el('button', { type: 'button', class: 'btn btn-gray de-bubble-del', onclick: () => { closeModal('bubbleModal'); const e = bEditing; bEditing = null; if (e) { bSel = { layerId: e.layerId, id: e.id }; deleteSelected(); } } }, '🗑 지우기');
      const row = m.querySelector('.modal-btns'); if (row) row.appendChild(del);
    }
    del.style.display = editing ? '' : 'none';
    const sizeLabel = $('bubbleSize') && $('bubbleSize').parentNode.querySelector('span');
    if (sizeLabel) sizeLabel.textContent = '글자 크기(최대)';
    const tip = Array.from(m.querySelectorAll('div')).find(d => /💡/.test(d.textContent) && !d.querySelector('div'));
    if (tip) tip.textContent = '💡 그림판에서 끌어서 말풍선 크기를 정해요. 말풍선을 콕 누르면 노란 점(꼬리)과 모서리(크기)를 끌 수 있어요.';
  }
  function openNew(box) {
    bPending = box; bEditing = null;
    modalSet(false);
    $('bubbleText').value = '';
    if (typeof setBubbleStyle === 'function') setBubbleStyle(typeof bubbleStyle !== 'undefined' ? bubbleStyle : 'round');
    openModal('bubbleModal');
    setTimeout(() => { try { $('bubbleText').focus(); } catch (_) {} }, 50);
  }
  function openEdit() {
    const s = selBubble(); if (!s) return;
    bEditing = { layerId: s.layer.id, id: s.b.id }; bPending = null;
    modalSet(true);
    $('bubbleText').value = s.b.text;
    $('bubbleSize').value = s.b.fontSize; const sv = $('bubbleSizeVal'); if (sv) sv.textContent = s.b.fontSize + 'px';
    $('bubbleFill').value = s.b.fill; $('bubbleInk').value = s.b.ink;
    if (typeof setBubbleStyle === 'function') setBubbleStyle(s.b.style);
    openModal('bubbleModal');
    setTimeout(() => { try { $('bubbleText').focus(); } catch (_) {} }, 50);
  }
  function modalValues() {
    return {
      text: $('bubbleText').value.replace(/\s+$/g, ''),
      style: typeof bubbleStyle !== 'undefined' ? bubbleStyle : 'round',
      fontSize: Number($('bubbleSize').value) || 24,
      fill: $('bubbleFill').value, ink: $('bubbleInk').value,
    };
  }
  function applyBubbleNew() {
    const v = modalValues();
    if (!v.text.trim()) { alert('말풍선에 넣을 글을 입력해 주세요.'); return; }
    if (bEditing) {
      const e = bEditing; bEditing = null;
      closeModal('bubbleModal');
      const layer = byId(e.layerId); if (!isBubbleLayer(layer)) return;
      const b = layer.bubbles.find(x => x.id === e.id); if (!b) return;
      const color = beginOp(layer);
      Object.assign(b, cleanBubble(Object.assign({}, b, v)));
      bSel = { layerId: layer.id, id: b.id };
      endOp(layer, color);
      return;
    }
    const box = bPending; bPending = null;
    closeModal('bubbleModal');
    if (!box) return;
    const layer = bubbleLayer(true);
    const color = beginOp(layer);
    const b = cleanBubble(Object.assign({}, v, box, { tx: box.x + box.w * 0.25, ty: box.y + box.h + Math.max(30, box.h * 0.45), tail: true }));
    layer.bubbles.push(b);
    bSel = { layerId: layer.id, id: b.id };
    endOp(layer, color);
    toast('💬 노란 점을 끌면 꼬리, 모서리를 끌면 크기가 바뀌어요');
  }
  function cancelBubbleNew() {
    bPending = null; bEditing = null;
    if (typeof _bubblePending !== 'undefined') _bubblePending = null;
    closeModal('bubbleModal');
    drawOverlay();
  }

  // 그림판 위 손가락·마우스 (💬 도구일 때만, 원래 말풍선 동작 대신)
  function layerPos(layer, e) { return _getDrawLayerPos(layer.canvas, e); }
  function hit(e) {
    const s = selBubble(), R = handleR() * 1.6;
    if (s) {
      const p = layerPos(refLayer(), e), b = s.b;
      if (Math.hypot(p.x - b.tx, p.y - b.ty) <= R) return { kind: 'tail', layer: s.layer, b, p };
      if (Math.abs(p.x - (b.x + b.w)) <= R && Math.abs(p.y - (b.y + b.h)) <= R) return { kind: 'size', layer: s.layer, b, p };
    }
    const ref = refLayer(), p = ref ? layerPos(ref, e) : { x: -1e9, y: -1e9 };   // 모든 층은 같은 크기·자리
    for (let i = drawLayers.length - 1; i >= 0; i--) {
      const l = drawLayers[i];
      if (!isBubbleLayer(l) || !l.visible) continue;
      for (let j = l.bubbles.length - 1; j >= 0; j--) {
        const b = l.bubbles[j];
        if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) return { kind: 'move', layer: l, b, p };
      }
    }
    return null;
  }
  function refLayer() { return drawLayers.find(l => !l.locked) || drawLayers[0]; }
  function onDown(e) {
    if (typeof drawTool === 'undefined' || drawTool !== 'bubble') return;
    if (typeof isSpacePressed !== 'undefined' && isSpacePressed) return;
    if (e.target && e.target.closest && e.target.closest('#selectionBar')) return;
    if (e.pointerType === 'touch') {
      // 두 번째 손가락: 하던 일을 취소하고 원래 확대/이동에 넘김
      if (bOp || (typeof _drawActivePointers !== 'undefined' && _drawActivePointers.size >= 1)) { cancelOp(); return; }
      if (typeof _drawActivePointers !== 'undefined') _drawActivePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    } else if (e.button > 0) return;
    e.stopImmediatePropagation(); e.preventDefault();
    const h = hit(e);
    try { $('drawCanvasWrap').setPointerCapture(e.pointerId); } catch (_) {}
    if (h) {
      const wasSel = bSel && bSel.id === h.b.id;
      bSel = { layerId: h.layer.id, id: h.b.id };
      bOp = { kind: h.kind, layer: h.layer, b: h.b, x0: h.p.x, y0: h.p.y, start: Object.assign({}, h.b), moved: false, wasSel, pointerId: e.pointerId, color: null };
      drawOverlay(); syncSelBar();
      return;
    }
    // 빈 곳: 고른 게 있으면 고르기만 풀고, 끌면 새 말풍선 상자
    const had = !!bSel; bSel = null; syncSelBar();
    const ref = refLayer(); if (!ref) return;
    const p = layerPos(ref, e);
    bOp = { kind: 'new', x0: p.x, y0: p.y, moved: false, had, pointerId: e.pointerId, ref };
    bPending = { x: p.x, y: p.y, w: 0, h: 0 };
    drawOverlay();
  }
  function onMove(e) {
    if (!bOp || e.pointerId !== bOp.pointerId) return;
    if (typeof drawPinchState !== 'undefined' && drawPinchState) return;
    e.stopImmediatePropagation(); e.preventDefault();
    if (e.pointerType === 'touch' && typeof _drawActivePointers !== 'undefined') { const q = _drawActivePointers.get(e.pointerId); if (q) { q.x = e.clientX; q.y = e.clientY; } }
    const p = layerPos(refLayer(), e), dx = p.x - bOp.x0, dy = p.y - bOp.y0;
    if (!bOp.moved && Math.hypot(dx, dy) < handleR() * 0.6) return;
    if (bOp.kind === 'new') {
      bOp.moved = true;
      const square = e.shiftKey;
      let w = dx, hgt = dy;
      if (square) { const m = Math.max(Math.abs(w), Math.abs(hgt)); w = Math.sign(w || 1) * m; hgt = Math.sign(hgt || 1) * m; }
      bPending = { x: Math.min(bOp.x0, bOp.x0 + w), y: Math.min(bOp.y0, bOp.y0 + hgt), w: Math.abs(w), h: Math.abs(hgt) };
      drawOverlay();
      return;
    }
    if (!bOp.moved) { bOp.moved = true; bOp.color = beginOp(bOp.layer); }
    const b = bOp.b, s0 = bOp.start;
    if (bOp.kind === 'move') { b.x = s0.x + dx; b.y = s0.y + dy; b.tx = s0.tx + dx; b.ty = s0.ty + dy; }
    else if (bOp.kind === 'tail') { b.tx = s0.tx + dx; b.ty = s0.ty + dy; b.tail = true; }
    else if (bOp.kind === 'size') { b.w = Math.max(40, s0.w + dx); b.h = Math.max(30, s0.h + dy); }
    renderBubbleLayer(bOp.layer); drawOverlay();
  }
  function onUp(e) {
    if (!bOp || e.pointerId !== bOp.pointerId) return;
    e.stopImmediatePropagation(); e.preventDefault();
    if (e.pointerType === 'touch' && typeof _drawActivePointers !== 'undefined') _drawActivePointers.delete(e.pointerId);
    try { $('drawCanvasWrap').releasePointerCapture(e.pointerId); } catch (_) {}
    const op = bOp; bOp = null;
    if (e.type === 'pointercancel') { revertOp(op); return; }
    if (op.kind === 'new') {
      const box = bPending;
      if (!op.moved || !box || box.w < 24 || box.h < 18) {
        bPending = null; drawOverlay();
        if (op.had) return;                 // 고른 걸 풀기만
        // 콕 누르기: 그 자리에 보통 크기 상자
        const W = op.ref.canvas.width, Wb = Math.round(W * 0.36), Hb = Math.round(Wb * 0.62);
        openNew({ x: op.x0 - Wb / 2, y: op.y0 - Hb / 2, w: Wb, h: Hb });
        return;
      }
      openNew(box);
      return;
    }
    if (!op.moved) {                       // 콕: 이미 고른 말풍선이면 글 고치기
      if (op.wasSel && op.kind === 'move') openEdit();
      return;
    }
    endOp(op.layer, op.color);
  }
  function cancelOp() {
    const op = bOp; bOp = null;
    if (op) revertOp(op);
  }
  function revertOp(op) {
    if (!op) return;
    if (op.kind === 'new') { bPending = null; drawOverlay(); return; }
    if (op.moved) { Object.assign(op.b, op.start); renderBubbleLayer(op.layer); }
    drawOverlay();
  }

  // ↩/↪ 와 말풍선 정보 맞추기: 층의 되돌리기 기록마다 그때의 말풍선 정보를 함께 둔다
  const bJSON = (l) => (isBubbleLayer(l) ? JSON.stringify(l.bubbles) : null);
  function guardBubble() {
    window.applyBubble = applyBubbleNew;
    window.cancelBubble = cancelBubbleNew;
    const wrap = $('drawCanvasWrap');
    if (wrap && !wrap.__deBubble) {
      wrap.__deBubble = true;
      wrap.addEventListener('pointerdown', onDown, true);
      wrap.addEventListener('pointermove', onMove, true);
      wrap.addEventListener('pointerup', onUp, true);
      wrap.addEventListener('pointercancel', onUp, true);
    }
    const origSave = window.saveDrawHistory;
    if (typeof origSave === 'function' && !origSave.__de) {
      const sv = function () {
        const layer = getActiveDrawLayer();
        const lastBefore = layer && layer.history ? layer.history[layer.history.length - 1] : undefined;
        const lenBefore = layer && layer.history ? layer.history.length : 0;
        const pre = layer ? bJSON(layer) : null;
        const r = origSave.apply(this, arguments);
        const pushed = layer && layer.history && (layer.history.length !== lenBefore || layer.history[layer.history.length - 1] !== lastBefore);
        if (pushed) {
          layer.bHist = layer.bHist || [];
          layer.bHist.push(pre);
          while (layer.bHist.length > layer.history.length) layer.bHist.shift();
          layer.bRedo = [];
          opOrder.push(layer.id); if (opOrder.length > 200) opOrder.shift();
          redoOrder.length = 0;
          // 말풍선 도구가 아닌 붓·지우개·채우기 등으로 손대면 그림으로 굳힘
          if (!bubbleOpFlag && isBubbleLayer(layer)) { layer.bubbles = null; if (bSel && bSel.layerId === layer.id) deselect(); }
        }
        return r;
      };
      sv.__de = true;
      window.saveDrawHistory = sv;
    }
    const origN = window._drawAtomicUndoN;
    if (typeof origN === 'function' && !origN.__de) {
      const un = function () {
        const layer = getActiveDrawLayer();
        const h0 = layer ? layer.history.length : 0, cur = layer ? bJSON(layer) : null;
        const r = origN.apply(this, arguments);
        if (layer) {
          const popped = h0 - layer.history.length;
          if (popped > 0) {
            layer.bRedo = layer.bRedo || []; layer.bRedo.push(cur);
            let st = null;
            for (let i = 0; i < popped; i++) st = layer.bHist && layer.bHist.length ? layer.bHist.pop() : null;
            layer.bubbles = st ? JSON.parse(st) : null;
            if (bSel && bSel.layerId === layer.id) deselect();
          }
        }
        return r;
      };
      un.__de = true;
      window._drawAtomicUndoN = un;
    }
    const origRedo = window.redoDraw;
    if (typeof origRedo === 'function' && !origRedo.__de) {
      const redoCore = function (ctxThis, args) {
        const layer = getActiveDrawLayer();
        const r0 = layer && layer.redoStack ? layer.redoStack.length : 0, cur = layer ? bJSON(layer) : null;
        const r = origRedo.apply(ctxThis, args);
        if (layer && layer.redoStack && layer.redoStack.length === r0 - 1) {
          layer.bHist = layer.bHist || []; layer.bHist.push(cur);
          while (layer.bHist.length > layer.history.length) layer.bHist.shift();
          const st = layer.bRedo && layer.bRedo.length ? layer.bRedo.pop() : null;
          layer.bubbles = st ? JSON.parse(st) : null;
          if (bSel && bSel.layerId === layer.id) deselect();
        }
        return r;
      };
      const d = function () {
        while (redoOrder.length) { const l = byId(redoOrder[redoOrder.length - 1]); if (l && l.redoStack && l.redoStack.length) break; redoOrder.pop(); }
        const tl = byId(redoOrder[redoOrder.length - 1]);
        const active = getActiveDrawLayer();
        const target = tl && tl !== active && routeTo(tl) ? tl : active;
        if (!target) return redoCore(this, arguments);
        const prev = activeDrawLayerId, r0 = target.redoStack ? target.redoStack.length : 0;
        let r;
        deBypass = true; activeDrawLayerId = target.id;
        try { r = redoCore(this, arguments); } finally { deBypass = false; }
        if (target.redoStack && target.redoStack.length === r0 - 1) {
          if (redoOrder[redoOrder.length - 1] === target.id) redoOrder.pop();
          opOrder.push(target.id);
        }
        if (target !== active && byId(prev)) activeDrawLayerId = prev;
        else if (isOverlay(byId(activeDrawLayerId)) && isEasy()) { const u2 = layerUnder(byId(activeDrawLayerId)); if (u2) activeDrawLayerId = u2.id; }
        return r;
      };
      d.__de = true;
      window.redoDraw = d;
    }
    const origUndo = window.undoDraw;
    if (typeof origUndo === 'function' && !origUndo.__de) {
      const u = function () {
        while (opOrder.length) { const l = byId(opOrder[opOrder.length - 1]); if (l && l.history.length) break; opOrder.pop(); }
        const tl = byId(opOrder[opOrder.length - 1]);
        const active = getActiveDrawLayer();
        const target = tl && tl !== active && routeTo(tl) ? tl : active;
        if (!target) return origUndo.apply(this, arguments);
        const prev = activeDrawLayerId, h0 = target.history.length;
        let r;
        deBypass = true; activeDrawLayerId = target.id;
        try { r = origUndo.apply(this, arguments); } finally { deBypass = false; }
        if (target.history.length < h0) {
          if (opOrder[opOrder.length - 1] === target.id) opOrder.pop();
          redoOrder.push(target.id);
        }
        if (target !== active && byId(prev)) activeDrawLayerId = prev;
        else if (isOverlay(byId(activeDrawLayerId)) && isEasy()) { const u2 = layerUnder(byId(activeDrawLayerId)); if (u2) activeDrawLayerId = u2.id; }
        return r;
      };
      u.__de = true;
      window.undoDraw = u;
    }
    // 그림판 크기 바꾸기: 말풍선 층은 늘이지 않고 자리·크기를 비율대로 옮겨 다시 그림
    const origResize = window._resizeDrawLayer;
    if (typeof origResize === 'function' && !origResize.__de) {
      const rz = function (layer, w, h) {
        if (!isBubbleLayer(layer) || (layer.canvas.width === w && layer.canvas.height === h)) return origResize.apply(this, arguments);
        const sx = w / layer.canvas.width, sy = h / layer.canvas.height, sf = Math.min(sx, sy);
        layer.canvas.width = w; layer.canvas.height = h;
        layer.bubbles.forEach(b => { b.x *= sx; b.y *= sy; b.w *= sx; b.h *= sy; b.tx *= sx; b.ty *= sy; b.fontSize = Math.max(8, b.fontSize * sf); });
        renderBubbleLayer(layer);
      };
      rz.__de = true;
      window._resizeDrawLayer = rz;
    }
    // 캔버스 반전: 자리는 거울처럼, 글자는 바로 읽히게 다시 그림
    const origFlip = window._flipAllLayersPixels;
    if (typeof origFlip === 'function' && !origFlip.__de) {
      const fl = function () {
        const r = origFlip.apply(this, arguments);
        drawLayers.forEach(l => {
          if (!isBubbleLayer(l)) return;
          const W = l.canvas.width;
          l.bubbles.forEach(b => { b.x = W - b.x - b.w; b.tx = W - b.tx; });
          renderBubbleLayer(l);
        });
        drawOverlay();
        return r;
      };
      fl.__de = true;
      window._flipAllLayersPixels = fl;
    }
    // 층 합치기: 합쳐진 아래 층은 그림으로 굳힘
    const origMerge = window.mergeDrawLayerDown;
    if (typeof origMerge === 'function' && !origMerge.__de) {
      const mg = function (id) {
        const i = drawLayers.findIndex(l => l.id === id);
        const upper = drawLayers[i], lower = drawLayers[i - 1];
        const pre = lower ? bJSON(lower) : null, h0 = lower ? lower.history.length : 0;
        const r = origMerge.apply(this, arguments);
        if (lower && upper && drawLayers.indexOf(upper) < 0) {
          if (lower.history.length !== h0) { lower.bHist = lower.bHist || []; lower.bHist.push(pre); while (lower.bHist.length > lower.history.length) lower.bHist.shift(); lower.bRedo = []; }
          if (isBubbleLayer(lower)) lower.bubbles = null;
          deselect();
        }
        return r;
      };
      mg.__de = true;
      window.mergeDrawLayerDown = mg;
    }
    // 고른 말풍선: Delete 로 지우기, Esc 로 고르기 풀기
    document.addEventListener('keydown', (e) => {
      if (!bSel || !panel.classList.contains('active')) return;
      const tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || e.target.isContentEditable) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopImmediatePropagation(); deleteSelected(); }
      else if (e.key === 'Escape') { deselect(); }
    }, true);
  }
  function onToolChange(t) { if (t !== 'bubble') { cancelOp(); deselect(); } else { drawOverlay(); syncSelBar(); } }

  // C. 휴대폰: 직접 그리기 탭을 열면 그림판이 화면 맨 위에 오게
  function scrollCanvasIntoView() {
    if (window.innerWidth > 620) return;
    setTimeout(() => {
      const wrap = $('drawCanvasWrap');
      if (wrap && panel.classList.contains('active')) wrap.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 350);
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
    tidySaveLabels();
    buildSaveSearch();
    buildNow();
    watchTools();
    if (typeof window.floodFill === 'function') window.floodFill = smartFill;
    guardNewPaper();
    guardTemplates();
    guardBubble();
    wrapGlobal('setDrawTool', onToolChange);
    buildColors();
    setMode(isEasy(), false);
    watchPanel();
    if (document.readyState === 'complete') setTimeout(openFromHash, 0); else window.addEventListener('load', openFromHash);
    window.addEventListener('hashchange', openFromHash);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.DrawEasy = { setMode: (easy) => setMode(!!easy, true), showIntro: () => { ls.set(INTRO_KEY, ''); showIntro(); },
    packBubbles: (layer) => packBubbles(layer), unpackBubbles: (layer, data) => unpackBubbles(layer, data) };
})();
