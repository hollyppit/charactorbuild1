// 비회원 AI "수업 시작"
//  GET  /api/class-unlock               이 주소 상태 {required, active, until, hint, hours}
//  POST /api/class-unlock  {pw}         비밀번호로 수업 시작 → {ok, until} | 403 {reason:'wrong', left} | 429 {reason:'too_many', retry_after_sec}
//  GET  /api/class-unlock?admin=1       관리자: {enabled, hint, hours, open_now, opened_today}
//  POST /api/class-unlock?action=settings  관리자: {pw?(넣으면 바꿈, ''=끄기), hint?, hours?}
// 나중에 선생님·관리자 계정이 비밀번호 없이 여는 경로는 ai_class_open(p_by='teacher'|'admin') 를 쓰면 된다.
import { corsHeaders, jsonResponder, checkOrigin, checkSize, isAdmin } from './_lib/common.js';
import { classKey, classState, hashClassPw, normClassPw, classRpc } from './_lib/class-gate.js';

export async function onRequest({ request, env }) {
  const cors = corsHeaders(request, env, 'GET,POST,OPTIONS');
  const json = jsonResponder(cors);
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
  const bad = checkOrigin(request, env, cors) || checkSize(request, 2048, cors);
  if (bad) return bad;
  if (!env.SUPABASE_SERVICE_KEY) return json({ error: 'not_configured' }, 503);
  const url = new URL(request.url);
  const notReady = () => json({ error: '수업 시작 기능이 아직 설치되지 않았어요.', code: 'class_not_ready' }, 503);
  const failed = () => json({ error: '잠시 뒤 다시 시도해 주세요.', code: 'class_error' }, 503);

  // ── 관리자 ──
  if (url.searchParams.get('admin') === '1' || url.searchParams.get('action') === 'settings') {
    if (!isAdmin(request, env)) return json({ error: 'admin_required' }, 403);
    if (request.method === 'GET') {
      const r = await classRpc(env, 'ai_class_admin', {});
      return r.missing ? notReady() : r.failed ? failed() : json(r.data);
    }
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    let b; try { b = await request.json(); } catch { return json({ error: 'invalid_json' }, 400); }
    const setPw = typeof b.pw === 'string';
    if (setPw && b.pw && normClassPw(b.pw).length < 4) return json({ error: '비밀번호는 띄어쓰기 빼고 4글자 이상으로 해 주세요.' }, 400);
    if (setPw && b.pw.length > 60) return json({ error: '비밀번호가 너무 길어요 (60글자까지).' }, 400);
    const hint = typeof b.hint === 'string' ? b.hint.trim().slice(0, 60) : null;
    const hours = b.hours == null ? null : Number(b.hours);
    if (hours != null && !(Number.isInteger(hours) && hours >= 1 && hours <= 24)) return json({ error: '시간은 1~24 사이 정수로 넣어 주세요.' }, 400);
    const r = await classRpc(env, 'ai_class_settings', {
      p_set_pw: setPw, p_hash: setPw && b.pw ? await hashClassPw(b.pw) : '', p_hint: hint, p_hours: hours,
    });
    return r.missing ? notReady() : r.failed ? failed() : json(r.data);
  }

  // ── 이 주소 상태 ──
  if (request.method === 'GET') {
    const s = await classState(request, env);
    return s ? json(s) : failed();
  }

  // ── 비밀번호로 수업 시작 ──
  if (request.method === 'POST') {
    let b; try { b = await request.json(); } catch { return json({ error: 'invalid_json' }, 400); }
    const pw = String(b.pw || '');
    if (!normClassPw(pw)) return json({ ok: false, reason: 'empty', error: '비밀번호를 넣어 주세요.' }, 400);
    if (pw.length > 60) return json({ ok: false, reason: 'wrong', error: '비밀번호가 맞지 않아요.' }, 403);
    const key = await classKey(request, env);
    if (!key) return json({ ok: false, reason: 'unknown', error: '인터넷 주소를 확인하지 못했어요.' }, 400);
    const r = await classRpc(env, 'ai_class_unlock', { p_net: key, p_hash: await hashClassPw(pw) });
    if (r.missing) return json({ ok: true, required: false });
    if (r.failed) return failed();
    const d = r.data || {};
    if (d.ok) return json({ ok: true, until: d.until || null, required: d.required !== false });
    if (d.reason === 'too_many') return json({ ok: false, reason: 'too_many', retry_after_sec: d.retry_after_sec || 900,
      error: '너무 많이 틀렸어요. 잠시 뒤 다시 해 주세요.' }, 429);
    return json({ ok: false, reason: d.reason || 'wrong', left: d.left, error: '비밀번호가 맞지 않아요.' }, 403);
  }
  return json({ error: 'method_not_allowed' }, 405);
}
