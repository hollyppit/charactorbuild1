// 보관 기간이 지난 소셜·그룹 기록 정리 (라우트 아님). 개인정보 처리방침 4조와 맞춘다.
//  - 삭제한 게시물 기록: 삭제 후 30일 (그림 파일은 삭제할 때 이미 지움)
//  - 지운 댓글 내용: 지운 뒤 30일
//  - 처리 끝난 신고: 처리 후 1년
//  - 끝나거나 해제된 이용 제한(경고 포함): 1년
//  - 지운 그룹 작품·지운 그룹: 30일 뒤 그림 파일·용량과 함께 파기 (장면·버전·기여 기록은 함께 지워짐)
//  - 답이 끝난 그룹 초대: 90일
//  - 게임 방(5단계, 0016): 시작 안 한 방 2시간·6시간 넘은 진행 방은 닫고, 끝난 방과 결과는 90일 뒤 삭제 (gm_housekeeping, 0016 전에는 조용히 실패)
//  - 지운 자녀 프로필(0004): 지운 뒤 30일이 지나면 그 아이 작품과 함께 영구 삭제 (보호자가 자녀 목록을 열 때도 실행)
//  - AI 수업 시작 기록(0027): 끝난 지 1일, 틀린 비밀번호 시도 1일
//  (알림 90일·AI 이용 기록 90일은 DB 함수가 따로 정리)
// Cloudflare Pages 에는 예약 실행이 없으므로 자주 쓰이는 요청에서 가끔(확률) 실행한다. 실패해도 요청에는 영향 없음.
import { makeSb } from './common.js';
import { removeObjects, BUCKET } from './storage.js';

const DAY = 86400000;
const iso = ms => new Date(Date.now() - ms).toISOString();

// 그룹 작품 여러 개를 파일·용량까지 완전히 지움
export async function purgeGroupStories(env, storyIds) {
  if (!storyIds.length) return 0;
  const sb = makeSb(env);
  const ar = await sb(`/rest/v1/group_story_assets?story_id=in.(${storyIds.join(',')})&select=path,bytes,uploader_id`);
  const assets = ar.ok ? await ar.json() : [];
  for (let i = 0; i < assets.length; i += 100) await removeObjects(env, assets.slice(i, i + 100).map(a => a.path), BUCKET);
  const per = {};
  assets.forEach(a => { per[a.uploader_id] = (per[a.uploader_id] || 0) + Number(a.bytes || 0); });
  for (const [owner, bytes] of Object.entries(per)) {
    if (bytes > 0) await sb('/rest/v1/rpc/release_quota', { method: 'POST', body: JSON.stringify({ p_owner: owner, p_bytes: bytes }) });
  }
  await sb(`/rest/v1/group_stories?id=in.(${storyIds.join(',')})`, { method: 'DELETE' });   // 장면·버전·기록·파일 기록은 CASCADE
  return storyIds.length;
}

// 지운 지 30일 지난 자녀 프로필(0004): 그 아이 작품(파일·용량 포함)을 지우고 프로필을 영구 삭제 (처리방침 4조).
// 동의 기록(guardian_consents)은 child_id 만 비워져 철회 기록으로 남는다. 0004 전에는 표가 없어 조용히 0.
export async function purgeChildren(env, guardianId) {
  const sb = makeSb(env);
  const d30 = encodeURIComponent(iso(30 * DAY));
  const r = await sb(`/rest/v1/child_profiles?deleted_at=lt.${d30}${guardianId ? '&guardian_id=eq.' + encodeURIComponent(guardianId) : ''}&select=id,guardian_id&limit=5`);
  if (!r.ok) return 0;
  const kids = await r.json();
  let done = 0;
  for (const k of Array.isArray(kids) ? kids : []) {
    const pr = await sb(`/rest/v1/projects?child_id=eq.${k.id}&owner_id=eq.${k.guardian_id}&select=id&limit=100`);
    if (!pr.ok) continue;
    const pids = (await pr.json()).map(x => x.id);
    if (pids.length) {
      const ar = await sb(`/rest/v1/project_assets?project_id=in.(${pids.join(',')})&select=path,bytes`);
      const assets = ar.ok ? await ar.json() : [];
      for (let i = 0; i < assets.length; i += 100) await removeObjects(env, assets.slice(i, i + 100).map(a => a.path));
      const total = assets.reduce((s, a) => s + Number(a.bytes || 0), 0);
      await sb(`/rest/v1/projects?id=in.(${pids.join(',')})&owner_id=eq.${k.guardian_id}`, { method: 'DELETE' });   // 파일 기록·버전은 CASCADE
      if (total) await sb('/rest/v1/rpc/release_quota', { method: 'POST', body: JSON.stringify({ p_owner: k.guardian_id, p_bytes: total }) });
      if (pids.length === 100) continue;   // 작품이 더 남았으면 다음 기회에 이어서 (프로필은 그 뒤에 지움)
    }
    const d = await sb(`/rest/v1/child_profiles?id=eq.${k.id}&deleted_at=lt.${d30}`, { method: 'DELETE' });
    if (d.ok) done++;
  }
  return done;
}

async function purgeGroups(env, d30) {
  const sb = makeSb(env);
  const [sr, gr] = await Promise.all([
    sb(`/rest/v1/group_stories?deleted_at=lt.${d30}&select=id&limit=20`),
    sb(`/rest/v1/groups?deleted_at=lt.${d30}&select=id&limit=20`),
  ]);
  const stories = sr.ok ? (await sr.json()).map(x => x.id) : [];
  const groups = gr.ok ? (await gr.json()).map(x => x.id) : [];
  if (groups.length) {
    const gs = await sb(`/rest/v1/group_stories?group_id=in.(${groups.join(',')})&select=id`);
    (gs.ok ? await gs.json() : []).forEach(x => { if (!stories.includes(x.id)) stories.push(x.id); });
  }
  await purgeGroupStories(env, stories);
  if (groups.length) await sb(`/rest/v1/groups?id=in.(${groups.join(',')})`, { method: 'DELETE' });   // 그룹원·초대는 CASCADE
}

export async function housekeeping(env, chance = 0.02) {
  if (Math.random() >= chance) return false;
  const sb = makeSb(env);
  const del = q => sb(q, { method: 'DELETE' }).catch(() => null);
  try {
    const d1 = encodeURIComponent(iso(DAY)), d30 = encodeURIComponent(iso(30 * DAY)), d90 = encodeURIComponent(iso(90 * DAY)), y1 = encodeURIComponent(iso(365 * DAY));
    await Promise.all([
      del(`/rest/v1/posts?status=eq.deleted&updated_at=lt.${d30}`),
      del(`/rest/v1/comments?status=eq.deleted&updated_at=lt.${d30}`),
      del(`/rest/v1/reports?status=in.(resolved,dismissed)&resolved_at=lt.${y1}`),
      del(`/rest/v1/sanctions?revoked_at=lt.${y1}`),
      del(`/rest/v1/sanctions?revoked_at=is.null&ends_at=lt.${y1}`),
      del(`/rest/v1/sanctions?kind=eq.warning&created_at=lt.${y1}`),
      del(`/rest/v1/group_invites?status=neq.pending&responded_at=lt.${d90}`),
      purgeGroups(env, d30).catch(() => null),
      purgeChildren(env).catch(() => null),
      sb('/rest/v1/rpc/gm_housekeeping', { method: 'POST', body: '{}' }).catch(() => null),
      // AI 수업 시작(0027): 끝난 지 1일 지난 수업, 1일 지난 틀린 시도 (수업을 열 때도 DB 함수가 가끔 정리)
      del(`/rest/v1/ai_class_unlocks?until=lt.${d1}`),
      del(`/rest/v1/ai_class_attempts?at=lt.${d1}`),
      // 비회원 기기당 1시간 횟수(0029): 시작한 지 1일 지난 기기 창 (ai_reserve 도 가끔 정리)
      del(`/rest/v1/ai_device_windows?window_start=lt.${d1}`),
    ]);
  } catch (_) { /* 다음 기회에 다시 */ }
  return true;
}
