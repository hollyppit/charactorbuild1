// 이미지 생성 공통: 1순위 OpenAI(gpt-image-2.6-sunburst) → 실패하면 Gemini 로 폴백
//  images: [{ mime: 'image/png', data: '<base64>' }]  (없으면 글만으로 새로 그림)
//  성공하면 { image: 'data:...;base64,...', engine }, 모두 실패하면 Error(message = 모인 오류)

// gpt-image-1 은 2026-10-23 에 OpenAI 가 종료함 → 후속 모델 (크기·quality·b64_json 그대로 됨)
export const OPENAI_IMAGE_MODEL = 'gpt-image-2.6-sunburst';
// 비용 조절: low | medium | high (auto 는 high 로 그려질 수 있어 비쌈)
export const OPENAI_IMAGE_QUALITY = 'medium';
export const GEMINI_IMAGE_MODELS = ['gemini-3.1-flash-image-preview', 'gemini-2.5-flash-image'];

function toBlob(im) {
  const bin = atob(im.data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: im.mime });
}

// OpenAI 한 번 시도. size: '1024x1536'(세로) | '1536x1024'(가로) | '1024x1024'
export async function openaiImage({ key, prompt, images = [], size }) {
  if (!key) throw new Error('[openai] 키 없음');
  const text = String(prompt).slice(0, 30000);
  let res;
  if (images.length) {
    const fd = new FormData();
    images.forEach((im, i) => {
      const ext = im.mime.includes('png') ? 'png' : im.mime.includes('webp') ? 'webp' : 'jpg';
      fd.append(images.length > 1 ? 'image[]' : 'image', toBlob(im), `ref${i}.${ext}`);
    });
    fd.append('prompt', text);
    fd.append('model', OPENAI_IMAGE_MODEL);
    fd.append('size', size);
    fd.append('quality', OPENAI_IMAGE_QUALITY);
    fd.append('n', '1');
    res = await fetch('https://api.openai.com/v1/images/edits', {
      method: 'POST', headers: { 'Authorization': `Bearer ${key}` }, body: fd,
    });
  } else {
    res = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}` },
      body: JSON.stringify({ model: OPENAI_IMAGE_MODEL, prompt: text, size, quality: OPENAI_IMAGE_QUALITY, n: 1 }),
    });
  }
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`[openai] ${res.status}: ${t.slice(0, 300)}`);
  }
  const b64 = (await res.json()).data?.[0]?.b64_json;
  if (!b64) throw new Error('[openai] 이미지 데이터 없음');
  return { image: `data:image/png;base64,${b64}`, engine: 'openai' };
}

// Gemini 모델 하나 시도. aspect: '3:4' | '4:3' 등
export async function geminiImage({ key, model, prompt, images = [], aspect }) {
  if (!key) throw new Error(`[${model}] 키 없음`);
  const parts = images.map(im => ({ inlineData: { mimeType: im.mime, data: im.data } }));
  parts.push({ text: prompt });
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: aspect } },
    }),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`[${model}] ${res.status}: ${t.slice(0, 300)}`);
  }
  const data = await res.json();
  const img = (data.candidates?.[0]?.content?.parts || []).find(p => p.inlineData?.mimeType?.startsWith('image/'));
  if (!img) throw new Error(`[${model}] 이미지 데이터 없음`);
  return { image: `data:${img.inlineData.mimeType};base64,${img.inlineData.data}`, engine: 'gemini' };
}

// OpenAI → Gemini 모델들(차례로). 비용을 아끼려고 동시에 부르지 않는다.
export async function generateImage({ openaiKey, geminiKey, prompt, images = [], size, aspect }) {
  const errors = [];
  try { return await openaiImage({ key: openaiKey, prompt, images, size }); }
  catch (e) { errors.push(e.message); console.warn('OpenAI 이미지 실패, Gemini 로 폴백:', e.message); }
  for (const model of GEMINI_IMAGE_MODELS) {
    try { return await geminiImage({ key: geminiKey, model, prompt, images, aspect }); }
    catch (e) { errors.push(e.message); }
  }
  const err = new Error(errors.join(' | '));
  err.depleted = /credits are depleted/i.test(err.message);
  return Promise.reject(err);
}
