// 단체 그리기 (0033)
//  GET  /api/group-art?peek=1      모두: 켜져 있는지만 {on, accepting, id, title}  (5초 캐시)
//  GET  /api/group-art             모두: 켜진 단체 그림 + 보낸 그림 목록 {on, art, items}  (5초 캐시)
//  POST /api/group-art             회원(Bearer)·비회원(X-Device-Id): {image:'data:image/png;base64,...'} → 자동 배치. 여러 번 보내면 그때마다 새 그림으로 들어감 (0040)
//  관리자(X-Admin-Hash):
//  GET  ?admin=1                   단체 그림 목록
//  GET  ?admin=1&id=uuid           하나 자세히(+보낸 그림 전부)
//  POST ?action=create|update|activate|delete|items|item_delete|relayout|bg
// 그림 파일은 공개 버킷 group-art/{단체그림 id}/{무작위}.png — 모두에게 보여 주려고 보낸 그림만 둔다.
import { corsHeaders, jsonResponder, checkOrigin, checkSize, isAdmin, makeSb, sha256hex } from './_lib/common.js';
import { getUser } from './_lib/auth.js';
import { putObject, removeObjects } from './_lib/storage.js';
import { generateImage } from './_lib/image-gen.js';
import { netOf } from './_lib/class-gate.js';

const BUCKET = 'group-art';
const MAX_IMG = 1536 * 1024;           // 보낸 그림 최대 1.5MB
const MAX_BG = 6 * 1024 * 1024;        // 배경 최대 6MB (버킷 한도와 같음, 화면에서 줄여 보냄)
const GUEST_IP_HOURLY = 60;            // (0042 부터 DB 가 쓰지 않음: 보내는 횟수 한도 없음, 단체 그림 하나 1000장만)
const FRAMES = ['circle', 'rounded', 'star', 'heart', 'none'];
const PRESETS = ['none', 'tree', 'snow', 'heart', 'stars'];
const LAYOUTS = ['tree', 'circle', 'grid', 'heart', 'free'];
const TITLE_FONTS = ['system', 'jua', 'dohyeon', 'blackhan', 'gaegu', 'pen', 'gowun'];   // group-art-render.js 와 같게
const TITLE_BGS = ['white', 'dark', 'none'];
const ART_PUBLIC = 'id,title,kind,width,height,bg_color,bg_preset,bg_path,layout,item_size,frame,frame_color,show_names,slide_count,slide_titles,title_style,slide_bgs,pick,accepting,updated_at';
const ITEM_PUBLIC = 'id,slide,x,y,s,rot,frame,frame_color,z,ar,path,nickname';

const kstDay = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const secretOf = env => env.SUPABASE_SERVICE_KEY || env.ADMIN_PW_HASH || '';
const pubUrl = (env, path) => path ? `${env.SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${path}` : null;
// 슬라이드별 배경 (null = 공통 배경) → 화면용 {url, color, preset}
const pubSlideBgs = (env, arr) => (Array.isArray(arr) ? arr : []).map(o => o ? { url: pubUrl(env, o.path), color: o.color || null, preset: o.preset || null } : null);
const isUuid = v => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(String(v || ''));
// 켠 곳의 인터넷 (같은 IPv4 주소, IPv6 는 /64) — 주소 대신 비밀값과 섞은 해시
async function netKey(request, env) {
  const net = netOf(request.headers.get('CF-Connecting-IP'));
  return net ? (await sha256hex('group-art-net|' + net + '|' + secretOf(env))).slice(0, 40) : null;
}
const netOk = (art, key) => !!key && Array.isArray(art.net_keys) && art.net_keys.includes(key);
const num = (v, lo, hi) => { const x = Number(v); return Number.isFinite(x) && x >= lo && x <= hi ? x : null; };

// data URL → {bytes, type, ext} (형식·크기·파일 머리 확인)
function decodeImage(dataUrl, max) {
  const m = /^data:(image\/(png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) return { error: 'invalid_image' };
  if (m[3].length * 0.75 > max) return { error: 'image_too_large' };
  const bin = atob(m[3]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const h = bytes;
  const ok = m[2] === 'png' ? h[0] === 0x89 && h[1] === 0x50 && h[2] === 0x4e && h[3] === 0x47
    : m[2] === 'jpeg' ? h[0] === 0xff && h[1] === 0xd8
    : h[0] === 0x52 && h[1] === 0x49 && h[2] === 0x46 && h[3] === 0x46 && h[8] === 0x57 && h[9] === 0x45;
  if (!ok) return { error: 'invalid_image' };
  return { bytes, type: m[1], ext: m[2] === 'jpeg' ? 'jpg' : m[2] };
}

// 같은 주소의 짧은 캐시(Cloudflare 엣지). 개발 환경 등 caches 가 없으면 그냥 실행
async function cached(request, key, ttl, fn) {
  const cache = typeof caches !== 'undefined' && caches.default;
  const ck = new Request(new URL('/__ga_cache/' + key, request.url).toString());
  if (cache) { const hit = await cache.match(ck).catch(() => null); if (hit) return hit.json(); }
  const data = await fn();
  if (cache) {
    await cache.put(ck, new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=' + ttl } })).catch(() => {});
  }
  return data;
}

// ── AI 자동 배치·꾸미기 (관리자만) ──
// 배경(올린 그림이면 그대로, 아니면 꾸밈 후보 여러 장) + 번호 붙인 그림 모음을 보고
// 디자인(배경 꾸밈·배경색·기본 테두리·테두리 색)과 그림마다 자리·크기·기울기·테두리를 정함. 저장은 안 함(화면에서 미리 보고 적용)
const AI_MODELS = ['claude-sonnet-5-5', 'claude-haiku-4-5-20251001'];   // 앞 모델이 안 되면 다음 모델
function aiPrompt(W, H, n, ars, hint, bgKeys) {
  const bgPart = bgKeys
    ? `The first ${bgKeys.length} images are candidate backgrounds, labeled in order: ${bgKeys.join(', ')}. Choose the one that best fits the drawings and the request ("none" = plain color). For tree/heart/none you also choose bg_color (the plain color behind the shape); snow and stars have their own night colors.`
    : 'Image 1 is the fixed background of the artwork (keep it: set bg_preset and bg_color to null).';
  return `You are an art director designing a shared group artwork made of ${n} children's drawings (canvas ${W}x${H} px).
${bgPart}
The LAST image is a contact sheet of the drawings, each labeled with its number. Drawing aspect ratios (width/height): ${ars}.
Each drawing sits inside a frame whose bounding box is a square of side s*${W} px centered at (x*${W}, y*${H}).
Frame shapes: circle, rounded, star, heart, none (none = no frame, the drawing on its white paper).

Decide EVERYTHING so the result looks deliberate, harmonious and beautiful:
1. Design: background (if candidates were given), the default frame shape and ONE frame color (hex) that suits the theme and drawings.
2. For every drawing 1..${n} exactly once: position x,y (frame CENTER as fractions 0..1 of canvas width/height), size s (fraction of canvas WIDTH), gentle tilt rot (-12..12 degrees, 0 is fine), and optionally its own frame shape (null = use the default) for variety or emphasis.
Rules:
- Follow the background's shapes: on a Christmas tree place them like ornaments inside the green tree (not on trunk, top star or sky), on a heart fill the heart, on an empty background make a balanced composition.
- Frames must NOT overlap and must stay fully inside the canvas. Fill the target area evenly; sizes similar (±25%), slightly larger for standout drawings, smaller where the shape narrows.
- Spread colors evenly (no same-color clumps).
${hint ? `- The organizer's request (follow it if possible): "${hint}"\n` : ''}
Reply with ONLY JSON, no other text:
{"design":{"bg_preset":"tree","bg_color":"#dff3ff","frame":"circle","frame_color":"#ffd43b"},"placements":[{"n":1,"x":0.5,"y":0.3,"s":0.1,"rot":0,"frame":null}]}`;
}

async function aiLayout(env, b) {
  if (!env.ANTHROPIC_API_KEY) return [{ error: 'AI 키가 설정되지 않았어요.' }, 503];
  const W = num(b.width, 320, 10000), Hh = num(b.height, 320, 10000);
  const list = Array.isArray(b.items) ? b.items : [];
  if (!W || !Hh || !list.length || list.length > 200) return [{ error: '배치할 그림이 없거나 너무 많아요(한 번에 200장까지).' }, 400];
  const ids = list.map(it => Number(it && it.item_id));
  if (ids.some(v => !Number.isInteger(v) || v <= 0)) return [{ error: 'invalid_items' }, 400];
  const toImg = url => {
    const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(url || ''));
    return m && m[2].length <= 2_000_000 ? { type: 'image', source: { type: 'base64', media_type: 'image/' + m[1], data: m[2] } } : null;
  };
  let bgKeys = null; const imgs = [];
  if (Array.isArray(b.bgs)) {            // 배경 후보들 [{key, image}]
    bgKeys = [];
    for (const c of b.bgs.slice(0, PRESETS.length)) {
      const im = toImg(c && c.image);
      if (!im || !PRESETS.includes(c.key) || bgKeys.includes(c.key)) return [{ error: 'invalid_image' }, 400];
      bgKeys.push(c.key); imgs.push(im);
    }
    if (!bgKeys.length) return [{ error: 'invalid_image' }, 400];
  } else { const im = toImg(b.bg); if (!im) return [{ error: 'invalid_image' }, 400]; imgs.push(im); }
  const sheet = toImg(b.sheet); if (!sheet) return [{ error: 'invalid_image' }, 400];
  imgs.push(sheet);
  const hint = String(b.hint || '').replace(/[\u0000-\u001f"]/g, ' ').trim().slice(0, 200);
  const ars = list.map((it, i) => (i + 1) + ':' + (num(it.ar, 0.1, 10) || 1).toFixed(2)).join(', ');
  const prompt = aiPrompt(Math.round(W), Math.round(Hh), list.length, ars, hint, bgKeys);
  let text = '', lastErr = '';
  for (const model of AI_MODELS) {
    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model, max_tokens: Math.min(16000, 800 + list.length * 70), messages: [{ role: 'user', content: [...imgs, { type: 'text', text: prompt }] }] }),
      });
      if (!r.ok) { lastErr = model + ' ' + r.status; continue; }
      const d = await r.json();
      text = (d.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
      if (text.includes('placements')) break;
      lastErr = model + ' empty';
    } catch (e) { lastErr = model + ' ' + e.message; }
  }
  let parsed = null;
  try { parsed = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { /* 아래에서 처리 */ }
  const pl = parsed && Array.isArray(parsed.placements) ? parsed.placements : null;
  if (!pl) { console.warn('group-art ai_layout failed', lastErr); return [{ error: 'AI가 자리를 정하지 못했어요. 잠시 뒤 다시 해 주세요.' }, 502]; }
  const hex = v => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : null;
  const ds = parsed.design || {};
  const design = {};
  if (bgKeys && bgKeys.includes(ds.bg_preset)) design.bg_preset = ds.bg_preset;
  if (bgKeys && hex(ds.bg_color)) design.bg_color = hex(ds.bg_color);
  if (FRAMES.includes(ds.frame)) design.frame = ds.frame;
  if (hex(ds.frame_color)) design.frame_color = hex(ds.frame_color);
  const out = [], seen = new Set();
  for (const p of pl) {
    const n = Number(p && p.n);
    if (!Number.isInteger(n) || n < 1 || n > list.length || seen.has(n)) continue;
    const x = Number(p.x), y = Number(p.y), s = Number(p.s);
    if (![x, y, s].every(Number.isFinite)) continue;
    seen.add(n);
    const rot = Number.isFinite(Number(p.rot)) ? Math.max(-15, Math.min(15, Number(p.rot))) : 0;
    out.push({ item_id: ids[n - 1], x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)), s: Math.max(0.02, Math.min(0.6, s)),
      rot: Math.round(rot), frame: FRAMES.includes(p.frame) ? p.frame : null });
  }
  if (!out.length) return [{ error: 'AI가 자리를 정하지 못했어요. 잠시 뒤 다시 해 주세요.' }, 502];
  return [{ ok: true, design, placements: out, missing: list.length - out.length }, 200];
}

// ── AI 배경 그림 만들기 (관리자만): 그림만 돌려줌. 화면에서 미리 보고 「이 배경 쓰기」를 누르면 bg 로 올림 ──
const GEMINI_ASPECTS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];
async function aiBackground(env, b) {
  const geminiKey = env.GEMINI_KEY || env.GEMINI_API_KEY;
  if (!env.OPENAI_API_KEY && !geminiKey) return [{ error: 'AI 그림 키가 설정되지 않았어요.' }, 503];
  const W = num(b.width, 320, 10000), Hh = num(b.height, 320, 10000);
  const desc = String(b.prompt || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 300);
  if (!W || !Hh || !desc) return [{ error: '어떤 배경인지 적어 주세요.' }, 400];
  const r = W / Hh;
  // 단체 그림 비율 그대로 만들어야 잘리지 않음 (gpt-image-2.x: 16의 배수, 1:3~3:1, 약 157만 화소)
  const rr = Math.min(3, Math.max(1 / 3, r));
  const ow = Math.round(Math.sqrt(1572864 * rr) / 16) * 16, oh = Math.round(ow / rr / 16) * 16;
  const size = ow + 'x' + oh;
  const aspect = GEMINI_ASPECTS.reduce((best, a) => { const [x, y] = a.split(':').map(Number); return Math.abs(Math.log(x / y / r)) < Math.abs(Math.log(best.split(':')[0] / best.split(':')[1] / r)) ? a : best; }, '1:1');
  const prompt = `Create a background illustration for a classroom "group art" board, where many small children's drawings (each in a small round frame) will be placed on top later.
Theme requested by the teacher (may be Korean): "${desc}".
Requirements: wide-open, uncluttered composition with large calm areas (or one big central shape, e.g. a big tree or heart, with plenty of room on it) so the small drawings stay visible; friendly, colorful, child-appropriate storybook style; soft, not too busy details; NO text, letters, numbers, logos or watermarks; no real people's faces; fill the entire canvas edge to edge (${rr > 1.1 ? 'landscape' : rr < 0.91 ? 'portrait' : 'square'} format); keep important things (like a star on top of a tree) well inside the edges.`;
  try {
    const out = await generateImage({ openaiKey: env.OPENAI_API_KEY, geminiKey, prompt, size, aspect });
    return [{ ok: true, image: out.image, engine: out.engine }, 200];
  } catch (e) {
    const why = String((e && e.message) || 'unknown').slice(0, 300);
    console.warn('group-art ai_bg failed', why);
    return [{ error: (e.depleted ? 'AI 그림 사용량이 다 떨어졌어요.' : '배경 그림을 만들지 못했어요.') + ' [' + why + ']' }, 502];
  }
}

export async function onRequest({ request, env }) {
  const cors = corsHeaders(request, env, 'GET,POST,OPTIONS');
  const json = jsonResponder(cors);
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
  const bad = checkOrigin(request, env, cors) || checkSize(request, 9 * 1024 * 1024, cors);
  if (bad) return bad;
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return json({ error: 'not_configured' }, 503);

  const sb = makeSb(env);
  const url = new URL(request.url);
  const q = async (path, opts) => {
    const r = await sb(path, opts);
    if (r.status === 404) { const e = new Error('group_art_not_ready'); e.status = 503; throw e; }
    if (!r.ok) { const e = new Error('db_error'); e.status = 500; e.detail = (await r.text().catch(() => '')).slice(0, 200); throw e; }
    return r.status === 204 ? null : r.json().catch(() => null);
  };
  const activeArt = async (sel) => ((await q('/rest/v1/group_arts?active=eq.true&select=' + sel + '&limit=1')) || [])[0] || null;
  const shapeItem = (it, art) => ({
    id: it.id, slide: it.slide, x: it.x, y: it.y, s: it.s, rot: it.rot, frame: it.frame, frame_color: it.frame_color || null, z: it.z, ar: it.ar,
    url: pubUrl(env, it.path), name: art.show_names ? (it.nickname || null) : null,
  });

  try {
    // ── 관리자 ──
    const admin = isAdmin(request, env);
    if (url.searchParams.get('admin') === '1' || url.searchParams.get('action')) {
      if (!admin) return json({ error: 'admin_required' }, 403);
      if (request.method === 'GET') {
        const id = url.searchParams.get('id');
        if (id) {
          if (!isUuid(id)) return json({ error: 'invalid_id' }, 400);
          const art = ((await q('/rest/v1/group_arts?id=eq.' + id + '&select=*')) || [])[0];
          if (!art) return json({ error: 'not_found' }, 404);
          const items = await q('/rest/v1/group_art_items?art_id=eq.' + id + '&select=' + ITEM_PUBLIC + ',owner_id,created_at,approved&order=z.asc,id.asc&limit=1000');
          const here = await netKey(request, env);
          const { net_keys, ...artPub } = art;
          return json({ art: { ...artPub, slide_bgs: pubSlideBgs(env, art.slide_bgs), bg_url: pubUrl(env, art.bg_path), net_here: netOk(art, here), net_count: (net_keys || []).length },
            items: items.map(it => ({ ...shapeItem(it, { show_names: true }), member: !!it.owner_id, created_at: it.created_at, approved: it.approved, path: it.path })) });
        }
        const here = await netKey(request, env);
        const arts = await q('/rest/v1/group_arts?select=id,title,kind,width,height,active,accepting,moderate,slide_count,net_keys,updated_at,group_art_items(count)&order=updated_at.desc&limit=50');
        const pend = {};
        ((await q('/rest/v1/group_art_items?approved=is.false&select=art_id&limit=5000')) || []).forEach(r => { pend[r.art_id] = (pend[r.art_id] || 0) + 1; });
        return json({ arts: arts.map(a => ({ ...a, count: a.group_art_items?.[0]?.count || 0, pending: pend[a.id] || 0, net_here: netOk(a, here), group_art_items: undefined, net_keys: undefined })) });
      }
      if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
      let b; try { b = await request.json(); } catch { return json({ error: 'invalid_json' }, 400); }
      const action = url.searchParams.get('action');
      const id = b.id;
      if (action !== 'create' && !isUuid(id)) return json({ error: 'invalid_id' }, 400);

      if (action === 'create' || action === 'update') {
        const f = {};
        if (b.title != null) { const t = String(b.title).replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 60); if (!t) return json({ error: 'invalid_title' }, 400); f.title = t; }
        if (b.kind != null) { if (!['single', 'slides'].includes(b.kind)) return json({ error: 'invalid_kind' }, 400); f.kind = b.kind; }
        for (const k of ['width', 'height']) if (b[k] != null) { const v = num(b[k], 320, 10000); if (v == null) return json({ error: 'invalid_size' }, 400); f[k] = Math.round(v); }
        for (const k of ['bg_color', 'frame_color']) if (b[k] != null) { if (!/^#[0-9a-fA-F]{6}$/.test(b[k])) return json({ error: 'invalid_color' }, 400); f[k] = b[k]; }
        if (b.bg_preset != null) { if (!PRESETS.includes(b.bg_preset)) return json({ error: 'invalid_preset' }, 400); f.bg_preset = b.bg_preset; }
        if (b.layout != null) { if (!LAYOUTS.includes(b.layout)) return json({ error: 'invalid_layout' }, 400); f.layout = b.layout; }
        if (b.frame != null) { if (!FRAMES.includes(b.frame)) return json({ error: 'invalid_frame' }, 400); f.frame = b.frame; }
        if (b.item_size != null) { const v = num(b.item_size, 0.02, 1); if (v == null) return json({ error: 'invalid_size' }, 400); f.item_size = v; }
        if (b.slide_count != null) { const v = num(b.slide_count, 1, 50); if (v == null) return json({ error: 'invalid_slides' }, 400); f.slide_count = Math.round(v); }
        for (const k of ['show_names', 'accepting', 'moderate', 'pick']) if (b[k] != null) f[k] = !!b[k];
        if (b.title_style != null) {
          const t = b.title_style, o = {};
          if (typeof t !== 'object' || Array.isArray(t)) return json({ error: 'invalid_title_style' }, 400);
          for (const [k, lo, hi] of [['x', 0, 1], ['y', 0, 1], ['s', 0.01, 0.3]]) if (t[k] != null) { const v = num(t[k], lo, hi); if (v == null) return json({ error: 'invalid_title_style' }, 400); o[k] = +v.toFixed(4); }
          if (t.font != null) { if (!TITLE_FONTS.includes(t.font)) return json({ error: 'invalid_title_style' }, 400); o.font = t.font; }
          if (t.color != null) { if (!/^#[0-9a-fA-F]{6}$/.test(t.color)) return json({ error: 'invalid_title_style' }, 400); o.color = t.color; }
          if (t.bg != null) { if (!TITLE_BGS.includes(t.bg)) return json({ error: 'invalid_title_style' }, 400); o.bg = t.bg; }
          f.title_style = o;
        }
        if (b.slide_titles != null) {
          if (!Array.isArray(b.slide_titles) || b.slide_titles.length > 50) return json({ error: 'invalid_titles' }, 400);
          f.slide_titles = b.slide_titles.map(t => String(t == null ? '' : t).replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 40));
          while (f.slide_titles.length && !f.slide_titles[f.slide_titles.length - 1]) f.slide_titles.pop();
        }
        if (b.slots != null) {
          if (!Array.isArray(b.slots) || b.slots.length > 200) return json({ error: 'invalid_slots' }, 400);
          const slots = [];
          for (const s of b.slots) {
            const x = num(s && s.x, 0, 1), y = num(s && s.y, 0, 1), w = s && s.s != null ? num(s.s, 0.01, 1) : null;
            if (x == null || y == null || (s.s != null && w == null)) return json({ error: 'invalid_slots' }, 400);
            slots.push(w == null ? { x: +x.toFixed(4), y: +y.toFixed(4) } : { x: +x.toFixed(4), y: +y.toFixed(4), s: +w.toFixed(4) });
          }
          f.slots = slots;
        }
        if (action === 'create') {
          const row = await q('/rest/v1/group_arts', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify(f) });
          return json({ art: row[0] });
        }
        if (!Object.keys(f).length) return json({ error: 'nothing_to_update' }, 400);
        // 롤링페이퍼(장 고르기)에서는 그림이 있는 장을 없앨 수 없음 (그 장에 보낸 사람 그림이 섞이니까)
        if (f.slide_count != null) {
          const cur = ((await q('/rest/v1/group_arts?id=eq.' + id + '&select=pick,kind')) || [])[0];
          const pick = f.pick != null ? f.pick : cur && cur.pick;
          if (pick) {
            const left = await q('/rest/v1/group_art_items?art_id=eq.' + id + '&slide=gte.' + f.slide_count + '&select=id&limit=1');
            if (left && left.length) return json({ error: '그림이 있는 장은 없앨 수 없어요. 먼저 그 장의 그림을 지우거나 옮겨 주세요.' }, 409);
          }
        }
        f.updated_at = new Date().toISOString();
        const row = await q('/rest/v1/group_arts?id=eq.' + id, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(f) });
        if (!row || !row.length) return json({ error: 'not_found' }, 404);
        // 슬라이드 수를 줄이면 넘친 그림은 마지막 슬라이드로
        if (f.slide_count != null) await q('/rest/v1/group_art_items?art_id=eq.' + id + '&slide=gte.' + f.slide_count, { method: 'PATCH', body: JSON.stringify({ slide: f.slide_count - 1, slot: null }) });
        const { net_keys: _nk, ...rowPub } = row[0];
        return json({ art: { ...rowPub, slide_bgs: pubSlideBgs(env, row[0].slide_bgs), bg_url: pubUrl(env, row[0].bg_path) } });
      }
      if (action === 'activate') {
        const here = await netKey(request, env);
        if (b.on && !here) return json({ error: '지금 인터넷 주소를 알 수 없어 켤 수 없어요.' }, 400);
        const r = await q('/rest/v1/rpc/group_art_activate', { method: 'POST', body: JSON.stringify({ p_art: id, p_on: !!b.on }) });
        // 켠 곳의 인터넷에서만 보이게 (다른 곳에 가면 거기서 다시 켬)
        if (b.on) await q('/rest/v1/group_arts?id=eq.' + id, { method: 'PATCH', body: JSON.stringify({ net_keys: [here] }) });
        return json(r);
      }
      if (action === 'net_add') {
        const here = await netKey(request, env);
        if (!here) return json({ error: '지금 인터넷 주소를 알 수 없어요.' }, 400);
        const art = ((await q('/rest/v1/group_arts?id=eq.' + id + '&select=net_keys')) || [])[0];
        if (!art) return json({ error: 'not_found' }, 404);
        const keys = (art.net_keys || []).filter(k => k !== here).concat(here).slice(-10);
        await q('/rest/v1/group_arts?id=eq.' + id, { method: 'PATCH', body: JSON.stringify({ net_keys: keys }) });
        return json({ ok: true, net_count: keys.length });
      }
      if (action === 'relayout') {
        return json(await q('/rest/v1/rpc/group_art_relayout', { method: 'POST', body: JSON.stringify({ p_art: id }) }));
      }
      if (action === 'items') {
        if (!Array.isArray(b.items) || b.items.length > 1000) return json({ error: 'invalid_items' }, 400);
        const ups = [];
        for (const it of b.items) {
          const iid = Number(it && it.item_id);
          if (!Number.isInteger(iid) || iid <= 0) return json({ error: 'invalid_items' }, 400);
          const f = {};
          if (it.x != null) { const v = num(it.x, -0.5, 1.5); if (v == null) return json({ error: 'invalid_items' }, 400); f.x = v; }
          if (it.y != null) { const v = num(it.y, -0.5, 1.5); if (v == null) return json({ error: 'invalid_items' }, 400); f.y = v; }
          if (it.s != null) { const v = num(it.s, 0.01, 1.5); if (v == null) return json({ error: 'invalid_items' }, 400); f.s = v; }
          if (it.rot != null) { const v = num(it.rot, -360, 360); if (v == null) return json({ error: 'invalid_items' }, 400); f.rot = v; }
          if (it.z != null) { const v = num(it.z, -100000, 100000); if (v == null) return json({ error: 'invalid_items' }, 400); f.z = Math.round(v); }
          if (it.slide != null) { const v = num(it.slide, 0, 49); if (v == null) return json({ error: 'invalid_items' }, 400); f.slide = Math.round(v); }
          if ('frame' in it) { if (it.frame !== null && !FRAMES.includes(it.frame)) return json({ error: 'invalid_items' }, 400); f.frame = it.frame; }
          if ('frame_color' in it) { if (it.frame_color !== null && !/^#[0-9a-fA-F]{6}$/.test(it.frame_color)) return json({ error: 'invalid_items' }, 400); f.frame_color = it.frame_color; }
          if (it.x != null || it.y != null || it.slide != null) f.slot = null;   // 손으로 옮기면 자동 자리에서 빠짐
          if (Object.keys(f).length) { f.updated_at = new Date().toISOString(); ups.push([iid, f]); }
        }
        for (let i = 0; i < ups.length; i += 10) {
          await Promise.all(ups.slice(i, i + 10).map(([iid, f]) =>
            q('/rest/v1/group_art_items?id=eq.' + iid + '&art_id=eq.' + id, { method: 'PATCH', body: JSON.stringify(f) })));
        }
        await q('/rest/v1/group_arts?id=eq.' + id, { method: 'PATCH', body: JSON.stringify({ updated_at: new Date().toISOString() }) });
        return json({ ok: true, updated: ups.length });
      }
      if (action === 'approve') {
        // 승인: 관리자가 본 바로 그 파일(path)일 때만 — 보는 사이 학생이 다시 보내 그림이 바뀌었으면 승인하지 않음
        // 숨기기(approved:false): 번호만으로
        const on = b.approved !== false;
        const list = (Array.isArray(b.items) ? b.items : []).slice(0, 1000);
        if (!list.length) return json({ error: 'invalid_items' }, 400);
        const reqs = [];
        for (const it of list) {
          const iid = Number(it && it.item_id);
          if (!Number.isInteger(iid) || iid <= 0) return json({ error: 'invalid_items' }, 400);
          if (on && !/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(png|jpg|webp)$/.test(String(it.path || ''))) return json({ error: 'invalid_items' }, 400);
          reqs.push('/rest/v1/group_art_items?id=eq.' + iid + '&art_id=eq.' + id + (on ? '&path=eq.' + encodeURIComponent(it.path) : ''));
        }
        let updated = 0;
        const body = JSON.stringify({ approved: on, updated_at: new Date().toISOString() });
        for (let i = 0; i < reqs.length; i += 10) {
          const rs = await Promise.all(reqs.slice(i, i + 10).map(p => q(p, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body })));
          rs.forEach(r => { updated += (r || []).length; });
        }
        await q('/rest/v1/group_arts?id=eq.' + id, { method: 'PATCH', body: JSON.stringify({ updated_at: new Date().toISOString() }) });
        return json({ ok: true, updated, changed: list.length - updated });
      }
      if (action === 'item_delete') {
        const ids = (Array.isArray(b.item_ids) ? b.item_ids : [b.item_id]).map(Number).filter(n => Number.isInteger(n) && n > 0).slice(0, 1000);
        if (!ids.length) return json({ error: 'invalid_items' }, 400);
        const rows = await q('/rest/v1/group_art_items?art_id=eq.' + id + '&id=in.(' + ids.join(',') + ')', { method: 'DELETE', headers: { Prefer: 'return=representation' } });
        await removeObjects(env, (rows || []).map(r => r.path), BUCKET);
        await q('/rest/v1/group_arts?id=eq.' + id, { method: 'PATCH', body: JSON.stringify({ updated_at: new Date().toISOString() }) });
        return json({ ok: true, deleted: (rows || []).length });
      }
      if (action === 'delete') {
        const items = await q('/rest/v1/group_art_items?art_id=eq.' + id + '&select=path&limit=1000');
        const art = ((await q('/rest/v1/group_arts?id=eq.' + id + '&select=bg_path,slide_bgs')) || [])[0];
        const paths = (items || []).map(r => r.path).concat(art && art.bg_path ? [art.bg_path] : [])
          .concat(((art && art.slide_bgs) || []).filter(o => o && o.path).map(o => o.path));
        for (let i = 0; i < paths.length; i += 100) await removeObjects(env, paths.slice(i, i + 100), BUCKET);
        await q('/rest/v1/group_arts?id=eq.' + id, { method: 'DELETE' });
        return json({ ok: true });
      }
      if (action === 'ai_layout') return json(...(await aiLayout(env, b)));
      if (action === 'ai_bg') return json(...(await aiBackground(env, b)));
      if (action === 'slide_bg') {
        // 이 장만 따로 배경 {slide, mode:'own'|'common', color?, preset?, image?(data URL | null=그림 지우기)}
        const sl = num(b.slide, 0, 49);
        if (sl == null || !Number.isInteger(sl)) return json({ error: 'invalid_slide' }, 400);
        const art = ((await q('/rest/v1/group_arts?id=eq.' + id + '&select=slide_bgs')) || [])[0];
        if (!art) return json({ error: 'not_found' }, 404);
        const arr = Array.isArray(art.slide_bgs) ? art.slide_bgs.slice() : [];
        while (arr.length <= sl) arr.push(null);
        const old = arr[sl] || null, drop = [];
        if (b.mode === 'common') { if (old && old.path) drop.push(old.path); arr[sl] = null; }
        else {
          const o = { path: old && old.path || null, color: old && old.color || '#ffffff', preset: old && old.preset || 'none' };
          if (b.color != null) { if (!/^#[0-9a-fA-F]{6}$/.test(b.color)) return json({ error: 'invalid_color' }, 400); o.color = b.color; }
          if (b.preset != null) { if (!PRESETS.includes(b.preset)) return json({ error: 'invalid_preset' }, 400); o.preset = b.preset; }
          if ('image' in b) {
            if (o.path) drop.push(o.path);
            o.path = null;
            if (b.image) {
              const img = decodeImage(b.image, MAX_BG);
              if (img.error) return json({ error: img.error }, 400);
              o.path = id + '/sbg-' + crypto.randomUUID() + '.' + img.ext;
              if (!(await putObject(env, o.path, img.bytes, img.type, BUCKET))) return json({ error: 'upload_failed' }, 502);
            }
          }
          arr[sl] = o;
        }
        while (arr.length && !arr[arr.length - 1]) arr.pop();
        await q('/rest/v1/group_arts?id=eq.' + id, { method: 'PATCH', body: JSON.stringify({ slide_bgs: arr, updated_at: new Date().toISOString() }) });
        if (drop.length) await removeObjects(env, drop, BUCKET);
        return json({ ok: true, slide_bgs: pubSlideBgs(env, arr) });
      }
      if (action === 'bg') {
        const art = ((await q('/rest/v1/group_arts?id=eq.' + id + '&select=bg_path')) || [])[0];
        if (!art) return json({ error: 'not_found' }, 404);
        let path = null;
        if (b.image) {
          const img = decodeImage(b.image, MAX_BG);
          if (img.error) return json({ error: img.error }, 400);
          path = id + '/bg-' + crypto.randomUUID() + '.' + img.ext;
          if (!(await putObject(env, path, img.bytes, img.type, BUCKET))) return json({ error: 'upload_failed' }, 502);
        }
        await q('/rest/v1/group_arts?id=eq.' + id, { method: 'PATCH', body: JSON.stringify({ bg_path: path, updated_at: new Date().toISOString() }) });
        if (art.bg_path) await removeObjects(env, [art.bg_path], BUCKET);
        return json({ ok: true, bg_url: pubUrl(env, path) });
      }
      return json({ error: 'unknown_action' }, 400);
    }

    // ── 모두: 보기 ──
    if (request.method === 'GET') {
      if (url.searchParams.get('peek') === '1') {
        const here = await netKey(request, env);
        return json(await cached(request, 'peek-' + (here || 'none'), 5, async () => {
          const a = await activeArt('id,title,accepting,kind,pick,slide_count,slide_titles,net_keys');
          if (!a || !netOk(a, here)) return { on: false };
          const pick = a.pick && a.kind === 'slides';
          // 롤링페이퍼면 보낼 장 목록도 (제목이 없으면 번호만)
          return { on: true, id: a.id, title: a.title, accepting: a.accepting, pick,
            // 슬라이드형이면 장 목록을 주어 보내는 사람이 고르게 (롤링페이퍼가 아니면 「아무 장이나」도 고를 수 있음)
            pages: a.kind === 'slides' ? Array.from({ length: a.slide_count }, (_, i) => (a.slide_titles || [])[i] || '') : undefined };
        }));
      }
      const here = await netKey(request, env);
      return json(await cached(request, 'view-' + (here || 'none'), 5, async () => {
        const art = await activeArt(ART_PUBLIC + ',net_keys');
        if (!art || !netOk(art, here)) return { on: false };
        const items = await q('/rest/v1/group_art_items?art_id=eq.' + art.id + '&approved=is.true&select=' + ITEM_PUBLIC + '&order=z.asc,id.asc&limit=1000');
        const { bg_path, net_keys, ...pub } = art;
        return { on: true, art: { ...pub, slide_bgs: pubSlideBgs(env, pub.slide_bgs), bg_url: pubUrl(env, bg_path) }, items: items.map(it => shapeItem(it, art)) };
      }));
    }

    // ── 회원·비회원: 보내기 ──
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    const user = await getUser(request, env);
    let key, nick = null;
    if (user) {
      key = 'u:' + user.id;
      const p = ((await q('/rest/v1/profiles?id=eq.' + user.id + '&select=nickname')) || [])[0];
      nick = p && p.nickname ? String(p.nickname).slice(0, 40) : null;
    } else {
      const dev = String(request.headers.get('X-Device-Id') || '');
      if (!/^[A-Za-z0-9-]{16,64}$/.test(dev)) return json({ error: '화면을 새로고침한 뒤 다시 보내 주세요.', code: 'device_required' }, 400);
      key = 'g:' + (await sha256hex('group-art|' + dev + '|' + secretOf(env))).slice(0, 40);
    }
    const ip = request.headers.get('CF-Connecting-IP') || '';
    const ipKey = ip ? (await sha256hex('ga-ip|' + kstDay() + '|' + ip + '|' + secretOf(env))).slice(0, 32) : null;

    let b; try { b = await request.json(); } catch { return json({ error: 'invalid_json' }, 400); }
    const art = await activeArt('id,accepting,net_keys');
    if (!art || !netOk(art, await netKey(request, env))) return json({ error: '지금은 단체 그림이 꺼져 있어요.', code: 'off' }, 409);
    if (!art.accepting) return json({ error: '지금은 단체 그림에 그림을 받지 않아요.', code: 'closed' }, 409);
    const img = decodeImage(b.image, MAX_IMG);
    if (img.error) return json({ error: img.error === 'image_too_large' ? '그림이 너무 커요.' : '그림을 읽지 못했어요.', code: img.error }, 400);
    const ar = num(b.ar, 0.1, 10) || 1;
    const slidePick = b.slide == null ? null : num(b.slide, 0, 49);
    if (b.slide != null && slidePick == null) return json({ error: '보낼 장을 다시 골라 주세요.', code: 'pick_slide' }, 400);
    // 보내는 사람이 정한 위치·크기·테두리 (없으면 알아서)
    const own = b.x != null && b.y != null;
    const px = own ? num(b.x, 0, 1) : null, py = own ? num(b.y, 0, 1) : null, ps = b.s != null ? num(b.s, 0.03, 0.6) : null;
    if (own && (px == null || py == null)) return json({ error: '놓을 자리를 다시 정해 주세요.', code: 'bad_place' }, 400);
    if (b.s != null && ps == null) return json({ error: '크기를 다시 정해 주세요.', code: 'bad_place' }, 400);
    if (b.frame != null && !FRAMES.includes(b.frame)) return json({ error: '테두리 모양을 다시 골라 주세요.', code: 'bad_frame' }, 400);
    if (b.frame_color != null && !/^#[0-9a-fA-F]{6}$/.test(b.frame_color)) return json({ error: '테두리 색을 다시 골라 주세요.', code: 'bad_frame' }, 400);
    const path = art.id + '/' + crypto.randomUUID() + '.' + img.ext;
    if (!(await putObject(env, path, img.bytes, img.type, BUCKET))) return json({ error: '그림을 올리지 못했어요. 잠시 뒤 다시 해 주세요.', code: 'upload_failed' }, 502);
    const r = await q('/rest/v1/rpc/group_art_submit', { method: 'POST', body: JSON.stringify({
      p_art: art.id, p_key: key, p_owner: user ? user.id : null, p_nick: nick, p_path: path, p_ar: ar,
      p_ip: user ? null : ipKey, p_ip_hourly: GUEST_IP_HOURLY, p_slide: slidePick == null ? null : Math.round(slidePick),
      p_x: px, p_y: py, p_s: own ? ps : null, p_frame: b.frame || null, p_frame_color: b.frame_color || null,
    }) });
    if (!r || !r.ok) {
      await removeObjects(env, [path], BUCKET);
      const MSG = { off: '지금은 단체 그림이 꺼져 있어요.', closed: '지금은 단체 그림에 그림을 받지 않아요.',
        full: '단체 그림이 꽉 찼어요.', pick_slide: '보낼 장을 골라 주세요. (장 목록이 바뀌었을 수 있어요)', ip_limit: '이 인터넷에서 1시간 동안 보낼 수 있는 그림을 다 보냈어요. 잠시 뒤 다시 해 주세요.',
        key_limit: '1시간 동안 보낼 수 있는 그림을 다 보냈어요. 잠시 뒤 다시 보내 주세요.' };
      const reason = (r && r.reason) || 'error';
      return json({ error: MSG[reason] || '보내지 못했어요.', code: reason }, (reason === 'ip_limit' || reason === 'key_limit') ? 429 : 409);
    }
    if (r.old_path) await removeObjects(env, [r.old_path], BUCKET);
    return json({ ok: true, replaced: !!r.replaced, slide: r.slide, pending: !!r.pending });
  } catch (e) {
    return json({ error: e.message === 'group_art_not_ready' ? 'group_art_not_ready' : '처리하지 못했어요. 잠시 뒤 다시 해 주세요.', code: e.message }, e.status || 500);
  }
}
