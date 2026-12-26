import { metric } from '@vercel/functions';
import { CORS_HEADERS, jsonResponse, optionsResponse } from './_lib/http.js';

export function OPTIONS() {
  return optionsResponse();
}

async function fetchGoogleTtsAudio(text) {
  const encoded = encodeURIComponent(text);
  const endpoints = [
    `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl=vi&ttsspeed=1&total=1&idx=0&textlen=${text.length}&q=${encoded}`,
    `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=vi&total=1&idx=0&textlen=${text.length}&q=${encoded}`,
    `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=dict-chrome-ex&tl=vi&q=${encoded}`,
    `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl=vi-VN&ttsspeed=1&total=1&idx=0&textlen=${text.length}&q=${encoded}`
  ];

  for (const url of endpoints) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
          Referer: 'https://translate.google.com/',
          Accept: 'audio/mpeg,audio/*;q=0.9,*/*;q=0.8'
        },
        signal: AbortSignal.timeout(8000)
      });
      if (res.ok) {
        const buf = await res.arrayBuffer();
        if (buf.byteLength > 256) {
          return buf;
        }
      }
    } catch {
      // Try next endpoint
    }
  }
  return null;
}

export async function GET(request) {
  const startedAt = performance.now();
  try {
    const url = new URL(request.url);
    const rawQ = String(url.searchParams.get('q') || '')
      .replace(/[\x00-\x1F\x7F]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!rawQ) {
      return jsonResponse({ ok: false, error: 'Thiếu nội dung văn bản cần đọc.' }, 400);
    }
    let text = rawQ.slice(0, 198);
    if (rawQ.length > 198) {
      const lastSpace = text.lastIndexOf(' ');
      if (lastSpace > 80) text = text.slice(0, lastSpace);
    }
    const audioBuf = await fetchGoogleTtsAudio(text);
    if (!audioBuf) {
      metric('ca4.tts.synthesize', 1, { outcome: 'upstream_error' });
      return jsonResponse({ ok: false, error: 'Không thể tổng hợp giọng đọc tiếng Việt.' }, 502);
    }

    metric('ca4.tts.synthesize', 1, { outcome: 'success' });
    return new Response(audioBuf, {
      status: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=2592000',
        ...CORS_HEADERS
      }
    });
  } catch (err) {
    console.error('tts GET error:', err);
    metric('ca4.tts.synthesize', 1, { outcome: 'error' });
    return jsonResponse({ ok: false, error: 'Lỗi máy chủ đọc giọng nói.' }, 500);
  } finally {
    metric('ca4.tts.duration_ms', performance.now() - startedAt);
  }
}
