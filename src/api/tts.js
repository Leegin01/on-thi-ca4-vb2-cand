import { metric } from '@vercel/functions';
import { CORS_HEADERS, jsonResponse, optionsResponse } from './_lib/http.js';

const TTS_CORS_HEADERS = {
  ...CORS_HEADERS,
  'Access-Control-Expose-Headers': 'X-TTS-Provider, X-TTS-Region, X-TTS-Gender, X-TTS-Fallback-Region, X-TTS-Fallback-Voice, X-TTS-Voice'
};

const VALID_REGIONS = new Set(['north', 'central', 'south']);

const VIETTEL_VOICES = {
  north: { female: 'hn-quynhanh', male: 'hn-tienquan' },
  central: { female: 'hue-maingoc', male: 'hue-baoquoc' },
  south: { female: 'hcm-diemmy', male: 'hcm-minhquan' }
};

const FPT_VOICES = {
  north: { female: 'banmai', male: 'leminh' },
  central: { female: 'myan', male: 'giahuy' },
  south: { female: 'lannhi', male: 'minhquang' }
};

function normalizeRegion(raw) {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'bac' || v === 'hn' || v === 'hanoi' || v === 'north') return 'north';
  if (v === 'trung' || v === 'hue' || v === 'danang' || v === 'central') return 'central';
  if (v === 'nam' || v === 'hcm' || v === 'saigon' || v === 'south') return 'south';
  return 'north';
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: TTS_CORS_HEADERS });
}

async function fetchViettelTtsAudio(text, region, gender, speed) {
  const token = process.env.VIETTEL_AI_TOKEN || process.env.VIETTEL_TTS_TOKEN || '';
  if (!token) return null;
  const map = VIETTEL_VOICES[region] || VIETTEL_VOICES.north;
  const voice = gender === 'male' ? map.male : map.female;
  const safeSpeed = Math.max(0.8, Math.min(1.2, Number(speed) || 1));
  try {
    const res = await fetch('https://viettelai.vn/tts/speech_synthesis', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        accept: '*/*'
      },
      body: JSON.stringify({
        text,
        token,
        voice,
        speed: safeSpeed,
        tts_return_option: 3,
        without_filter: false
      }),
      signal: AbortSignal.timeout(9000)
    });
    const ct = res.headers.get('content-type') || '';
    if (res.ok && (ct.includes('audio') || ct.includes('octet-stream'))) {
      const buf = await res.arrayBuffer();
      if (buf.byteLength > 256) {
        return { buf, provider: 'viettel', voice, nativeRegion: true };
      }
    }
  } catch {
    // Fallback to next provider
  }
  return null;
}

async function fetchFptTtsAudio(text, region, gender, speed) {
  const apiKey = process.env.FPT_AI_API_KEY || process.env.FPT_TTS_API_KEY || '';
  if (!apiKey || text.length < 3) return null;
  const map = FPT_VOICES[region] || FPT_VOICES.north;
  const voice = gender === 'male' ? map.male : map.female;
  const numSpeed = Number(speed) || 1;
  const fptSpeed = numSpeed >= 1.25 ? 2 : numSpeed >= 1.1 ? 1 : numSpeed <= 0.9 ? -1 : 0;
  try {
    const res = await fetch('https://api.fpt.ai/hmi/tts/v5', {
      method: 'POST',
      headers: {
        api_key: apiKey,
        voice,
        speed: String(fptSpeed),
        format: 'mp3',
        'Cache-Control': 'no-cache'
      },
      body: text,
      signal: AbortSignal.timeout(7000)
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    const asyncUrl = data && (data.async || data.message);
    if (!asyncUrl || !String(asyncUrl).startsWith('http')) return null;

    // Poll briefly for generated MP3 (FPT async usually finishes in 1–4s for short chunks)
    for (let attempt = 0; attempt < 5; attempt++) {
      await new Promise((r) => setTimeout(r, 900 + attempt * 350));
      try {
        const audioRes = await fetch(asyncUrl, { signal: AbortSignal.timeout(5000) });
        if (audioRes.ok) {
          const buf = await audioRes.arrayBuffer();
          if (buf.byteLength > 256) {
            return { buf, provider: 'fpt', voice, nativeRegion: true };
          }
        }
      } catch {
        // Retry
      }
    }
  } catch {
    // Fallback to next provider
  }
  return null;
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
          return { buf, provider: 'google', voice: 'vi-standard', nativeRegion: false };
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
    const hasViettel = Boolean(process.env.VIETTEL_AI_TOKEN || process.env.VIETTEL_TTS_TOKEN);
    const hasFpt = Boolean(process.env.FPT_AI_API_KEY || process.env.FPT_TTS_API_KEY);

    if (url.searchParams.get('mode') === 'status') {
      const nativeRegional = hasViettel || hasFpt;
      return jsonResponse(
        {
          ok: true,
          providers: {
            viettel: hasViettel,
            fpt: hasFpt,
            google: true
          },
          nativeRegional,
          nativeVoices: {
            north: { female: nativeRegional || true, male: nativeRegional },
            central: { female: nativeRegional, male: nativeRegional },
            south: { female: nativeRegional, male: nativeRegional }
          },
          regions: {
            north: { label: 'Miền Bắc (Hà Nội)', native: nativeRegional },
            central: { label: 'Miền Trung (Huế)', native: nativeRegional },
            south: { label: 'Miền Nam (TP.HCM)', native: nativeRegional }
          }
        },
        200,
        TTS_CORS_HEADERS
      );
    }

    const rawQ = String(url.searchParams.get('q') || '').replace(/\s+/g, ' ').trim();
    if (!rawQ) {
      return jsonResponse({ ok: false, error: 'Thiếu nội dung văn bản cần đọc.' }, 400, TTS_CORS_HEADERS);
    }

    const regionParam = normalizeRegion(url.searchParams.get('region'));
    const region = VALID_REGIONS.has(regionParam) ? regionParam : 'north';
    const gender = url.searchParams.get('gender') === 'male' ? 'male' : 'female';
    const speed = Number(url.searchParams.get('speed')) || 1;

    let text = rawQ.slice(0, 198);
    if (rawQ.length > 198) {
      const lastSpace = text.lastIndexOf(' ');
      if (lastSpace > 80) text = text.slice(0, lastSpace);
    }

    let result = null;
    if (hasViettel) {
      result = await fetchViettelTtsAudio(text, region, gender, speed);
    }
    if (!result && hasFpt) {
      result = await fetchFptTtsAudio(text, region, gender, speed);
    }
    if (!result) {
      result = await fetchGoogleTtsAudio(text);
    }

    if (!result) {
      metric('ca4.tts.synthesize', 1, { outcome: 'upstream_error', region });
      return jsonResponse(
        { ok: false, error: 'Không thể tổng hợp giọng đọc tiếng Việt lúc này.' },
        502,
        TTS_CORS_HEADERS
      );
    }

    const isVoiceFallback = !result.nativeRegion && (region !== 'north' || gender === 'male');
    const isRegionFallback = !result.nativeRegion && region !== 'north';
    metric('ca4.tts.synthesize', 1, { outcome: 'success', provider: result.provider, region, gender });
    return new Response(result.buf, {
      status: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'public, max-age=86400, s-maxage=604800',
        'X-TTS-Provider': result.provider,
        'X-TTS-Region': region,
        'X-TTS-Gender': gender,
        'X-TTS-Voice': result.voice,
        'X-TTS-Fallback-Region': isRegionFallback ? '1' : '0',
        'X-TTS-Fallback-Voice': isVoiceFallback ? '1' : '0',
        ...TTS_CORS_HEADERS
      }
    });
  } catch (err) {
    console.error('tts GET error:', err);
    metric('ca4.tts.synthesize', 1, { outcome: 'error' });
    return jsonResponse({ ok: false, error: 'Lỗi máy chủ đọc giọng nói.' }, 500, TTS_CORS_HEADERS);
  } finally {
    metric('ca4.tts.duration_ms', performance.now() - startedAt);
  }
}
