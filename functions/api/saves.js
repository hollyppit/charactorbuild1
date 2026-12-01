import { corsHeaders, jsonResponder, checkOrigin, checkSize, isAdmin, makeSb, supabaseKey, timingSafeEqual } from './_lib/common.js';
import { getUser } from './_lib/auth.js';
import { hasBadWord } from './_lib/words.js';

const MAX_BODY = 80 * 1024 * 1024;
// 비회원 이름+비밀번호 저장을 다시 여는 날(한국 날짜). assets/js/save-guard.js 의 같은 값과 맞출 것
const GUEST_SAVE_FROM = '2026-12-01';
const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);

export async function onRequest(context) {
  const { request, env } = context;
  const SUPABASE_URL = env.SUPABASE_URL;
  const SUPABASE_KEY = supabaseKey(env);
  // 관리자 판정: X-Admin-Hash 헤더 == env.ADMIN_PW_HASH (미등록 시 관리자 기능 비활성화)
  const admin = isAdmin(request, env);

  const cors = corsHeaders(request, env, 'GET,POST,PUT,DELETE,OPTIONS');

  if (request.method === 'OPTIONS') return new Response(null, { headers: cors });

  const json = jsonResponder(cors);
  const badOrigin = checkOrigin(request, env, cors);
  if (badOrigin) return badOrigin;
  if (request.method !== 'GET') {
    const big = checkSize(request, MAX_BODY, cors);
    if (big) return big;
  }

  const sb = makeSb(env);

  // 이름+비밀번호 저장(POST·PUT)은 GUEST_SAVE_FROM(한국 날짜)부터 로그인 없이도 쓸 수 있다
  // (2026-12-01 사용자 결정으로 바로 다시 엶, 처리방침 ▲ 12/1 공고·시행). 그 전에는 예전처럼 회원·관리자만.
  // 덮어쓰기·삭제·단건 조회는 저장 비밀번호 해시 또는 관리자로 확인한다. Origin·크기 검사는 위에서 그대로 한다.
  if ((request.method === 'POST' || request.method === 'PUT') && !admin && kstToday() < GUEST_SAVE_FROM) {
    const user = await getUser(request, env);
    if (!user) return json({ error: 'login_required', guest_from: GUEST_SAVE_FROM }, 401);
  }

  // ── GET: 목록 또는 단건 조회 ─────────────────────────────
  if (request.method === 'GET') {
    const url = new URL(request.url);
    const id = url.searchParams.get('id');

    if (id) {
      const res = await sb(`/rest/v1/draw_saves?id=eq.${encodeURIComponent(id)}&select=*`);
      const rows = await res.json();
      if (!Array.isArray(rows) || !rows.length) return json({ error: 'not_found' }, 404);
      // 단건 조회는 저장 비밀번호 해시(X-Save-Hash) 또는 관리자 필요
      const ok = admin || timingSafeEqual(request.headers.get('X-Save-Hash'), rows[0].password_hash);
      if (!ok) return json({ error: 'wrong_password' }, 403);
      if (url.searchParams.get('verify') === '1') return json({ ok: true });
      const { password_hash, password_plain, ...safe } = rows[0];
      return json(admin ? { ...safe, password_plain } : safe);
    }

    // 목록: 비밀번호 관련 컬럼은 관리자에게만 노출
    const cols = admin
      ? 'id,user_name,password_plain,thumbnail_url,layer_count,canvas_w,canvas_h,created_at'
      : 'id,user_name,thumbnail_url,layer_count,canvas_w,canvas_h,created_at';
    // DB 는 한 번에 1,000개까지만 주므로 끝까지 나눠 받기 (최대 20,000개)
    const PAGE = 1000, all = [];
    for (let off = 0; off < 20000; off += PAGE) {
      const res = await sb(`/rest/v1/draw_saves?select=${cols}&order=created_at.desc,id.desc&limit=${PAGE}&offset=${off}`);
      const rows = await res.json();
      if (!res.ok || !Array.isArray(rows)) return json(rows, res.status);
      all.push(...rows);
      if (rows.length < PAGE) break;
    }
    return json(all);
  }

  // ── POST: 새 저장 ────────────────────────────────────────
  if (request.method === 'POST') {
    let body;
    try { body = await request.json(); } catch { return json({ error: 'invalid_json' }, 400); }

    // password_plain 은 더 이상 저장하지 않는다 (받아도 무시)
    const { password_hash, thumbnail, layers, canvas_w, canvas_h } = body;
    // 저장 이름은 모두가 보는 목록에 나온다: 앞뒤 공백·제어문자·꺾쇠·따옴표·역슬래시 빼고 20자까지, 나쁜 말 금지
    const user_name = String(body.user_name || '').replace(/[\u0000-\u001f\u007f<>"'`\\]/g, '').trim().slice(0, 20);
    if (!user_name || !password_hash || !Array.isArray(layers) || !layers.length)
      return json({ error: 'missing_fields' }, 400);
    if (hasBadWord(user_name)) return json({ error: '고운 말로 다시 써 주세요. 🙂', code: 'bad_word' }, 400);

    const saveId = crypto.randomUUID();

    // 썸네일 Storage 업로드
    let thumbnail_url = null;
    if (thumbnail) {
      const binary = _b64ToBinary(thumbnail.split(',')[1]);
      const r = await fetch(
        `${SUPABASE_URL}/storage/v1/object/draw-saves/${saveId}/thumb.jpg`,
        {
          method: 'POST',
          headers: {
            apikey: SUPABASE_KEY,
            Authorization: `Bearer ${SUPABASE_KEY}`,
            'Content-Type': 'image/jpeg',
            'x-upsert': 'true',
          },
          body: binary,
        }
      );
      if (r.ok)
        thumbnail_url = `${SUPABASE_URL}/storage/v1/object/public/draw-saves/${saveId}/thumb.jpg`;
    }

    // 레이어별 Storage 업로드
    const layers_meta = [];
    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i];
      let layer_url = null;

      if (layer.data) {
        const isPng = layer.kind === 'draw';
        const mimeType = isPng ? 'image/png' : 'image/jpeg';
        const ext = isPng ? 'png' : 'jpg';
        const binary = _b64ToBinary(layer.data.split(',')[1]);

        const r = await fetch(
          `${SUPABASE_URL}/storage/v1/object/draw-saves/${saveId}/layer_${i}.${ext}`,
          {
            method: 'POST',
            headers: {
              apikey: SUPABASE_KEY,
              Authorization: `Bearer ${SUPABASE_KEY}`,
              'Content-Type': mimeType,
              'x-upsert': 'true',
            },
            body: binary,
          }
        );
        if (r.ok)
          layer_url = `${SUPABASE_URL}/storage/v1/object/public/draw-saves/${saveId}/layer_${i}.${ext}`;
      }

      layers_meta.push({
        name: layer.name,
        kind: layer.kind,
        opacity: layer.opacity ?? 1,
        visible: layer.visible ?? true,
        locked: layer.locked ?? false,
        scale: layer.scale ?? 1,
        rotate: layer.rotate ?? 0,
        offsetX: layer.offsetX ?? 0,
        offsetY: layer.offsetY ?? 0,
        url: layer_url,
        ...(cleanBubbles(layer.bubbles) ? { bubbles: cleanBubbles(layer.bubbles) } : {}),
      });
    }

    // DB 레코드 삽입
    const dbRes = await sb('/rest/v1/draw_saves', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        id: saveId,
        user_name,
        password_hash,
        password_plain: '',
        thumbnail_url,
        layer_count: layers.length,
        layers_meta,
        canvas_w: canvas_w || 0,
        canvas_h: canvas_h || 0,
      }),
    });

    if (!dbRes.ok) {
      const err = await dbRes.text();
      return json({ error: err }, 500);
    }

    const saved = await dbRes.json();
    return json(saved[0] || { id: saveId });
  }

  // ── PUT: 기존 저장 덮어쓰기 ─────────────────────────────
  if (request.method === 'PUT') {
    let body;
    try { body = await request.json(); } catch { return json({ error: 'invalid_json' }, 400); }

    const { id, password_hash, thumbnail, layers, canvas_w, canvas_h } = body;
    if (!id || !password_hash || !Array.isArray(layers) || !layers.length)
      return json({ error: 'missing_fields' }, 400);

    // 비밀번호 검증
    const getRes = await sb(`/rest/v1/draw_saves?id=eq.${encodeURIComponent(id)}&select=id,password_hash,layers_meta`);
    const rows = await getRes.json();
    if (!rows.length) return json({ error: 'not_found' }, 404);
    if (!timingSafeEqual(rows[0].password_hash, password_hash)) return json({ error: 'wrong_password' }, 403);

    // 매 저장마다 새 경로(v{version}/)에 업로드한다.
    //  - 덮어쓰기(upsert)는 Storage UPDATE 정책이 없으면 조용히 실패하고,
    //    CDN 캐시 때문에 옛 파일이 보이기도 해서 유실처럼 보였음.
    //  - 새 경로는 INSERT만 필요하고, 업로드가 전부 성공한 뒤에만 DB를 갱신하므로
    //    중간에 실패해도 기존 저장본은 그대로 보존된다.
    const version = Date.now();
    const base = `${id}/v${version}`;
    const upload = async (name, mime, dataUrl) => {
      const r = await fetch(`${SUPABASE_URL}/storage/v1/object/draw-saves/${base}/${name}`, {
        method: 'POST',
        headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': mime },
        body: _b64ToBinary(dataUrl.split(',')[1]),
      });
      if (!r.ok) throw new Error(`storage_upload_failed(${name}): ${r.status} ${await r.text()}`);
      return `${SUPABASE_URL}/storage/v1/object/public/draw-saves/${base}/${name}`;
    };

    let thumbnail_url = null;
    const layers_meta = [];
    try {
      if (thumbnail) thumbnail_url = await upload('thumb.jpg', 'image/jpeg', thumbnail);
      for (let i = 0; i < layers.length; i++) {
        const layer = layers[i];
        const isPng = layer.kind === 'draw';
        if (!layer.data) throw new Error(`layer_data_missing(${i})`);
        const layer_url = await upload(`layer_${i}.${isPng ? 'png' : 'jpg'}`, isPng ? 'image/png' : 'image/jpeg', layer.data);
        layers_meta.push({
          name: layer.name, kind: layer.kind, opacity: layer.opacity ?? 1,
          visible: layer.visible ?? true, locked: layer.locked ?? false,
          scale: layer.scale ?? 1, rotate: layer.rotate ?? 0,
          offsetX: layer.offsetX ?? 0, offsetY: layer.offsetY ?? 0, url: layer_url,
          ...(cleanBubbles(layer.bubbles) ? { bubbles: cleanBubbles(layer.bubbles) } : {}),
        });
      }
    } catch (e) {
      // DB는 건드리지 않음 → 기존 저장본 유지
      return json({ error: String(e.message || e) }, 500);
    }

    // DB 업데이트 (모든 업로드 성공 후에만)
    const oldMeta = Array.isArray(rows[0].layers_meta) ? rows[0].layers_meta : [];
    const dbRes = await sb(`/rest/v1/draw_saves?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        thumbnail_url, layer_count: layers.length, layers_meta,
        canvas_w: canvas_w || 0, canvas_h: canvas_h || 0,
        updated_at: new Date().toISOString(),
      }),
    });

    if (!dbRes.ok) return json({ error: await dbRes.text() }, 500);

    // 이전 버전 파일 정리 (실패해도 무시)
    const oldPaths = oldMeta.map(l => _storagePath(l.url)).filter(Boolean);
    if (oldPaths.length) {
      try {
        await fetch(`${SUPABASE_URL}/storage/v1/object/draw-saves`, {
          method: 'DELETE',
          headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ prefixes: oldPaths }),
        });
      } catch (_) {}
    }
    return json({ success: true, id });
  }

  // ── DELETE: 저장 삭제 ────────────────────────────────────
  if (request.method === 'DELETE') {
    let body;
    try { body = await request.json(); } catch { return json({ error: 'invalid_json' }, 400); }

    const { id, password_hash } = body;
    if (!id) return json({ error: 'id_required' }, 400);

    // DB에서 레코드 조회
    const getRes = await sb(
      `/rest/v1/draw_saves?id=eq.${encodeURIComponent(id)}&select=id,password_hash,layer_count,layers_meta`
    );
    const rows = await getRes.json();
    if (!rows.length) return json({ error: 'not_found' }, 404);

    const save = rows[0];

    // 권한 검증: 사용자 비밀번호 OR 관리자 비밀번호
    const isAdminAuth = admin;
    const isUserAuth  = password_hash && timingSafeEqual(password_hash, save.password_hash);

    if (!isAdminAuth && !isUserAuth) return json({ error: 'wrong_password' }, 403);

    // Storage 파일 삭제
    const filePaths = [`${id}/thumb.jpg`];
    if (Array.isArray(save.layers_meta)) {
      save.layers_meta.forEach((l, i) => {
        const ext = l.kind === 'draw' ? 'png' : 'jpg';
        filePaths.push(`${id}/layer_${i}.${ext}`);
        const p = _storagePath(l.url);
        if (p) filePaths.push(p);
      });
    }
    await fetch(`${SUPABASE_URL}/storage/v1/object/draw-saves`, {
      method: 'DELETE',
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ prefixes: filePaths }),
    });

    // DB 레코드 삭제
    await sb(`/rest/v1/draw_saves?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });

    return json({ success: true });
  }

  return json({ error: 'method_not_allowed' }, 405);
}

// 고칠 수 있는 말풍선 정보 (assets/js/draw-easy.js packBubbles 형식) — 모양·개수·길이를 확인해 그대로 보관
// { v:1, w, h, items:[{ id, text, style, x, y, w, h, tx, ty, tail, fontSize, fill, ink }] }
const BUBBLE_STYLES = ['round', 'rect', 'cloud', 'shout'];
const HEX6 = /^#[0-9a-fA-F]{6}$/;
function cleanBubbles(b) {
  if (!b || typeof b !== 'object' || !Array.isArray(b.items)) return null;
  const W = Number(b.w), H = Number(b.h);
  if (!(W > 0 && W <= 10000 && H > 0 && H <= 10000)) return null;
  const n = (v, d) => (Number.isFinite(Number(v)) ? Math.max(-100000, Math.min(100000, Number(v))) : d);
  const items = b.items.slice(0, 50).map(o => {
    if (!o || typeof o !== 'object') return null;
    const text = String(o.text == null ? '' : o.text).slice(0, 120);
    if (!text.trim()) return null;
    return {
      id: String(o.id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40),
      text, style: BUBBLE_STYLES.includes(o.style) ? o.style : 'round',
      x: n(o.x, 0), y: n(o.y, 0), w: Math.max(20, n(o.w, 200)), h: Math.max(20, n(o.h, 120)),
      tx: n(o.tx, 0), ty: n(o.ty, 0), tail: o.tail !== false,
      fontSize: Math.max(8, Math.min(120, n(o.fontSize, 24))),
      fill: HEX6.test(o.fill) ? o.fill : '#ffffff', ink: HEX6.test(o.ink) ? o.ink : '#1a1a2e',
    };
  }).filter(Boolean);
  return items.length ? { v: 1, w: W, h: H, items } : null;
}

// 공개 URL → 버킷 내부 경로 (쿼리스트링 제거)
function _storagePath(url) {
  if (!url) return null;
  const m = String(url).match(/\/object\/public\/draw-saves\/([^?]+)/);
  return m ? m[1] : null;
}

function _b64ToBinary(b64) {
  const raw = atob(b64);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
}
