// 관리자: 🎄 단체 그림 편집기 (admin.html 이 window.GroupArtAdmin.render(view, {hash, status}) 로 부름)
//  - 목록·새로 만들기·켜기/끄기·받기 멈추기·삭제
//  - 설정: 제목, 단품/슬라이드, 크기, 배경(색·꾸밈·그림 올리기), 배치 틀, 그림 크기, 테두리 모양·색, 이름 보이기
//  - 편집: 끌어서 옮기기, 노란 점 끌어서 크기, 테두리 바꾸기, 앞/뒤, 다른 슬라이드로, 지우기 (0.6초 뒤 저절로 저장)
//  - 내보내기: PNG(지금 슬라이드·모두), PDF, MP4 영상
(function () {
  const GA = () => window.GroupArt;
  const SIZES = [
    ['1600x1200', '가로 4:3 (1600×1200)'], ['1754x1240', 'A4 가로 (1754×1240)'], ['1240x1754', 'A4 세로 (1240×1754)'],
    ['2480x1754', 'A3 가로 (2480×1754)'], ['1754x2480', 'A3 세로 (1754×2480)'],
    ['1920x1080', '와이드 16:9 (1920×1080)'], ['1080x1920', '세로 9:16 (1080×1920)'], ['1500x1500', '정사각형 (1500×1500)'], ['custom', '직접 입력'],
  ];
  // 크기 단위: px 또는 mm(인쇄 해상도 dpi 로 px 로 바꿔 저장). 단체 그림마다 이 기기에 기억
  const DPIS = { 100: '100dpi (가볍게)', 150: '150dpi (보통 인쇄)', 200: '200dpi', 300: '300dpi (고급 인쇄)' };
  const unitOf = id => { try { const u = JSON.parse(localStorage.getItem('ga_unit_' + id) || 'null'); if (u && u.unit === 'mm' && DPIS[u.dpi]) return u; } catch (e) {} return { unit: 'px', dpi: 150 }; };
  const setUnit = (id, u) => { try { localStorage.setItem('ga_unit_' + id, JSON.stringify(u)); } catch (e) {} };
  const px2mm = (px, dpi) => Math.round(px / dpi * 25.4);
  const mm2px = (mm, dpi) => Math.round(mm / 25.4 * dpi);
  const JSPDF = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';

  let H = '', say = () => {}, view = null;
  let arts = [], art = null, items = [], slide = 0, sel = null;
  let stage = null, dirty = new Map(), saveTimer = null, pollTimer = null, dragging = false;

  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const btn = (text, cls, fn) => { const b = el('button', 'btn ' + (cls || 'btn-sub'), text); b.type = 'button'; b.onclick = fn; b.style.margin = '4px 6px 4px 0'; return b; };
  const sel_ = (opts, val) => { const s = el('select'); Object.entries(opts).forEach(([k, v]) => { const o = el('option', '', v); o.value = k; s.append(o); }); s.value = val; return s; };
  const field = (host, label, input) => { const l = el('label', '', label); l.style.cssText = 'display:block;margin-top:10px'; host.append(l, input); return input; };

  async function api(path, body) {
    const res = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Hash': H }, body: JSON.stringify(body) }
      : { headers: { 'X-Admin-Hash': H }, cache: 'no-store' });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error === 'group_art_not_ready' ? '단체 그림 DB(0033)가 아직 적용되지 않았어요.' : (d.error || '요청 실패 (' + res.status + ')'));
    return d;
  }
  const act = (action, body) => api('/api/group-art?action=' + action, body);

  function stopTimers() { clearInterval(pollTimer); pollTimer = null; }

  async function render(v, ctx) {
    view = v; H = ctx.hash; say = ctx.status || (() => {});
    stopTimers(); art = null; items = []; sel = null; slide = 0;
    await drawList();
  }

  // ── 목록 ──
  async function drawList(openId) {
    view.innerHTML = '';
    view.append(el('h2', '', '🎄 단체 그림'));
    view.append(el('p', 'hint', '켜 두면 모든 화면에 「🎄 단체 그림 보기」 단추가 나오고, 직접 그리기에서 회원·비회원 누구나 「🎄 단체 그림에 보내기」로 그림을 보낼 수 있어요. 보낸 그림은 배치 틀의 빈 자리에 차례로 들어가요. 켜진 단체 그림은 한 번에 하나예요.'));
    try { arts = (await api('/api/group-art?admin=1')).arts || []; } catch (e) { view.append(el('div', 'msg err', e.message)); return; }
    const list = el('div');
    arts.forEach(a => {
      const row = el('div'); row.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:8px 0;border-top:1px solid #3a2a3a';
      const t = el('b', '', a.title); t.style.flex = '1';
      row.append(t, el('span', 'hint', (a.active ? (a.net_here ? '🟢 켜짐 (이 인터넷)' : '🟠 켜짐 (다른 인터넷)') : '⚪ 꺼짐') + ' · ' + (a.kind === 'slides' ? '슬라이드 ' + a.slide_count + '장' : '단품') + ' · 그림 ' + a.count + '장' + (a.pending ? ' · ⏳ 승인 대기 ' + a.pending + '장' : '') + (a.active && !a.accepting ? ' · 받기 멈춤' : '')));
      row.append(btn('열기', 'btn-main', () => open(a.id)));
      list.append(row);
    });
    if (!arts.length) list.append(el('p', 'hint', '아직 단체 그림이 없어요.'));
    view.append(list);
    view.append(btn('＋ 새 단체 그림', 'btn-main', async () => {
      const title = prompt('단체 그림 제목', '우리 반 크리스마스 트리'); if (title == null) return;
      const isTree = /트리|크리스마스/.test(title);
      const W = 1600, Hh = 1200;
      try {
        const d = await act('create', { title: title.trim() || '단체 그림', kind: 'single', width: W, height: Hh,
          bg_preset: isTree ? 'tree' : 'none', bg_color: isTree ? '#dff3ff' : '#ffffff', layout: isTree ? 'tree' : 'grid',
          slots: GA().slotsFor(isTree ? 'tree' : 'grid', W, Hh), moderate: true, frame: 'circle', frame_color: isTree ? '#ffd43b' : '#ffffff' });
        say('만들었어요 ✓', 'ok'); open(d.art.id);
      } catch (e) { say(e.message, 'err'); }
    }));
    if (openId) open(openId);
  }

  // ── 열기·편집 ──
  async function open(id) {
    try { const d = await api('/api/group-art?admin=1&id=' + id); art = d.art; items = d.items; } catch (e) { say(e.message, 'err'); return; }
    sel = null; aiPreview = null; slide = Math.min(slide, (art.kind === 'slides' ? art.slide_count : 1) - 1); dirty.clear();
    drawEditor();
    stopTimers();
    pollTimer = setInterval(poll, 10000);
  }
  async function poll() {
    if (!art || dragging || aiPreview || dirty.size || !document.body.contains(view) || document.hidden) { if (!document.body.contains(view)) stopTimers(); return; }
    // 글자를 넣는 중이면 다시 그리지 않음 (넣던 글자가 사라지지 않게)
    const ae = document.activeElement;
    if (ae && view.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return;
    try {
      const d = await api('/api/group-art?admin=1&id=' + art.id);
      const before = items.length;
      const waitOf = list => list.filter(i => i.approved === false).length;
      const headChanged = art.net_here !== d.art.net_here || art.active !== d.art.active || art.moderate !== d.art.moderate || waitOf(items) !== waitOf(d.items);
      art = { ...art, slide_count: d.art.slide_count, active: d.art.active, accepting: d.art.accepting, moderate: d.art.moderate, net_here: d.art.net_here, net_count: d.art.net_count };
      items = d.items;
      if (headChanged && headBox) drawHead();   // 켜짐·인터넷·승인 방식·대기 장 수
      if (sel && sel !== 'title' && !items.some(i => i.id === sel)) sel = null;
      redraw();
      const np = items.filter(i => i.approved === false).length;
      if (items.length > before) say('새 그림 ' + (items.length - before) + '장이 들어왔어요' + (np ? ' (⏳ 승인 대기 ' + np + '장)' : ''), 'ok');
    } catch (e) { /* 다음에 다시 */ }
  }

  let pgTtl = null, pgTtlInit = '', navPrev, navNext, navLbl;
  let stageHost, slideBar, selBar, countLine, headBox, aiBox, pendBox, slideBgBox, slideBgFor = -1;
  let aiPreview = null;   // {art, items} — AI 결과를 미리 보는 중이면 되돌릴 원래 상태
  let aiHint = '', aiBg = true;
  function drawEditor() {
    view.innerHTML = '';
    const back = btn('← 목록', 'btn-sub', () => { stopTimers(); flush(); drawList(); });
    view.append(back);
    headBox = el('div'); view.append(headBox); drawHead();

    // 설정
    const det = el('details'); det.open = true; det.style.cssText = 'border:2px solid #3a2a3a;border-radius:10px;padding:8px 12px;margin:10px 0';
    det.append(el('summary', '', '⚙ 설정 (크기·배경·배치 틀·테두리)'));
    const title = field(det, '제목', el('input')); title.value = art.title; title.maxLength = 60;
    const kind = field(det, '형태', sel_({ single: '단품 (한 장에 모두)', slides: '슬라이드 (여러 장)' }, art.kind));
    // 슬라이드: 장 제목 + 롤링페이퍼(보내는 사람이 장 고르기)
    const pgBox = el('div'); pgBox.style.cssText = 'margin-top:8px;padding:8px 10px;border:1px dashed #7a5a8a;border-radius:8px';
    const pkL = el('label'); pkL.style.cssText = 'display:flex;gap:8px;align-items:center';
    const pk = el('input'); pk.type = 'checkbox'; pk.checked = !!art.pick; pk.style.cssText = 'width:auto;margin:0';
    pkL.append(pk, el('span', '', '📜 롤링페이퍼: 보내는 사람이 장을 골라서 보내기'));
    const pkHint = el('p', 'hint');
    const ttl = el('textarea'); ttl.rows = 5; ttl.style.cssText = 'width:100%;box-sizing:border-box;padding:8px;font:14px system-ui';
    ttl.placeholder = '한 줄에 한 장씩 제목\n예)\n민수에게\n지우에게\n선생님께';
    ttl.value = Array.from({ length: Math.max(art.slide_count || 1, (art.slide_titles || []).length) }, (_, i) => (art.slide_titles || [])[i] || '').join('\n').replace(/\n+$/, '');
    pgTtl = ttl; pgTtlInit = ttl.value;
    const syncPg = () => {
      pgBox.style.display = kind.value === 'slides' ? '' : 'none';
      pkHint.textContent = pk.checked
        ? '장 수는 아래 제목 줄 수만큼이에요. 보내는 사람이 장(예: 민수에게)을 골라 보내고, 한 사람이 여러 장에, 같은 장에도 여러 번 보낼 수 있어요.'
        : '보내는 사람이 장을 고르거나 「아무 장이나」로 보내요 (아무 장이나는 자리가 차면 다음 장이 저절로 생겨요). 한 사람이 여러 번 보내도 돼요. 제목은 없어도 돼요.';
    };
    pk.onchange = syncPg; kind.addEventListener('change', syncPg);
    pgBox.append(pkL, pkHint, el('label', '', '장 제목 (한 줄에 한 장, 위에서부터 1장·2장…)'), ttl);
    det.append(pgBox); syncPg();
    const sizeKey = art.width + 'x' + art.height;
    const size = field(det, '단체 그림 크기', sel_(Object.fromEntries(SIZES), SIZES.some(s => s[0] === sizeKey) ? sizeKey : 'custom'));
    const wh = el('div'); wh.style.cssText = 'display:flex;gap:6px;align-items:center;margin-top:6px';
    const w = el('input'); w.type = 'number'; w.min = 320; w.max = 10000; w.value = art.width; w.style.width = '90px';
    const h = el('input'); h.type = 'number'; h.min = 320; h.max = 10000; h.value = art.height; h.style.width = '90px';
    let U = unitOf(art.id);
    const unit = sel_({ px: 'px', mm: 'mm' }, U.unit); unit.style.cssText = 'width:auto;margin:0';
    const dpi = sel_(DPIS, String(U.dpi)); dpi.style.cssText = 'width:auto;margin:0';
    const conv = el('span', 'hint');
    [w, h].forEach(i => { i.removeAttribute('min'); i.removeAttribute('max'); });
    // 화면 값 ↔ px
    const toPx = v => U.unit === 'mm' ? mm2px(v, U.dpi) : Math.round(v);
    const fromPx = v => U.unit === 'mm' ? px2mm(v, U.dpi) : v;
    let pxW = art.width, pxH = art.height;
    const show = () => {
      w.value = fromPx(pxW); h.value = fromPx(pxH);
      dpi.style.display = U.unit === 'mm' ? '' : 'none';
      conv.textContent = U.unit === 'mm' ? '= ' + pxW + '×' + pxH + ' px' : '= ' + px2mm(pxW, 150) + '×' + px2mm(pxH, 150) + ' mm (150dpi 인쇄)';
    };
    // 화면 숫자를 실제로 바꿨을 때만 px 를 다시 셈 (mm 반올림으로 1px 씩 바뀌지 않게)
    const read = () => { const a = parseFloat(w.value), b = parseFloat(h.value); if (a > 0 && a !== fromPx(pxW)) pxW = toPx(a); if (b > 0 && b !== fromPx(pxH)) pxH = toPx(b); show(); };
    w.onchange = read; h.onchange = read;
    unit.onchange = () => { U = { unit: unit.value, dpi: parseInt(dpi.value, 10) }; show(); };
    dpi.onchange = () => { U = { unit: unit.value, dpi: parseInt(dpi.value, 10) }; if (U.unit === 'mm') read(); };
    wh.style.flexWrap = 'wrap';
    wh.append(w, el('span', '', '×'), h, unit, dpi, conv); det.append(wh);
    show();
    size.onchange = () => { if (size.value !== 'custom') { const [a, b] = size.value.split('x'); pxW = +a; pxH = +b; show(); } };
    const bgc = field(det, art.kind === 'slides' ? '배경색 (공통 배경 — 장마다 따로 하려면 슬라이드 줄 아래 「이 장 배경」)' : '배경색', el('input')); bgc.type = 'color'; bgc.value = art.bg_color;
    const pre = field(det, '배경 꾸밈 (배경 그림을 올리면 그림이 먼저)', sel_(GA().PRESETS, art.bg_preset));
    const bgRow = el('div'); bgRow.style.marginTop = '6px';
    const file = el('input'); file.type = 'file'; file.accept = 'image/png,image/jpeg,image/webp'; file.style.display = 'none';
    file.onchange = async () => { const f = file.files[0]; file.value = ''; if (f) await uploadBg(f); };
    bgRow.append(btn('🖼 배경 그림 올리기', 'btn-sub', () => file.click()), file);
    // AI 로 배경 그림 만들기
    const aiBgBox = el('div'); aiBgBox.style.cssText = 'display:none;border:2px dashed #9c36b5;border-radius:10px;padding:8px;margin-top:6px';
    bgRow.append(btn('🎨 AI로 배경 만들기', 'btn-sub', () => { aiBgBox.style.display = aiBgBox.style.display === 'none' ? '' : 'none'; }));
    const desc = el('input'); desc.maxLength = 300; desc.style.cssText = 'width:100%;box-sizing:border-box;padding:8px'; desc.placeholder = '어떤 배경? 예: 눈 내리는 마을 위 커다란 크리스마스 트리, 밤하늘';
    desc.value = /트리|크리스마스/.test(art.title) ? '눈 내리는 밤, 가운데 커다란 크리스마스 트리' : '';
    const prev = el('div'); prev.style.marginTop = '6px';
    const gen = async () => {
      if (!desc.value.trim()) { say('어떤 배경인지 적어 주세요', 'err'); return; }
      read(); const W0 = pxW, H0 = pxH;
      prev.innerHTML = ''; prev.append(el('p', 'hint', '🎨 배경 그림을 만드는 중... (20초~1분)'));
      try {
        const d = await act('ai_bg', { id: art.id, prompt: desc.value.trim(), width: W0 || art.width, height: H0 || art.height });
        prev.innerHTML = '';
        const im = el('img'); im.src = d.image; im.alt = 'AI가 만든 배경'; im.style.cssText = 'max-width:100%;max-height:320px;border-radius:8px;display:block';
        prev.append(im, btn('✅ 이 배경 쓰기', 'btn-main', async () => {
          const blob = await (await fetch(d.image)).blob();
          await uploadBg(blob);
        }), btn('🔄 다시 만들기', 'btn-sub', gen));
        prev.append(el('p', 'hint', '단체 그림 비율에 맞게 가운데를 잘라 써요.'));
      } catch (e) { prev.innerHTML = ''; say('배경 그림을 만들지 못했어요: ' + e.message, 'err'); }
    };
    aiBgBox.append(desc, btn('🎨 만들기', 'btn-main', gen), prev);
    det.append(bgRow, aiBgBox);
    if (art.bg_url) bgRow.append(btn('배경 그림 지우기', 'btn-sub', async () => { try { const d = await act('bg', { id: art.id, image: null }); art.bg_url = d.bg_url; say('지웠어요 ✓', 'ok'); drawEditor(); } catch (e) { say(e.message, 'err'); } }));
    const lay = field(det, '배치 틀 (보낸 그림이 들어갈 자리)', sel_(GA().LAYOUTS, art.layout));
    const isz = field(det, '그림 크기 (자유 배치·새 그림)', el('input')); isz.type = 'range'; isz.min = '0.04'; isz.max = '0.3'; isz.step = '0.01'; isz.value = art.item_size;
    const frm = field(det, '기본 테두리 모양', sel_(GA().FRAMES, art.frame));
    const fc = field(det, '테두리 색', el('input')); fc.type = 'color'; fc.value = art.frame_color;
    const nmL = el('label', 'consent'); nmL.style.marginTop = '10px'; const nm = el('input'); nm.type = 'checkbox'; nm.checked = art.show_names;
    nmL.append(nm, el('span', '', '그림 밑에 닉네임 보이기 (회원만, 비회원은 이름 없음)')); det.append(nmL);
    const collect = () => {
      read();
      const W = pxW, Hh = pxH;
      if (!(W >= 320 && W <= 10000 && Hh >= 320 && Hh <= 10000)) {
        throw new Error(U.unit === 'mm' ? '크기는 ' + U.dpi + 'dpi 에서 ' + Math.ceil(320 / U.dpi * 25.4) + '~' + Math.floor(10000 / U.dpi * 25.4) + 'mm 사이로 넣어 주세요 (더 크게 하려면 dpi를 낮춰요)' : '크기는 320~10000px 사이로 넣어 주세요');
      }
      setUnit(art.id, U);
      const body = { id: art.id, title: title.value.trim() || art.title, kind: kind.value, width: W, height: Hh, bg_color: bgc.value, bg_preset: pre.value,
        layout: lay.value, item_size: parseFloat(isz.value), frame: frm.value, frame_color: fc.value, show_names: nm.checked };
      if (lay.value !== art.layout || W !== art.width || Hh !== art.height) {
        body.slots = GA().slotsFor(lay.value, W, Hh);
      }
      if (kind.value === 'single') { body.slide_count = 1; body.pick = false; }
      else {
        const lines = ttl.value.split('\n').map(t => t.trim()).slice(0, 50);
        while (lines.length && !lines[lines.length - 1]) lines.pop();
        body.pick = pk.checked;
        // 장 제목 칸을 고쳤을 때만 보냄 (슬라이드 줄에서 고친 제목을 덮어쓰지 않게)
        if (ttl.value !== pgTtlInit || pk.checked) body.slide_titles = ttl.value !== pgTtlInit ? lines : (art.slide_titles || []);
        const ttlChanged = ttl.value !== pgTtlInit;
        if (pk.checked) {
          // 제목 칸을 고쳤거나 롤링페이퍼를 새로 켰을 때만 장 수 = 줄 수 (＋ 슬라이드로 늘린 장을 줄이지 않게)
          if (ttlChanged || !art.pick) {
            if (!lines.length) throw new Error('롤링페이퍼는 장 제목을 한 줄 이상 적어 주세요 (한 줄 = 한 장)');
            body.slide_count = lines.length;
          }
        } else if (lines.length > (art.slide_count || 1)) body.slide_count = lines.length;
      }
      return body;
    };
    const saveRow = el('div'); saveRow.style.marginTop = '12px';
    saveRow.append(btn('설정 저장', 'btn-main', async () => {
      try { const b = collect(); await act('update', b); say('저장했어요 ✓', 'ok'); open(art.id); } catch (e) { say(e.message, 'err'); }
    }));
    saveRow.append(btn('저장하고 이 배치 틀로 모두 다시 배치', 'btn-sub', async () => {
      if (!confirm('지금 보낸 그림을 모두 배치 틀 자리에 보낸 순서대로 다시 놓을까요?\n손으로 옮긴 위치·크기는 없어져요.')) return;
      try { const b = collect(); b.slots = GA().slotsFor(b.layout, b.width, b.height); await act('update', b); await act('relayout', { id: art.id }); say('다시 배치했어요 ✓', 'ok'); open(art.id); } catch (e) { say(e.message, 'err'); }
    }));
    det.append(saveRow);
    view.append(det);

    // 슬라이드 줄
    slideBar = el('div'); slideBar.style.cssText = 'display:flex;gap:4px;flex-wrap:wrap;align-items:center;margin:8px 0'; view.append(slideBar);
    slideBgBox = el('div'); slideBgBox.style.cssText = 'max-width:936px'; view.append(slideBgBox); slideBgFor = -1;
    countLine = el('p', 'hint'); view.append(countLine);
    // 승인 대기
    pendBox = el('div'); pendBox.style.cssText = 'margin:8px 0;max-width:936px'; view.append(pendBox);
    // AI 자동 꾸미기
    aiBox = el('div'); aiBox.style.cssText = 'border:2px solid #9c36b5;border-radius:10px;padding:8px 12px;margin:8px 0;max-width:936px';
    view.append(aiBox); drawAiBox();
    // 무대
    stageHost = el('div'); stageHost.style.cssText = 'max-width:960px;border:3px solid #fbea1a;border-radius:10px;overflow:hidden;position:relative';
    view.append(stageHost);
    // 편집 화면도 그림 전체가 한 화면에 들어오게
    stageHost.style.maxWidth = 'min(960px, calc((100vh - 140px) * ' + (art.width / art.height).toFixed(4) + '))';
    stage = GA().buildStage(stageHost);
    stage.root.addEventListener('pointerdown', onDown);
    // 앞뒤 장 넘기기 (무대 양옆 ◀ ▶, 아래 쪽수)
    const navBtn = (t, side) => { const b = el('button', '', t); b.type = 'button'; b.title = side === 'left' ? '앞 장 (←)' : '뒤 장 (→)';
      b.style.cssText = 'position:absolute;top:50%;' + side + ':6px;transform:translateY(-50%);z-index:5;width:44px;height:64px;border:0;border-radius:10px;background:rgba(0,0,0,.45);color:#fff;font-size:24px;cursor:pointer;padding:0';
      b.onpointerdown = e => e.stopPropagation(); return b; };
    navPrev = navBtn('◀', 'left'); navNext = navBtn('▶', 'right');
    navPrev.onclick = () => goSlide(slide - 1); navNext.onclick = () => goSlide(slide + 1);
    navLbl = el('div'); navLbl.style.cssText = 'position:absolute;left:50%;bottom:6px;transform:translateX(-50%);z-index:5;background:rgba(0,0,0,.55);color:#fff;border-radius:99px;padding:3px 12px;font-size:14px;pointer-events:none;white-space:nowrap;max-width:80%;overflow:hidden;text-overflow:ellipsis';
    stageHost.append(navPrev, navNext, navLbl);
    // 고른 그림 도구
    selBar = el('div'); selBar.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:8px 0;min-height:44px'; view.append(selBar);
    view.append(el('p', 'hint', '그림을 끌어서 옮기고, 고른 그림의 노란 점을 끌어서 크기를 바꿔요. Delete 키로 지울 수 있어요. 바꾼 것은 저절로 저장돼요. 새로 들어온 그림은 10초마다 보여요.'));
    // 내보내기
    const ex = el('div'); ex.style.cssText = 'border:2px solid #3a2a3a;border-radius:10px;padding:8px 12px;margin:12px 0';
    ex.append(el('b', '', '⬇ 내려받기'));
    const sec = el('input'); sec.type = 'number'; sec.min = '1'; sec.max = '20'; sec.value = '3'; sec.style.width = '60px';
    const exRow = el('div'); exRow.style.marginTop = '6px';
    exRow.append(
      btn('🖼 이미지 (지금 장)', 'btn-sub', () => exportPng(false)),
      btn('🖼 이미지 (모든 장)', 'btn-sub', () => exportPng(true)),
      btn('📄 PDF', 'btn-sub', exportPdf),
      btn('🎬 MP4 영상', 'btn-sub', () => exportVideo(parseFloat(sec.value) || 3)));
    const secL = el('span', 'hint', ' 영상: 한 장에 '); secL.append(sec, document.createTextNode(' 초'));
    ex.append(exRow, secL);
    view.append(ex);
    redraw();
  }

  // ── AI 자동 꾸미기 ──
  function drawAiBox() {
    aiBox.innerHTML = '';
    const t = el('b', '', '🤖 AI 자동 꾸미기'); aiBox.append(t);
    if (aiPreview) {
      aiBox.append(el('p', 'hint', 'AI가 정한 모습을 미리 보는 중이에요. 마음에 들면 적용, 아니면 되돌리기를 눌러요. (다시 누르면 다른 결과가 나와요)'));
      aiBox.append(btn('✅ 적용', 'btn-main', aiApply), btn('↩ 되돌리기', 'btn-sub', aiUndo), btn('🔄 다시 꾸미기', 'btn-sub', aiRun));
      return;
    }
    aiBox.append(el('p', 'hint', '보낸 그림과 배경을 AI가 보고 위치·크기·기울기·그림마다 테두리 모양·테두리 색' + (art.bg_url ? '' : '·배경') + '을 정해요. 먼저 미리 보여 주고, 적용을 눌러야 바뀌어요.' + (art.kind === 'slides' ? ' 지금 보고 있는 장만 꾸며요.' : '')));
    const hint = el('input'); hint.style.cssText = 'width:100%;box-sizing:border-box;padding:8px'; hint.placeholder = '바라는 점 (없어도 돼요) 예: 위로 갈수록 작게, 가운데를 하트 모양으로'; hint.maxLength = 200; hint.value = aiHint;
    hint.oninput = () => { aiHint = hint.value; };
    aiBox.append(hint);
    if (!art.bg_url) {
      const l = el('label', 'consent'); const c = el('input'); c.type = 'checkbox'; c.checked = aiBg; c.onchange = () => { aiBg = c.checked; };
      l.append(c, el('span', '', '배경 꾸밈·배경색도 AI가 고르기')); aiBox.append(l);
    }
    aiBox.append(btn('🤖 AI로 꾸미기', 'btn-main', aiRun));
  }
  const jpeg = (c, q) => c.toDataURL('image/jpeg', q || 0.82);
  function bgCanvas(a, bgImg, long) {
    const sc = long / Math.max(a.width, a.height);
    const c = document.createElement('canvas'); c.width = Math.round(a.width * sc); c.height = Math.round(a.height * sc);
    const x = c.getContext('2d'); x.setTransform(sc, 0, 0, sc, 0, 0); GA().paintBackground(x, a, bgImg); return c;
  }
  // 번호 붙인 그림 모음
  function contactSheet(list, images) {
    const n = list.length, cols = Math.ceil(Math.sqrt(n * 1.4)), rows = Math.ceil(n / cols), cell = n > 80 ? 84 : 112;
    const c = document.createElement('canvas'); c.width = cols * cell; c.height = rows * cell;
    const x = c.getContext('2d'); x.fillStyle = '#ddd'; x.fillRect(0, 0, c.width, c.height);
    list.forEach((it, i) => {
      const cx = (i % cols) * cell, cy = Math.floor(i / cols) * cell, pad = 4, box = cell - pad * 2;
      x.fillStyle = '#fff'; x.fillRect(cx + pad, cy + pad, box, box);
      const im = images[it.url];
      if (im) { const ar = im.naturalWidth / im.naturalHeight, w = ar >= 1 ? box - 6 : (box - 6) * ar, h = ar >= 1 ? (box - 6) / ar : box - 6; x.drawImage(im, cx + cell / 2 - w / 2, cy + cell / 2 - h / 2, w, h); }
      const fs = Math.round(cell * 0.2); x.font = '800 ' + fs + 'px system-ui,sans-serif'; x.textBaseline = 'top';
      x.fillStyle = '#000'; x.fillRect(cx + pad, cy + pad, x.measureText(String(i + 1)).width + 8, fs + 4);
      x.fillStyle = '#ffd43b'; x.fillText(String(i + 1), cx + pad + 4, cy + pad + 2);
    });
    return c;
  }
  // 겹침·밖으로 나감 바로잡기 (원으로 보고 밀어내기)
  function relax(list, a) {
    const W = a.width, H = a.height;
    const P = list.map(p => ({ p, x: p.x * W, y: p.y * H, r: p.s * W / 2 }));
    for (let iter = 0; iter < 80; iter++) {
      let moved = false;
      for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
        const A = P[i], B = P[j]; let dx = B.x - A.x, dy = B.y - A.y; let d = Math.hypot(dx, dy);
        const need = (A.r + B.r) * 0.96;
        if (d < need) { if (d < 0.01) { dx = 1; dy = 0; d = 1; } const push = (need - d) / 2; A.x -= dx / d * push; A.y -= dy / d * push; B.x += dx / d * push; B.y += dy / d * push; moved = true; }
      }
      for (const q of P) { q.x = Math.max(q.r, Math.min(W - q.r, q.x)); q.y = Math.max(q.r, Math.min(H - q.r, q.y)); }
      if (!moved) break;
      if (iter === 60) P.forEach(q => { q.r *= 0.95; });   // 너무 빽빽하면 조금 줄임
    }
    P.forEach(q => { q.p.x = +(q.x / W).toFixed(4); q.p.y = +(q.y / H).toFixed(4); q.p.s = +((q.r * 2) / W).toFixed(4); });
  }
  async function aiRun() {
    await flush();
    const base = aiPreview || { art: { ...art }, items: items.map(i => ({ ...i })) };
    const a = base.art;
    const list = (art.kind === 'slides' ? base.items : base.items.map(it => ({ ...it, slide: 0 }))).filter(it => (it.slide || 0) === slide);
    if (!list.length) { say('이 장에 꾸밀 그림이 없어요', 'err'); return; }
    if (list.length > 200) { say('한 번에 200장까지 꾸밀 수 있어요. 슬라이드로 나눠 주세요', 'err'); return; }
    const btns = aiBox.querySelectorAll('button'); btns.forEach(b => b.disabled = true);
    try {
      say('🤖 AI가 그림 ' + list.length + '장을 보고 꾸미는 중... (30초~1분)', '');
      const as = await GA().loadAll(a, list);
      const body = { id: a.id, width: a.width, height: a.height, hint: aiHint, sheet: jpeg(contactSheet(list, as.images), 0.85),
        items: list.map(it => ({ item_id: it.id, ar: it.ar || 1 })) };
      const sa = GA().slideArt(a, slide);
      if (sa.own_bg) body.bg = jpeg(bgCanvas(sa, sa.bg_url ? as.images[sa.bg_url] : null, 768));
      else if (!a.bg_url && aiBg) body.bgs = Object.keys(GA().PRESETS).map(k => ({ key: k, image: jpeg(bgCanvas({ ...a, bg_preset: k }, null, 512)) }));
      else body.bg = jpeg(bgCanvas(a, as.bgImg, 768));
      const d = await act('ai_layout', body);
      if (!aiPreview) aiPreview = base;
      const design = { ...d.design };
      if (sa.own_bg) { delete design.bg_preset; delete design.bg_color; }   // 이 장 배경은 그대로 (공통 배경을 바꾸지 않게)
      art = { ...base.art, ...design };
      const map = new Map(d.placements.map(p => [p.item_id, p]));
      const placed = [];
      items = base.items.map(it => { const p = map.get(it.id); if (!p) return { ...it }; const n = { ...it, x: p.x, y: p.y, s: p.s, rot: p.rot, frame: p.frame, slide }; placed.push(n); return n; });
      relax(placed, art);
      sel = null; redraw(); drawAiBox();
      say('🤖 AI가 꾸몄어요. 미리 보고 적용을 눌러 주세요' + (d.missing ? ' (' + d.missing + '장은 그대로)' : ''), 'ok');
    } catch (e) { say('AI 꾸미기 실패: ' + e.message, 'err'); btns.forEach(b => b.disabled = false); }
  }
  async function aiApply() {
    if (!aiPreview) return;
    const before = aiPreview.art, f = { id: art.id };
    for (const k of ['bg_preset', 'bg_color', 'frame', 'frame_color']) if (art[k] !== before[k]) f[k] = art[k];
    const old = new Map(aiPreview.items.map(i => [i.id, i]));
    const ch = items.filter(i => { const o = old.get(i.id); return o && (o.x !== i.x || o.y !== i.y || o.s !== i.s || o.rot !== i.rot || o.frame !== i.frame || o.slide !== i.slide); })
      .map(i => ({ item_id: i.id, x: i.x, y: i.y, s: i.s, rot: i.rot || 0, frame: i.frame || null, slide: i.slide || 0 }));
    try {
      if (Object.keys(f).length > 1) await act('update', f);
      if (ch.length) await act('items', { id: art.id, items: ch });
      aiPreview = null; say('적용했어요 ✓', 'ok'); open(art.id);
    } catch (e) { say('적용하지 못했어요: ' + e.message, 'err'); }
  }
  function aiUndo() {
    if (!aiPreview) return;
    art = aiPreview.art; items = aiPreview.items; aiPreview = null; sel = null;
    redraw(); drawAiBox(); say('되돌렸어요', 'ok');
  }

  function drawHead() {
    headBox.innerHTML = '';
    const h = el('h2', '', (art.active ? '🟢 ' : '⚪ ') + art.title); headBox.append(h);
    const row = el('div');
    row.append(btn(art.active ? '⏹ 끄기 (모든 화면에서 숨김)' : '🟢 켜기 (이 인터넷에서만 보이기)', art.active ? 'btn-sub' : 'btn-main', async () => {
      if (!art.active && arts.some(a => a.active && a.id !== art.id) && !confirm('다른 단체 그림이 켜져 있어요. 그것은 끄고 이것을 켤까요?')) return;
      try { await act('activate', { id: art.id, on: !art.active }); art.active = !art.active; if (art.active) { art.net_here = true; art.net_count = 1; } say(art.active ? '켰어요 ✓ (이 인터넷의 화면에 5초 안에 반영)' : '껐어요 ✓', 'ok'); arts = (await api('/api/group-art?admin=1')).arts || arts; drawHead(); } catch (e) { say(e.message, 'err'); }
    }));
    row.append(btn(art.accepting ? '✋ 그림 받기 멈추기' : '📥 그림 다시 받기', 'btn-sub', async () => {
      try { await act('update', { id: art.id, accepting: !art.accepting }); art.accepting = !art.accepting; say('바꿨어요 ✓', 'ok'); drawHead(); } catch (e) { say(e.message, 'err'); }
    }));
    row.append(btn('👀 미리보기', 'btn-sub', () => openPreview(slide)));
    const a = el('a', 'btn btn-sub', '👀 보기 화면 열기 ↗'); a.href = '/group-art.html'; a.target = '_blank'; a.rel = 'noopener'; a.style.margin = '4px 6px 4px 0';
    row.append(a);
    row.append(btn('🗑 단체 그림 삭제', 'btn-sub', async () => {
      if (!confirm('「' + art.title + '」을 지울까요?\n보낸 그림 ' + items.length + '장도 모두 지워지고 되돌릴 수 없어요.')) return;
      try { stopTimers(); await act('delete', { id: art.id }); say('지웠어요', 'ok'); art = null; drawList(); } catch (e) { say(e.message, 'err'); }
    }));
    headBox.append(row);
    if (art.active) {
      // 켠 곳의 인터넷에서만 보임
      const nb = el('div'); nb.style.cssText = 'margin:6px 0;padding:8px 12px;border-radius:10px;border:2px solid ' + (art.net_here ? '#2f9e44' : '#f08c00');
      nb.append(el('div', '', art.net_here
        ? '📍 이 인터넷에서 보이고 보낼 수 있어요' + (art.net_count > 1 ? ' (모두 ' + art.net_count + '곳)' : '') + '. 다른 곳(다른 학교·집)에서는 안 보여요.'
        : '⚠ 다른 인터넷에서 켜져 있어요. 지금 이 인터넷에서는 보이지 않아요.'));
      nb.append(btn(art.net_here ? '📍 다시 켜서 이 인터넷만' : '📍 이 인터넷으로 옮기기 (다른 곳은 끔)', art.net_here ? 'btn-sub' : 'btn-main', async () => {
        try { await act('activate', { id: art.id, on: true }); art.net_here = true; art.net_count = 1; say('이 인터넷에서만 보이게 했어요 ✓', 'ok'); drawHead(); } catch (e) { say(e.message, 'err'); }
      }));
      nb.append(btn('➕ 이 인터넷도 추가', 'btn-sub', async () => {
        try { const d = await act('net_add', { id: art.id }); art.net_here = true; art.net_count = d.net_count; say('이 인터넷도 추가했어요 ✓ (모두 ' + d.net_count + '곳)', 'ok'); drawHead(); } catch (e) { say(e.message, 'err'); }
      }));
      nb.append(el('div', 'hint', '같은 학교인데 어떤 기기에서 안 보이면, 그 기기(같은 와이파이)에서 관리자로 들어와 「이 인터넷도 추가」를 눌러 주세요.'));
      headBox.append(nb);
    }
    // 그림 승인 방식: 수동(관리자가 ✅ 승인해야 보임) / 자동(보내면 바로 보임)
    const mb = el('div'); mb.style.cssText = 'border:2px solid ' + (art.moderate ? '#fbea1a' : '#40c057') + ';border-radius:10px;padding:8px 12px;margin:8px 0;max-width:936px';
    const mr = el('div'); mr.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;align-items:center';
    mr.append(el('b', '', '🛡 그림 승인:'));
    const setMode = async on => {
      if (on === !!art.moderate) return;
      const waiting = items.filter(i => i.approved === false);
      let alsoApprove = false;
      if (!on) {
        if (!confirm('자동 승인으로 바꿀까요?\n이제부터 보낸 그림이 확인 없이 바로 모두에게 보여요.')) return;
        if (waiting.length) alsoApprove = confirm('승인을 기다리는 그림 ' + waiting.length + '장도 지금 모두 보이게 할까요?\n(취소하면 그 그림들은 그대로 대기예요)');
      }
      try {
        await act('update', { id: art.id, moderate: on }); art.moderate = on;
        say(on ? '수동 승인: 이제 새 그림은 ✅ 승인해야 보여요' : '자동 승인: 이제 새 그림이 바로 보여요', 'ok');
        drawHead();
        if (alsoApprove) { await approve(waiting, true); drawHead(); }
      } catch (e) { say(e.message, 'err'); }
    };
    const manual = btn('✋ 수동 승인', art.moderate ? 'btn-main' : 'btn-sub', () => setMode(true));
    const auto = btn('⚡ 자동 승인', art.moderate ? 'btn-sub' : 'btn-main', () => setMode(false));
    [manual, auto].forEach(b => { b.style.width = 'auto'; b.style.margin = '0'; b.style.padding = '6px 14px'; });
    manual.setAttribute('aria-pressed', String(!!art.moderate)); auto.setAttribute('aria-pressed', String(!art.moderate));
    mr.append(manual, auto); mb.append(mr);
    const waitN = items.filter(i => i.approved === false).length;
    mb.append(el('div', 'hint', art.moderate
      ? '✋ 수동 승인: 보낸 그림은 여기서 ✅ 승인해야 보기 화면에 나와요. 새 그림이 오면 오른쪽 아래 알림창에서 바로 승인·보류·삭제할 수 있어요.' + (waitN ? ' (지금 대기 ' + waitN + '장)' : '')
      : '⚡ 자동 승인: 보낸 그림이 바로 보기 화면에 나와요. 알맞지 않은 그림은 눌러서 🙈 숨기기나 🗑 지우기를 해 주세요.'));
    headBox.append(mb);
    if (!art.active) headBox.append(el('p', 'hint', '꺼져 있어요: 다른 사람은 이 그림을 볼 수 없고 보낼 수도 없어요. 여기서 미리 꾸며 둘 수 있어요.'));
  }

  const slideCount = () => art.kind === 'slides' ? art.slide_count : 1;
  function goSlide(i) {
    const n = slideCount(); if (i < 0 || i >= n || i === slide) return;
    if (aiPreview) { say('AI 미리 보기 중이에요. 먼저 적용이나 되돌리기를 눌러 주세요', 'err'); return; }
    slide = i; sel = null; redraw();
  }
  // ── 미리보기: 보는 사람 화면처럼 (승인된 그림만), 앞뒤로 넘기기 ──
  function openPreview(start) {
    const n = slideCount(); let p = Math.max(0, Math.min(n - 1, start || 0));
    const ov = el('div'); ov.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(10,5,15,.94);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:10px;box-sizing:border-box';
    const host = el('div'); host.style.cssText = 'position:relative;width:min(94vw, calc((100vh - 110px) * ' + (art.width / art.height).toFixed(4) + '));border-radius:8px;overflow:hidden;box-shadow:0 6px 30px rgba(0,0,0,.6)';
    const st = GA().buildStage(host);
    const bar = el('div'); bar.style.cssText = 'display:flex;gap:10px;align-items:center;color:#fff;font-size:17px';
    const mk = (t, fn) => { const b = el('button', '', t); b.type = 'button'; b.onclick = fn; b.style.cssText = 'min-width:52px;height:44px;border:2px solid #fbea1a;border-radius:10px;background:#1a0f1f;color:#fff;font-size:18px;cursor:pointer;padding:0 12px'; return b; };
    const lbl = el('span'); lbl.style.cssText = 'min-width:120px;text-align:center';
    const prev = mk('◀', () => show(p - 1)), next = mk('▶', () => show(p + 1));
    const close = () => { document.removeEventListener('keydown', key, true); ov.remove(); if (p !== slide && p < slideCount()) goSlide(p); };
    if (n > 1) bar.append(prev, lbl, next);
    bar.append(mk('✕ 닫기', close));
    ov.append(host, bar, el('p', '', ''));
    ov.lastChild.style.cssText = 'color:#bbb;font-size:13px;margin:0';
    ov.lastChild.textContent = '보는 사람 화면과 같아요 (승인된 그림만) · ← → 키나 밀어서 넘기기 · Esc 닫기';
    function show(i) {
      if (i < 0 || i >= n) return; p = i;
      const tt = (art.slide_titles || [])[p] || '';
      lbl.textContent = (p + 1) + ' / ' + n + (tt ? ' · ' + tt : '');
      prev.disabled = p === 0; next.disabled = p === n - 1; prev.style.opacity = p ? '1' : '.35'; next.style.opacity = p < n - 1 ? '1' : '.35';
      st.update(art, viewItems().filter(it => it.approved !== false), p);
    }
    function key(e) {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); show(p - 1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); show(p + 1); }
    }
    document.addEventListener('keydown', key, true);
    let sx = null;
    host.addEventListener('pointerdown', e => { sx = e.clientX; });
    host.addEventListener('pointerup', e => { if (sx == null) return; const dx = e.clientX - sx; sx = null; if (Math.abs(dx) > 50) show(p + (dx < 0 ? 1 : -1)); });
    ov.addEventListener('click', e => { if (e.target === ov) close(); });
    document.body.append(ov); show(p);
  }
  const viewItems = () => art.kind === 'slides' ? items : items.map(it => it.slide ? { ...it, slide: 0 } : it);
  function redraw() {
    if (!stage) return;
    const n = slideCount();
    if (slide >= n) slide = n - 1;
    if (navPrev) {
      const many = art.kind === 'slides' && n > 1;
      navPrev.style.display = navNext.style.display = navLbl.style.display = many ? '' : 'none';
      navPrev.style.opacity = slide > 0 ? '1' : '.3'; navNext.style.opacity = slide < n - 1 ? '1' : '.3';
      const tt0 = (art.slide_titles || [])[slide] || '';
      navLbl.textContent = (slide + 1) + ' / ' + n + (tt0 ? ' · ' + tt0 : '');
    }
    slideBar.innerHTML = '';
    if (art.kind === 'slides') slideBar.append(Object.assign(btn('👀 미리보기', 'btn-main', () => openPreview(slide)), { title: '보는 사람 화면처럼 보기 (승인된 그림만)' }));
    if (art.kind === 'slides') {
      for (let i = 0; i < n; i++) {
        const tt = (art.slide_titles || [])[i] || '';
        const b = btn(String(i + 1) + (tt ? ' ' + (tt.length > 8 ? tt.slice(0, 8) + '…' : tt) : ''), i === slide ? 'btn-main' : 'btn-sub', () => { slide = i; sel = null; redraw(); });
        b.title = tt; b.style.width = 'auto'; b.style.minWidth = '44px'; b.style.padding = '6px 10px';
        b.style.margin = '0'; slideBar.append(b);
      }
      const addB = btn('＋ 슬라이드', 'btn-sub', async () => { try { await act('update', { id: art.id, slide_count: n + 1 }); art.slide_count = n + 1; slide = n; redraw(); } catch (e) { say(e.message, 'err'); } });
      addB.style.width = 'auto'; addB.style.padding = '6px 10px'; slideBar.append(addB);
      if (n > 1) {
        const delB = btn('－ 마지막 슬라이드', 'btn-sub', async () => {
          if (!confirm(art.pick ? '마지막 장을 없앨까요? (그림이 있는 장은 없앨 수 없어요)' : '마지막 슬라이드를 없앨까요? 그 장의 그림은 앞 장으로 옮겨져요.')) return;
          try { await act('update', { id: art.id, slide_count: n - 1 }); open(art.id); } catch (e) { say(e.message, 'err'); }
        });
        delB.style.width = 'auto'; delB.style.padding = '6px 10px'; slideBar.append(delB);
      }
    }
    if (art.kind === 'slides') {
      // 이 장 제목 바로 고치기
      const tl = el('input'); tl.maxLength = 40; tl.value = (art.slide_titles || [])[slide] || ''; tl.placeholder = (slide + 1) + '장 제목 (예: 민수에게)';
      tl.style.cssText = 'width:200px;margin:0 0 0 6px;padding:6px';
      const at = slide;
      let tlTimer = null, tlSaved = tl.value;
      const saveTl = async () => {
        clearTimeout(tlTimer);
        const v = tl.value.trim().slice(0, 40);
        if (v === tlSaved) return;
        tlSaved = v;
        const arr = Array.from({ length: Math.max(n, (art.slide_titles || []).length) }, (_, i) => (art.slide_titles || [])[i] || '');
        arr[at] = v;
        try {
          const d = await act('update', { id: art.id, slide_titles: arr });
          art.slide_titles = d.art.slide_titles || arr; say((at + 1) + '장 제목을 바꿨어요 ✓', 'ok');
          if (pgTtl) { pgTtl.value = Array.from({ length: Math.max(art.slide_count || 1, art.slide_titles.length) }, (_, i) => art.slide_titles[i] || '').join('\n').replace(/\n+$/, ''); pgTtlInit = pgTtl.value; }
          // 무대·단추 글자만 새로 (넣는 칸은 그대로)
          stage.update(art, viewItems(), slide).then(markSel);
          const b = slideBar.querySelectorAll('button')[at]; if (b) b.textContent = String(at + 1) + (v ? ' ' + (v.length > 8 ? v.slice(0, 8) + '…' : v) : '');
        } catch (e) { tlSaved = null; say(e.message, 'err'); }
      };
      tl.oninput = () => { clearTimeout(tlTimer); tlTimer = setTimeout(saveTl, 800); };
      tl.onchange = saveTl; tl.onblur = saveTl;
      tl.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); saveTl(); } };
      slideBar.append(tl);
    }
    if (slideBgFor !== slide) drawSlideBg();
    const here = viewItems().filter(it => (it.slide || 0) === slide).length;
    countLine.textContent = '그림 모두 ' + items.length + '장' + (art.kind === 'slides' ? ' · 이 장에 ' + here + '장' : '') + (art.active ? '' : ' · 꺼져 있음');
    stage.update(art, viewItems(), slide).then(markSel);
    drawSelBar(); drawPending();
  }
  function drawPending() {
    if (!pendBox) return;
    pendBox.innerHTML = '';
    const list = items.filter(i => i.approved === false);
    if (!list.length) return;
    const box = el('div'); box.style.cssText = 'border:2px solid #f08c00;border-radius:10px;padding:8px 12px';
    const top = el('div'); top.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap';
    top.append(el('b', '', '⏳ 승인 대기 ' + list.length + '장'), btn('✅ 모두 승인', 'btn-main', () => approve(list, true)));
    box.append(top);
    const grid = el('div'); grid.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin-top:6px';
    list.slice(0, 60).forEach(it => {
      const c = el('div'); c.style.cssText = 'width:96px;text-align:center';
      const im = el('img'); im.src = it.url; im.alt = ''; im.style.cssText = 'width:96px;height:96px;object-fit:contain;background:#fff;border-radius:8px;display:block;cursor:zoom-in';
      im.onclick = () => window.open(it.url, '_blank', 'noopener');
      const nm = el('div', 'hint', it.name || (it.member ? '회원' : '비회원')); nm.style.cssText = 'font-size:11px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis';
      const r = el('div'); r.style.cssText = 'display:flex;gap:4px;justify-content:center';
      const ok = btn('✅', 'btn-main', () => approve([it], true)); const no = btn('🗑', 'btn-sub', () => removeItem(it));
      [ok, no].forEach(b => { b.style.cssText = 'margin:2px 0;padding:4px 10px;min-width:0;width:auto'; });
      ok.title = '승인해서 보이게'; no.title = '지우기';
      r.append(ok, no); c.append(im, nm, r); grid.append(c);
    });
    if (list.length > 60) grid.append(el('span', 'hint', '…그 밖에 ' + (list.length - 60) + '장'));
    box.append(grid); pendBox.append(box);
  }
  async function approve(list, on) {
    if (aiPreview) { say('AI 미리 보기 중이에요. 먼저 적용이나 되돌리기를 눌러 주세요', 'err'); return; }
    try {
      // 화면에서 본 파일(path)과 함께 보냄: 그 사이 다시 보낸 그림은 승인되지 않음
      const d = await act('approve', { id: art.id, approved: on, items: list.map(i => ({ item_id: i.id, path: i.path })) });
      if (on && d.changed) {
        say('그 사이 ' + d.changed + '장이 새 그림으로 바뀌어 승인하지 않았어요. 다시 확인해 주세요', 'err');
        open(art.id); return;
      }
      list.forEach(i => { i.approved = on; });
      redraw(); say(on ? '승인했어요 ✓ (보기 화면에 나와요)' : '숨겼어요 (승인 대기로)', 'ok');
    } catch (e) { say(e.message, 'err'); }
  }


  function markSel() {
    // 장 제목: 고르면 점선·크기 점, 관리자 화면에서만 누를 수 있게
    const tt = stage.title;
    if (tt) {
      tt.style.pointerEvents = 'auto'; tt.style.cursor = 'move'; tt.style.overflow = 'visible';
      tt.style.outline = sel === 'title' ? '3px dashed #fbea1a' : ''; tt.style.outlineOffset = '3px';
      let th = tt.querySelector('.ga-thandle');
      if (!th) { th = el('div', 'ga-thandle'); th.style.cssText = 'position:absolute;right:-9px;bottom:-9px;width:18px;height:18px;border-radius:50%;background:#fbea1a;border:2px solid #000;cursor:nwse-resize;touch-action:none'; tt.append(th); }
      th.style.display = sel === 'title' ? '' : 'none';
    }
    for (const [id, n] of stage.nodes) {
      const on = id === sel;
      n.style.outline = on ? '3px dashed #fbea1a' : '';
      n.style.outlineOffset = '2px';
      n.style.cursor = 'move';
      const it0 = items.find(i => i.id === id), pend = it0 && it0.approved === false;
      n.style.opacity = pend ? '0.55' : '';
      let bd = n.querySelector('.ga-pend');
      if (pend && !bd) { bd = el('div', 'ga-pend', '⏳ 대기'); bd.style.cssText = 'position:absolute;left:50%;top:-6px;transform:translateX(-50%);background:#f08c00;color:#000;font:800 11px system-ui;padding:1px 6px;border-radius:8px;white-space:nowrap;z-index:4;pointer-events:none'; n.append(bd); }
      else if (!pend && bd) bd.remove();
      let hd = n.querySelector('.ga-handle');
      if (on && !hd) {
        hd = el('div', 'ga-handle'); hd.title = '끌어서 크기 바꾸기';
        hd.style.cssText = 'position:absolute;right:-12px;bottom:-12px;width:24px;height:24px;border-radius:50%;background:#fbea1a;border:3px solid #000;cursor:nwse-resize;z-index:5;touch-action:none';
        n.append(hd);
      } else if (!on && hd) hd.remove();
    }
  }

  function drawSelBar() {
    selBar.innerHTML = '';
    const it = items.find(i => i.id === sel);
    if (sel === 'title') { drawTitleBar(); return; }
    if (!it) { selBar.append(el('span', 'hint', '그림을 누르면 여기서 테두리·순서·지우기를 할 수 있어요.' + (art.kind === 'slides' ? ' 장 제목을 누르면 글씨체·크기·위치를 바꿔요.' : ''))); return; }
    selBar.append(el('b', '', '고른 그림' + (it.name ? ' (' + it.name + ')' : '') + ':'));
    const f = sel_({ '': '기본 테두리', ...GA().FRAMES }, it.frame || '');
    f.style.cssText = 'width:auto;margin:0';
    f.onchange = () => change(it, { frame: f.value || null });
    selBar.append(f);
    // 이 그림만 테두리 색 (보낸 사람이 고른 색일 수도). 「기본 색」은 단체 그림 설정의 색
    const fc = el('input'); fc.type = 'color'; fc.value = it.frame_color || art.frame_color || '#ffffff'; fc.title = '이 그림 테두리 색'; fc.style.cssText = 'width:44px;height:34px;margin:0;padding:0';
    fc.onchange = () => change(it, { frame_color: fc.value });
    selBar.append(fc);
    if (it.frame_color) selBar.append(btn('기본 색', 'btn-sub', () => change(it, { frame_color: null })));
    selBar.append(btn('＋ 크게', 'btn-sub', () => change(it, { s: Math.min(1.5, +(it.s * 1.15).toFixed(4)) })));
    selBar.append(btn('－ 작게', 'btn-sub', () => change(it, { s: Math.max(0.02, +(it.s / 1.15).toFixed(4)) })));
    selBar.append(btn('⬆ 앞으로', 'btn-sub', () => change(it, { z: Math.max(...items.map(i => i.z)) + 1 })));
    selBar.append(btn('⬇ 뒤로', 'btn-sub', () => change(it, { z: Math.min(...items.map(i => i.z)) - 1 })));
    if (art.kind === 'slides' && slideCount() > 1) {
      const opts = {}; for (let i = 0; i < slideCount(); i++) opts[i] = (i + 1) + '번 장으로';
      const mv = sel_(opts, String(it.slide || 0)); mv.style.cssText = 'width:auto;margin:0';
      mv.onchange = () => { change(it, { slide: parseInt(mv.value, 10) }); sel = null; redraw(); };
      selBar.append(mv);
    }
    selBar.append(it.approved === false ? btn('✅ 승인', 'btn-main', () => approve([it], true)) : btn('🙈 숨기기', 'btn-sub', () => approve([it], false)));
    selBar.append(btn('🗑 지우기', 'btn-sub', () => removeItem(it)));
  }

  function change(it, f) {
    Object.assign(it, f);
    dirty.set(it.id, { ...(dirty.get(it.id) || {}), ...f, item_id: it.id });
    if ('x' in f || 'y' in f || 'slide' in f) it.slot = null;
    stage.update(art, viewItems(), slide).then(markSel);
    if ('frame' in f || 'frame_color' in f || 'slide' in f) drawSelBar();
    clearTimeout(saveTimer); saveTimer = setTimeout(flush, 600);
  }
  async function flush() {
    clearTimeout(saveTimer);
    if (!dirty.size || !art) return;
    const list = [...dirty.values()]; dirty.clear();
    try { await act('items', { id: art.id, items: list }); }
    catch (e) { say('저장하지 못했어요: ' + e.message, 'err'); list.forEach(x => dirty.set(x.item_id, x)); }
  }
  async function removeItem(it) {
    if (!confirm('이 그림을 단체 그림에서 지울까요? 되돌릴 수 없어요.')) return;
    try { await act('item_delete', { id: art.id, item_id: it.id }); items = items.filter(i => i.id !== it.id); dirty.delete(it.id); sel = null; redraw(); say('지웠어요', 'ok'); }
    catch (e) { say(e.message, 'err'); }
  }
  document.addEventListener('keydown', e => {
    if (!art || !view || !document.body.contains(view)) return;
    const typing = /INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '');
    if (!sel && !typing && art.kind === 'slides' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const r = stageHost && stageHost.getBoundingClientRect();
      if (r && r.bottom > 0 && r.top < innerHeight) { e.preventDefault(); goSlide(slide + (e.key === 'ArrowLeft' ? -1 : 1)); }
      return;
    }
    if (!sel) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && !/INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '')) {
      const it = items.find(i => i.id === sel); if (it) { e.preventDefault(); removeItem(it); }
    }
  });

  // 끌기: 옮기기·크기
  function onDown(e) {
    if (aiPreview) { say('AI 미리 보기 중이에요. 먼저 적용이나 되돌리기를 눌러 주세요', 'err'); return; }
    if (e.target.closest('.ga-title')) { titleDown(e); return; }
    const node = e.target.closest('.ga-item');
    if (!node) { if (sel) { sel = null; markSel(); drawSelBar(); } return; }
    const it = items.find(i => String(i.id) === node.dataset.id); if (!it) return;
    e.preventDefault();
    const resize = e.target.classList.contains('ga-handle');
    if (sel !== it.id) { sel = it.id; markSel(); drawSelBar(); }
    const rect = stage.root.getBoundingClientRect();
    const sx = e.clientX, sy = e.clientY, ox = it.x, oy = it.y, os = it.s;
    dragging = true;
    const move = ev => {
      const dx = (ev.clientX - sx) / rect.width, dy = (ev.clientY - sy) / rect.height;
      if (resize) {
        const d = ((ev.clientX - sx) + (ev.clientY - sy)) / rect.width;
        Object.assign(it, { s: Math.max(0.02, Math.min(1.5, +(os + d).toFixed(4))) });
      } else Object.assign(it, { x: Math.max(-0.2, Math.min(1.2, +(ox + dx).toFixed(4))), y: Math.max(-0.2, Math.min(1.2, +(oy + dy).toFixed(4))) });
      stage.update(art, viewItems(), slide);
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      dragging = false;
      if (it.x !== ox || it.y !== oy || it.s !== os) change(it, resize ? { s: it.s } : { x: it.x, y: it.y });
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  }

  // ── 슬라이드 제목 꾸미기 (모든 장 같은 모양): 끌어서 옮기기, 오른쪽 아래 점으로 크기 ──
  let tsTimer = null;
  function titleStyleNow() { const t = GA().titleStyle(art); return { x: t.x, y: t.y, s: t.s, font: t.font, color: t.color, bg: t.bg }; }
  function setTitleStyle(patch, now) {
    art.title_style = { ...titleStyleNow(), ...patch };
    stage.update(art, viewItems(), slide).then(markSel);
    clearTimeout(tsTimer);
    const save = async () => { try { await act('update', { id: art.id, title_style: art.title_style }); say('제목 모양을 저장했어요 ✓', 'ok'); } catch (e) { say(e.message, 'err'); } };
    if (now) save(); else tsTimer = setTimeout(save, 700);
  }
  function titleDown(e) {
    e.preventDefault();
    if (sel !== 'title') { sel = 'title'; markSel(); drawSelBar(); }
    const resize = e.target.classList.contains('ga-thandle');
    const rect = stage.root.getBoundingClientRect();
    const t0 = titleStyleNow(), sx = e.clientX, sy = e.clientY;
    let cur = t0;
    dragging = true;
    const move = ev => {
      if (resize) {
        const d = ((ev.clientX - sx) + (ev.clientY - sy)) / rect.height;
        cur = { ...t0, s: Math.max(0.01, Math.min(0.3, +(t0.s + d * 0.5).toFixed(4))) };
      } else cur = { ...t0, x: Math.max(0, Math.min(1, +(t0.x + (ev.clientX - sx) / rect.width).toFixed(4))), y: Math.max(0, Math.min(1, +(t0.y + (ev.clientY - sy) / rect.height).toFixed(4))) };
      art.title_style = cur; stage.update(art, viewItems(), slide);
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      dragging = false;
      if (cur !== t0) setTitleStyle(cur, true);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  }
  function drawTitleBar() {
    const t = titleStyleNow();
    selBar.append(el('b', '', '장 제목 (모든 장 같은 모양):'));
    const fo = sel_(Object.fromEntries(Object.entries(GA().TITLE_FONTS).map(([k, v]) => [k, v.name])), t.font); fo.style.cssText = 'width:auto;margin:0';
    fo.onchange = () => setTitleStyle({ font: fo.value }, true);
    const co = el('input'); co.type = 'color'; co.value = t.color; co.title = '글자 색'; co.style.cssText = 'width:44px;height:34px;margin:0;padding:0';
    co.oninput = () => setTitleStyle({ color: co.value });
    const bg = sel_(GA().TITLE_BGS, t.bg); bg.style.cssText = 'width:auto;margin:0';
    bg.onchange = () => { const p = { bg: bg.value }; if (bg.value !== 'white' && t.color === '#222222') p.color = '#ffffff'; if (bg.value === 'white' && t.color === '#ffffff') p.color = '#222222'; setTitleStyle(p, true); drawSelBar(); };
    selBar.append(fo, co, bg,
      btn('＋ 크게', 'btn-sub', () => setTitleStyle({ s: Math.min(0.3, +(titleStyleNow().s * 1.15).toFixed(4)) })),
      btn('－ 작게', 'btn-sub', () => setTitleStyle({ s: Math.max(0.01, +(titleStyleNow().s / 1.15).toFixed(4)) })),
      btn('↔ 가운데로', 'btn-sub', () => setTitleStyle({ x: 0.5 }, true)),
      btn('↺ 처음 모양', 'btn-sub', async () => { art.title_style = {}; stage.update(art, viewItems(), slide).then(markSel); try { await act('update', { id: art.id, title_style: {} }); say('처음 모양으로 ✓', 'ok'); } catch (e) { say(e.message, 'err'); } drawSelBar(); }));
    selBar.append(el('span', 'hint', '제목을 끌어서 옮기고, 오른쪽 아래 노란 점을 끌어 크기를 바꿔요. 제목 글자는 위 슬라이드 줄에서 고쳐요.'));
  }

  // 배경 그림 올리기: 긴 변은 단체 그림 크기에 맞춰(2400~5000px), 6MB 아래로 줄여서
  async function shrinkBg(f) {
    const im = await createImageBitmap(f);
    const sc = Math.min(1, Math.min(5000, Math.max(2400, art.width, art.height)) / Math.max(im.width, im.height));
    const c = document.createElement('canvas'); c.width = Math.round(im.width * sc); c.height = Math.round(im.height * sc);
    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    let q = 0.9, url = c.toDataURL('image/jpeg', q);
    while (url.length * 0.75 > 5.8 * 1024 * 1024 && q > 0.4) { q -= 0.15; url = c.toDataURL('image/jpeg', q); }
    return url;
  }
  // ── 이 장 배경 (슬라이드): 공통 배경 / 이 장만 따로 (색·꾸밈·그림 올리기·AI) ──
  async function setSlideBg(body, msg) {
    try {
      const d = await act('slide_bg', { id: art.id, slide, ...body });
      art.slide_bgs = d.slide_bgs; say(msg || '이 장 배경을 바꿨어요 ✓', 'ok'); slideBgFor = -1; redraw();
    } catch (e) { say(e.message, 'err'); }
  }
  function drawSlideBg() {
    slideBgFor = slide;
    slideBgBox.innerHTML = '';
    if (art.kind !== 'slides') return;
    const own = GA().slideArt(art, slide).own_bg, o = (art.slide_bgs || [])[slide] || {};
    const box = el('div'); box.style.cssText = 'border:2px dashed #5c3d6e;border-radius:10px;padding:6px 10px;margin:4px 0;display:flex;gap:6px;flex-wrap:wrap;align-items:center';
    box.append(el('b', '', (slide + 1) + '장 배경:'));
    const mode = sel_({ common: '공통 배경 (설정과 같게)', own: '이 장만 따로' }, own ? 'own' : 'common'); mode.style.cssText = 'width:auto;margin:0';
    mode.onchange = () => setSlideBg(mode.value === 'own' ? { mode: 'own' } : { mode: 'common' }, mode.value === 'own' ? '이 장만 따로 배경을 써요 ✓' : '공통 배경으로 ✓');
    box.append(mode);
    if (own) {
      const co = el('input'); co.type = 'color'; co.value = o.color || '#ffffff'; co.title = '배경색'; co.style.cssText = 'width:44px;height:34px;margin:0;padding:0';
      co.onchange = () => setSlideBg({ mode: 'own', color: co.value });
      const pr = sel_(GA().PRESETS, o.preset || 'none'); pr.style.cssText = 'width:auto;margin:0';
      pr.onchange = () => setSlideBg({ mode: 'own', preset: pr.value });
      const fi = el('input'); fi.type = 'file'; fi.accept = 'image/*'; fi.style.display = 'none';
      fi.onchange = async () => { const f0 = fi.files[0]; if (!f0) return; try { say('올리는 중...', ''); await setSlideBg({ mode: 'own', image: await shrinkBg(f0) }, '이 장 배경 그림을 올렸어요 ✓'); } catch (e) { say(e.message, 'err'); } };
      box.append(co, pr, fi, btn('🖼 그림 올리기', 'btn-sub', () => fi.click()));
      if (o.url) box.append(btn('그림 지우기', 'btn-sub', () => setSlideBg({ mode: 'own', image: null }, '이 장 배경 그림을 지웠어요')));
      // AI 로 이 장 배경
      const ai = el('div'); ai.style.cssText = 'flex-basis:100%;display:flex;gap:6px;flex-wrap:wrap;align-items:center';
      const desc = el('input'); desc.maxLength = 300; desc.placeholder = '🎨 AI로 이 장 배경 만들기: 예) ' + ((art.slide_titles || [])[slide] ? (art.slide_titles[slide] + '을 위한 ') : '') + '꽃이 핀 봄 들판';
      desc.style.cssText = 'flex:1;min-width:220px;margin:0;padding:8px';
      const prev = el('div'); prev.style.cssText = 'flex-basis:100%';
      const gen = async () => {
        if (!desc.value.trim()) { say('어떤 배경인지 적어 주세요', 'err'); return; }
        const at = slide;
        prev.innerHTML = ''; prev.append(el('p', 'hint', '🎨 배경 그림을 만드는 중... (20초~1분)'));
        try {
          const d = await act('ai_bg', { id: art.id, prompt: desc.value.trim(), width: art.width, height: art.height });
          prev.innerHTML = '';
          const im = el('img'); im.src = d.image; im.alt = 'AI가 만든 배경'; im.style.cssText = 'max-width:100%;max-height:240px;border-radius:8px;display:block';
          prev.append(im, btn('✅ ' + (at + 1) + '장 배경으로 쓰기', 'btn-main', async () => {
            if (slide !== at) { say((at + 1) + '장을 보고 있을 때 눌러 주세요', 'err'); return; }
            await setSlideBg({ mode: 'own', image: await shrinkBg(await (await fetch(d.image)).blob()) }, '이 장 배경 그림을 넣었어요 ✓');
          }), btn('🔄 다시 만들기', 'btn-sub', gen));
        } catch (e) { prev.innerHTML = ''; say('배경 그림을 만들지 못했어요: ' + e.message, 'err'); }
      };
      ai.append(desc, btn('🎨 만들기', 'btn-sub', gen), prev);
      box.append(ai);
    }
    slideBgBox.append(box);
  }

  async function uploadBg(f) {
    try {
      const url = await shrinkBg(f);
      say('올리는 중...', '');
      const d = await act('bg', { id: art.id, image: url });
      art.bg_url = d.bg_url; say('배경 그림을 올렸어요 ✓', 'ok'); drawEditor();
    } catch (e) { say('배경 그림을 올리지 못했어요: ' + e.message, 'err'); }
  }

  // ── 내보내기 ──
  function download(blob, name) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  const safeName = () => (art.title || '단체그림').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 40);
  async function assets() { await flush(); say('그림을 불러오는 중...', ''); return GA().loadAll(art, items.filter(i => i.approved !== false)); }
  function slideCanvas(as, s, scale, reveal) {
    const c = document.createElement('canvas'); c.width = Math.round(art.width * scale); c.height = Math.round(art.height * scale);
    const ctx = c.getContext('2d'); ctx.setTransform(scale, 0, 0, scale, 0, 0);
    GA().renderSlide(ctx, art, viewItems().filter(i => i.approved !== false), s, as.images, as.bgImg, reveal);
    return c;
  }
  const toBlob = (c, type, q) => new Promise(r => c.toBlob(r, type, q));
  async function exportPng(all) {
    try {
      const as = await assets();
      const list = all ? [...Array(slideCount()).keys()] : [slide];
      for (const s of list) {
        const blob = await toBlob(slideCanvas(as, s, 1), 'image/png');
        if (!blob) throw new Error(art.width * art.height > 16e6 ? '그림이 너무 커서 이 브라우저에서 만들지 못했어요. PC 크롬에서 하거나 dpi를 낮춰 주세요' : '그림을 만들지 못했어요 (그림 주소 허용 문제일 수 있어요)');
        download(blob, safeName() + (slideCount() > 1 ? '-' + (s + 1) : '') + '.png');
        await new Promise(r => setTimeout(r, 400));
      }
      say('이미지를 내려받았어요 ✓', 'ok');
    } catch (e) { say('이미지를 만들지 못했어요: ' + e.message, 'err'); }
  }
  function loadScript(src) {
    return new Promise((res, rej) => { if (window.jspdf) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('PDF 도구를 불러오지 못했어요')); document.head.append(s); });
  }
  async function exportPdf() {
    try {
      await loadScript(JSPDF);
      const as = await assets();
      const { jsPDF } = window.jspdf;
      const land = art.width >= art.height;
      const u = unitOf(art.id);
      // mm 로 정한 단체 그림은 그 실제 크기(mm)의 PDF, 아니면 px 크기
      const pw = u.unit === 'mm' ? art.width / u.dpi * 25.4 : art.width, ph = u.unit === 'mm' ? art.height / u.dpi * 25.4 : art.height;
      const pdf = u.unit === 'mm'
        ? new jsPDF({ orientation: land ? 'landscape' : 'portrait', unit: 'mm', format: [pw, ph] })
        : new jsPDF({ orientation: land ? 'landscape' : 'portrait', unit: 'px', format: [pw, ph], hotfixes: ['px_scaling'] });
      for (let s = 0; s < slideCount(); s++) {
        if (s) pdf.addPage([pw, ph], land ? 'landscape' : 'portrait');
        const url = slideCanvas(as, s, 1).toDataURL('image/jpeg', 0.92);
        pdf.addImage(url, 'JPEG', 0, 0, pw, ph);
      }
      download(pdf.output('blob'), safeName() + '.pdf');
      say('PDF를 내려받았어요 ✓' + (u.unit === 'mm' ? ' (' + Math.round(pw) + '×' + Math.round(ph) + 'mm)' : ''), 'ok');
    } catch (e) { say('PDF를 만들지 못했어요: ' + e.message, 'err'); }
  }
  async function exportVideo(secPer) {
    if (typeof MediaRecorder === 'undefined') { alert('이 브라우저는 영상 만들기를 지원하지 않아요. 크롬 최신 버전을 써 주세요.'); return; }
    try {
      const as = await assets();
      const sc = Math.min(1, 1920 / Math.max(art.width, art.height));
      const Wv = Math.round(art.width * sc / 2) * 2, Hv = Math.round(art.height * sc / 2) * 2;
      const cv = document.createElement('canvas'); cv.width = Wv; cv.height = Hv;
      const ctx = cv.getContext('2d');
      const n = slideCount();
      const perSlide = viewItems().filter(i => i.approved !== false).reduce((m, it) => { m[it.slide || 0] = (m[it.slide || 0] || 0) + 1; return m; }, {});
      // 장면: 단품 → 그림이 하나씩 나타난 뒤 멈춤 / 슬라이드 → 장마다 secPer 초(앞 1초 동안 그림이 하나씩)
      const plan = [];
      for (let s = 0; s < n; s++) {
        const cnt = perSlide[s] || 0;
        const reveal = n === 1 ? Math.min(cnt * 0.3, 12) : Math.min(1.2, cnt * 0.15);
        plan.push({ s, cnt, reveal, dur: n === 1 ? reveal + Math.max(2, secPer) : Math.max(secPer, reveal + 1) });
      }
      const total = plan.reduce((a, p) => a + p.dur, 0);
      const stream = cv.captureStream(30);
      const mimes = ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
      const mime = mimes.find(m => MediaRecorder.isTypeSupported(m)) || '';
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 6000000 } : { videoBitsPerSecond: 6000000 });
      const chunks = []; rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      const done = new Promise(r => { rec.onstop = r; });
      const frame = t => {
        let acc = 0, p = plan[plan.length - 1], local = p.dur;
        for (const q of plan) { if (t < acc + q.dur) { p = q; local = t - acc; break; } acc += q.dur; }
        const revealN = p.reveal > 0 && local < p.reveal ? (local / p.reveal) * p.cnt : null;
        ctx.setTransform(Wv / art.width, 0, 0, Hv / art.height, 0, 0);
        GA().renderSlide(ctx, art, viewItems().filter(i => i.approved !== false), p.s, as.images, as.bgImg, revealN);
      };
      frame(0);
      rec.start(500);
      const t0 = performance.now();
      await new Promise(resolve => {
        const iv = setInterval(() => {
          const t = (performance.now() - t0) / 1000;
          frame(Math.min(t, total - 0.001));
          say('🎬 영상 만드는 중... ' + Math.min(100, Math.round(t / total * 100)) + '% (이 창을 닫지 마세요)', '');
          if (t >= total) { clearInterval(iv); resolve(); }
        }, 1000 / 30);
      });
      rec.stop(); await done;
      const type = (mime || 'video/webm').split(';')[0];
      download(new Blob(chunks, { type }), safeName() + (type === 'video/mp4' ? '.mp4' : '.webm'));
      say(type === 'video/mp4' ? '영상(MP4)을 내려받았어요 ✓' : '이 브라우저는 MP4를 못 만들어 WebM으로 내려받았어요', 'ok');
    } catch (e) { say('영상을 만들지 못했어요: ' + e.message, 'err'); }
  }

  // ── 새 그림 알림창: 관리자 페이지 어디서든, 켜진 단체 그림에 새 그림이 오면 오른쪽 아래에 띄움 ──
  //  승인 대기 그림: ✅ 승인 / ⏸ 보류(대기에 두고 알림만 닫음) / 🗑 삭제
  //  승인 없이 바로 보이는 설정이면: 👍 확인 / 🗑 삭제
  let wTimer = null, wBusy = false, wBase = null, wPop = null, wList = [], wArt = null;
  const wDone = new Set();   // 처리했거나 보류한 그림 (id|path)
  const wKey = i => i.id + '|' + i.path;
  function watch(hash, status) {
    H = hash || H; if (status && !view) say = status;
    clearInterval(wTimer); wTimer = setInterval(wPoll, 15000); wPoll();
    if (!watch.on) { watch.on = true; document.addEventListener('visibilitychange', () => { if (!document.hidden) wPoll(); }); }
  }
  async function wPoll() {
    if (wBusy || document.hidden || !H) return;
    wBusy = true;
    try {
      const list = (await api('/api/group-art?admin=1')).arts || [];
      const a = list.find(x => x.active);
      if (!a) { wArt = null; wList = []; wDraw(); return; }
      const d = await api('/api/group-art?admin=1&id=' + a.id);
      wArt = d.art;
      if (!wBase || wBase.art !== a.id) wBase = { art: a.id, ids: new Set(d.items.filter(i => i.approved !== false).map(wKey)) };
      // 승인 대기는 모두, 바로 보이는 그림은 알림을 켠 뒤 새로 온 것만
      wList = d.items.filter(i => !wDone.has(wKey(i)) && (i.approved === false || !wBase.ids.has(wKey(i))));
      wDraw();
    } catch (e) { /* 다음에 다시 */ }
    finally { wBusy = false; }
  }
  function wDraw() {
    document.title = document.title.replace(/^\(\d+\) /, '');
    if (!wList.length) { if (wPop) { wPop.remove(); wPop = null; } return; }
    document.title = '(' + wList.length + ') ' + document.title;
    if (!wPop) {
      wPop = el('div'); wPop.id = 'gaNotify';
      wPop.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:60;width:min(380px,calc(100vw - 32px));max-height:70vh;overflow-y:auto;overflow-x:hidden;box-sizing:border-box;background:#1a0a20;color:#fff;border:3px solid #f08c00;border-radius:14px;box-shadow:0 10px 40px rgba(0,0,0,.6);padding:12px;font:14px system-ui,sans-serif';
      document.body.append(wPop);
    }
    wPop.innerHTML = '';
    const pend = wList.filter(i => i.approved === false);
    const top = el('div'); top.style.cssText = 'display:flex;align-items:center;gap:6px;margin-bottom:8px';
    const t = el('b', '', '🎄 새 그림 ' + wList.length + '장'); t.style.cssText = 'flex:1;font-size:16px;color:#fbea1a';
    const x = el('button', '', '✕'); x.type = 'button'; x.title = '알림 닫기 (그림은 그대로)';
    x.style.cssText = 'background:none;border:0;color:#fff;font-size:18px;cursor:pointer';
    x.onclick = () => { wList.forEach(i => wDone.add(wKey(i))); wList = []; wDraw(); };
    top.append(t, x); wPop.append(top);
    if (wArt) wPop.append(el('div', 'hint', wArt.title + (pend.length ? ' · ⏳ 승인 대기 ' + pend.length + '장' : '')));
    if (pend.length > 1) wPop.append(btn('✅ 대기 ' + pend.length + '장 모두 승인', 'btn-main', () => wApprove(pend)));
    wList.slice(0, 12).forEach(it => {
      const row = el('div'); row.style.cssText = 'display:flex;gap:10px;align-items:center;margin-top:8px;padding-top:8px;border-top:1px solid #444';
      const im = el('img'); im.src = it.url; im.alt = ''; im.title = '크게 보기';
      im.style.cssText = 'width:88px;height:88px;object-fit:contain;background:#fff;border-radius:8px;flex:none;cursor:zoom-in';
      im.onclick = () => window.open(it.url, '_blank', 'noopener');
      const right = el('div'); right.style.cssText = 'flex:1;min-width:0';
      right.append(el('div', '', (it.name || (it.member ? '회원' : '비회원')) + (it.approved === false ? ' · ⏳ 대기' : ' · 보이는 중')));
      const bs = el('div'); bs.style.cssText = 'display:flex;gap:4px;flex-wrap:wrap;margin-top:4px';
      const mk = (txt, cls, fn, tip) => { const b = btn(txt, cls, fn); b.title = tip; b.style.cssText = 'margin:0;padding:6px 10px;min-width:0;width:auto;font-size:13px'; return b; };
      if (it.approved === false) bs.append(mk('✅ 승인', 'btn-main', () => wApprove([it]), '보기 화면에 보이게'), mk('⏸ 보류', 'btn-sub', () => wHold(it), '승인 대기로 두고 알림만 닫기'));
      else bs.append(mk('👍 확인', 'btn-sub', () => wHold(it), '알림만 닫기'));
      bs.append(mk('🗑 삭제', 'btn-sub', () => wDelete(it), '지우기 (되돌릴 수 없음)'));
      right.append(bs); row.append(im, right); wPop.append(row);
    });
    if (wList.length > 12) wPop.append(el('div', 'hint', '…그 밖에 ' + (wList.length - 12) + '장 (단체 그림 편집 화면에서 봐요)'));
  }
  function wAfter(ids) {
    wList = wList.filter(i => !ids.includes(i.id)); wDraw();
    // 편집 화면이 같은 단체 그림을 열고 있으면 새로 고침 (만지는 중이면 다음 확인 때)
    if (ids.length && art && wArt && art.id === wArt.id && view && document.body.contains(view) && !aiPreview && !dirty.size && !dragging) open(art.id);
  }
  async function wApprove(list) {
    try {
      const d = await act('approve', { id: wArt.id, approved: true, items: list.map(i => ({ item_id: i.id, path: i.path })) });
      if (d.changed) say('그 사이 ' + d.changed + '장이 새 그림으로 바뀌어 승인하지 않았어요. 다시 확인해 주세요', 'err');
      else say('승인했어요 ✓ (보기 화면에 나와요)', 'ok');
      list.forEach(i => wDone.add(wKey(i)));
      wAfter(list.map(i => i.id));
      if (d.changed) wPoll();
    } catch (e) { say(e.message, 'err'); }
  }
  function wHold(it) { wDone.add(wKey(it)); wList = wList.filter(i => i !== it); wDraw(); }
  async function wDelete(it) {
    if (!confirm('이 그림을 단체 그림에서 지울까요? 되돌릴 수 없어요.')) return;
    try { await act('item_delete', { id: wArt.id, item_id: it.id }); wDone.add(wKey(it)); say('지웠어요', 'ok'); wAfter([it.id]); }
    catch (e) { say(e.message, 'err'); }
  }

  window.GroupArtAdmin = { render, watch };
})();
