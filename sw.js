// 볼드하다 오프라인 서비스 워커 (빌드 없음).
// - 화면 파일(/, /assets/js·css): 인터넷 먼저(3초 넘으면 저장본) → 실패하면 저장본
// - /api/items, /api/positions: 인터넷 먼저 → 성공한 JSON 배열만 보관, 실패하면 보관본
// - 꾸미기·템플릿 그림(Supabase char-assets): 저장본 먼저, 없으면 받아서 담기
// - 외부 라이브러리·글꼴(주소에 버전 고정): 저장본 먼저
// - 그 밖의 /api/*(AI·저장·로그인·소셜·게임·관리자)와 다른 요청은 손대지 않음(담지 않음)
//
// ★ 새 배포 때: 아래 PRECACHE 목록을 바꿨거나 저장본을 모두 새로 받게 하고 싶을 때만 VERSION 을 올린다.
//   (화면 파일은 인터넷 먼저라 VERSION 을 안 올려도 새 버전이 퍼진다.)
const VERSION = 'v2';
const SHELL = 'bold-shell-' + VERSION;   // 화면 파일 + 외부 라이브러리
const DATA = 'bold-data';                 // /api/items, /api/positions 마지막 응답
const IMG = 'bold-img';                   // 꾸미기·템플릿 그림 (VERSION 과 상관없이 유지)
const FONT = 'bold-font';                 // 구글 글꼴
const KEEP = [SHELL, DATA, IMG, FONT];

const PRECACHE = [
  '/',
  '/manifest.webmanifest',
  '/assets/icons/icon-192.png',
  '/assets/icons/icon-512.png',
  '/assets/js/offline.js',
  '/assets/js/auth-client.js',
  '/assets/js/cloud-save.js',
  '/assets/js/save-guard.js',
  '/assets/js/class-gate.js',
  '/assets/js/ai-usage-admin.js',
  '/assets/js/publish.js',
  '/assets/js/noti-toast.js',
  '/assets/js/notice.js',
  '/assets/js/draw-cloud.js',
  '/assets/css/draw-easy.css',   // 아직 배포 전이면 서버가 HTML 을 주므로 담지 않고 건너뜀
  '/assets/js/draw-easy.js',
  '/assets/js/group-art-client.js',
  '/assets/js/story-cloud.js',
  '/assets/js/cloud-tool.js',
  '/assets/js/character-cloud.js',
  '/assets/js/storyboard-cloud.js',
  '/assets/js/dub-cloud.js',
];
// 외부 라이브러리 (주소에 버전이 고정돼 있어 바뀌지 않음)
const VENDOR = [
  'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js',
  'https://cdn.jsdelivr.net/npm/fix-webm-duration@1.0.6/fix-webm-duration.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/dist/umd/supabase.min.js',
];
const DATA_PATHS = ['/api/items', '/api/positions'];
const IMG_PREFIX = 'https://cxuhyaouqtnnebijuxcp.supabase.co/storage/v1/object/public/char-assets/';
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];
const SHELL_TIMEOUT = 3000;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const c = await caches.open(SHELL);
    // 하나가 실패해도 나머지는 담는다 (오프라인 준비는 최대한)
    await Promise.all(PRECACHE.map(u => putIfGood(c, u, fetch(u, { cache: 'reload' }))));
    await Promise.all(VENDOR.map(u => putIfGood(c, u, fetch(u, { mode: 'cors', credentials: 'omit' }))));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(n => n.startsWith('bold-') && !KEEP.includes(n)).map(n => caches.delete(n)));
    await self.clients.claim();
  })());
});

// 화면 파일인데 SPA 폴백으로 HTML 이 온 경우 등은 담지 않는다
function looksGood(url, res) {
  if (!res || !res.ok || res.type === 'opaque') return false;
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  const path = new URL(url, self.location.origin).pathname;
  if (/\.js$/.test(path)) return ct.includes('javascript');
  if (/\.css$/.test(path)) return ct.includes('css');
  if (/\.png$/.test(path)) return ct.includes('image');
  if (/\.webmanifest$/.test(path)) return !ct.includes('html');
  return true;
}
async function putIfGood(cache, key, resP) {
  try {
    const res = await resP;
    if (looksGood(key, res)) await cache.put(key, res.clone());
    return res;
  } catch (e) { return null; }
}

function isIndexNav(url) {
  return url.origin === self.location.origin && (url.pathname === '/' || url.pathname === '/index.html' || url.pathname === '/index');
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (e) { return; }

  if (req.mode === 'navigate') {
    if (url.origin !== self.location.origin) return;
    event.respondWith(navResponse(req, url));
    return;
  }
  if (url.origin === self.location.origin) {
    // 관리자 요청(X-Admin-Hash)은 관리자 전용 값이 담길 수 있어 보관하지 않음
    if (DATA_PATHS.includes(url.pathname) && !url.search && !req.headers.has('x-admin-hash')) { event.respondWith(dataResponse(req, url)); return; }
    if (url.pathname.startsWith('/api/')) return; // AI·저장·로그인 등: 담지 않음
    if (/^\/assets\/.+\.(js|css|png)$/.test(url.pathname) || url.pathname === '/manifest.webmanifest') {
      event.respondWith(shellResponse(req, url.pathname));
    }
    return;
  }
  if (VENDOR.includes(req.url)) { event.respondWith(cacheFirst(SHELL, req, req.url)); return; }
  if (FONT_HOSTS.includes(url.hostname)) { event.respondWith(cacheFirst(FONT, req, req.url)); return; }
  if (req.url.startsWith(IMG_PREFIX)) { event.respondWith(imageResponse(req)); return; }
});

function withTimeout(p, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    p.then(v => { clearTimeout(t); resolve(v); }, e => { clearTimeout(t); reject(e); });
  });
}

// 인터넷 먼저. 늦으면(3초) 저장본을 먼저 보여 주고 받은 건 저장만 해 둔다.
async function shellNetworkFirst(key, netP) {
  const c = await caches.open(SHELL);
  const saving = putIfGood(c, key, netP);
  try {
    const res = await withTimeout(netP, SHELL_TIMEOUT);
    if (res && (res.ok || res.type === 'opaqueredirect')) return res; // /index.html → / 308 은 그대로 따라감
    throw new Error('bad');
  } catch (e) {
    const hit = await c.match(key);
    if (hit) return hit;
    const res = await saving; // 저장본이 없으면 끝까지 기다림
    if (res) return res;
    throw e;
  }
}

async function navResponse(req, url) {
  if (isIndexNav(url)) {
    try { return await shellNetworkFirst('/', fetch(req)); }
    catch (e) { return offlinePage(); }
  }
  // 다른 화면(게임·둘러보기·마이페이지 등)은 인터넷이 필요
  try { return await fetch(req); }
  catch (e) { return offlinePage(); }
}

async function shellResponse(req, path) {
  try { return await shellNetworkFirst(path, fetch(req)); }
  catch (e) { return new Response('', { status: 504 }); }
}

async function dataResponse(req, url) {
  const c = await caches.open(DATA);
  try {
    const res = await fetch(req);
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.ok && !ct.includes('html')) {
      const text = await res.clone().text();
      if (text.trim().startsWith('[')) {
        await c.put(url.pathname, res.clone());
        if (url.pathname === '/api/items') pruneImages(text);
      }
    }
    return res;
  } catch (e) {
    const hit = await c.match(url.pathname);
    if (hit) return hit;
    return new Response('[]', { status: 503, headers: { 'content-type': 'application/json', 'x-bold-offline': '1' } });
  }
}

// 더 이상 목록에 없는 그림은 저장본에서 지운다 (관리자가 바꾸거나 지운 그림)
async function pruneImages(text) {
  try {
    const rows = JSON.parse(text);
    const live = new Set(rows.map(r => r && r.src).filter(Boolean).map(s => s.split('?')[0]));
    const c = await caches.open(IMG);
    for (const r of await c.keys()) if (!live.has(r.url.split('?')[0])) await c.delete(r);
  } catch (e) {}
}

async function cacheFirst(name, req, key) {
  const c = await caches.open(name);
  const hit = await c.match(key);
  if (hit) return hit;
  const res = await fetch(req);
  if (res && (res.ok || res.type === 'opaque')) c.put(key, res.clone()).catch(() => {});
  return res;
}

// 그림은 항상 CORS 로 받아 담는다(불투명 응답은 캔버스·용량 계산에 불리). <img> 의 일반 요청에도 그대로 돌려줄 수 있다.
async function imageResponse(req) {
  const key = req.url;
  const c = await caches.open(IMG);
  const hit = await c.match(key);
  if (hit) return hit;
  try {
    const res = await fetch(key, { mode: 'cors', credentials: 'omit' });
    if (res.ok) c.put(key, res.clone()).catch(() => {});
    return res;
  } catch (e) {
    return fetch(req); // 마지막 시도(오프라인이면 실패 그대로)
  }
}

function offlinePage() {
  const html = '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>인터넷이 끊겼어요 — 볼드하다</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;' +
    'background:#111;color:#fff;font:16px/1.6 system-ui,sans-serif;text-align:center;padding:24px;box-sizing:border-box}' +
    '.b{max-width:360px}.e{font-size:56px}h1{color:#fbea1a;font-size:22px;margin:8px 0}a{display:inline-block;margin-top:16px;background:#a11cee;' +
    'color:#fff;text-decoration:none;padding:12px 20px;border-radius:12px;font-weight:700}</style></head><body><div class="b"><div class="e">📴</div>' +
    '<h1>인터넷이 끊겼어요</h1><p>이 화면은 인터넷이 연결되면 쓸 수 있어요.<br>그리기와 꾸미기는 지금도 할 수 있어요!</p>' +
    '<a href="/">🎨 그리기·꾸미기로 가기</a></div></body></html>';
  return new Response(html, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

// 화면에서 "오프라인 준비"로 그림을 미리 받을 때
self.addEventListener('message', event => {
  const d = event.data || {};
  if (d.type === 'bold-precache-images' && Array.isArray(d.urls)) {
    event.waitUntil(precacheImages(d.urls, event.source));
  }
});
async function precacheImages(urls, client) {
  const c = await caches.open(IMG);
  let done = 0, fail = 0, bytes = 0;
  const list = urls.filter(u => typeof u === 'string' && u.startsWith(IMG_PREFIX));
  const queue = list.slice();
  async function worker() {
    while (queue.length) {
      const u = queue.shift();
      try {
        let res = await c.match(u);
        if (!res) {
          res = await fetch(u, { mode: 'cors', credentials: 'omit' });
          if (!res.ok) throw new Error('bad');
          await c.put(u, res.clone());
        }
        bytes += +(res.headers.get('content-length') || 0);
      } catch (e) { fail++; }
      done++;
      if (client) client.postMessage({ type: 'bold-precache-progress', done, fail, total: list.length, bytes });
    }
  }
  await Promise.all([worker(), worker(), worker()]);
}
