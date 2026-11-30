// 비회원 AI "수업 시작" (라우트 아님). 0027 마이그레이션의 ai_class_* 함수를 사용한다.
//  - 같은 인터넷 주소(IPv4 는 그대로, IPv6 는 /64 단위)에서 한 번 비밀번호를 넣으면 정해진 시간(기본 6시간) 동안 열린다.
//  - 주소 대신 서버 비밀값과 섞은 해시(net key)만 DB 에 남는다.
//  - 비밀번호가 설정되지 않았거나 0027 이 아직 없으면 required=false (지금과 똑같이 동작).
import { makeSb, sha256hex } from './common.js';

// 주소 → 같은 망 단위 문자열
export function netOf(ip) {
  ip = String(ip || '').trim().toLowerCase().split('%')[0];
  if (!ip) return '';
  const mapped = ip.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mapped) return 'v4:' + mapped[1];
  if (!ip.includes(':')) return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip) ? 'v4:' + ip : '';
  const parts = ip.split('::');
  if (parts.length > 2) return '';
  const head = parts[0] ? parts[0].split(':') : [];
  let groups = head;
  if (parts.length === 2) {
    const tail = parts[1] ? parts[1].split(':') : [];
    groups = [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail];
  }
  if (groups.length < 4 || groups.slice(0, 4).some(g => !/^[0-9a-f]{1,4}$/.test(g))) return '';
  return 'v6:' + groups.slice(0, 4).map(g => parseInt(g, 16).toString(16)).join(':') + '::/64';
}

export async function classKey(request, env) {
  const net = netOf(request.headers.get('CF-Connecting-IP'));
  if (!net) return null;
  const secret = env.SUPABASE_SERVICE_KEY || env.ADMIN_PW_HASH || '';
  return (await sha256hex('ai-class|' + net + '|' + secret)).slice(0, 40);
}

// 비밀번호 정리: 대소문자·띄어쓰기 무시 (아이들이 기기에서 치기 쉽게)
export function normClassPw(pw) { return String(pw || '').toLowerCase().replace(/\s+/g, ''); }
export async function hashClassPw(pw) { return sha256hex('bold-class-pw|' + normClassPw(pw)); }

async function rpc(env, fn, args) {
  const r = await makeSb(env)('/rest/v1/rpc/' + fn, { method: 'POST', body: JSON.stringify(args) });
  if (r.status === 404) return { missing: true };
  if (!r.ok) return { failed: true };
  return { data: await r.json() };
}

// 이 요청 주소의 수업 상태. 오류면 null
//  {required, active, until, hint, hours}
export async function classState(request, env) {
  try {
    const key = await classKey(request, env);
    const r = await rpc(env, 'ai_class_status', { p_net: key || '' });
    if (r.missing) return { required: false, active: false, until: null, hint: '', hours: 0 };
    if (r.failed) return null;
    const d = r.data || {};
    if (!d.required) return { required: false, active: false, until: null, hint: d.hint || '', hours: d.hours || 0 };
    // 주소를 알 수 없으면 열 수 없음(required 유지)
    return { required: true, active: !!(key && d.until), until: key ? d.until || null : null, hint: d.hint || '', hours: d.hours || 0 };
  } catch { return null; }
}

export { rpc as classRpc };
