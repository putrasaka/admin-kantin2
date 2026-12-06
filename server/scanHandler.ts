export type ScanEnv = {
  geminiApiKey?: string;
  geminiModel?: string;
};

export type ScanResult = {
  status: number;
  body: unknown;
};

type CatalogItem = {
  id: string;
  name: string;
  category: string;
};

const PROJECT_ID = 'kantin-mabit';
const JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const JWKS_TTL_MS = 60 * 60 * 1000;
const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const MIN_CONFIDENCE = 0.35;
const MAX_IMAGE_CHARS = 1_500_000;

type JsonWebKey = {
  kid?: string;
  kty?: string;
  n?: string;
  e?: string;
};

let jwksCache: { keys: JsonWebKey[]; fetchedAt: number } | null = null;
let jwksInFlight: Promise<JsonWebKey[] | null> | null = null;

function errorResult(status: number, error: string): ScanResult {
  return { status, body: { error } };
}

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function decodeBase64UrlJson(value: string): unknown {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(value)));
}

async function fetchJwks(forceRefresh: boolean): Promise<JsonWebKey[] | null> {
  if (!forceRefresh && jwksCache && Date.now() - jwksCache.fetchedAt < JWKS_TTL_MS) {
    return jwksCache.keys;
  }
  if (jwksInFlight) return jwksInFlight;

  jwksInFlight = (async () => {
    try {
      const response = await fetch(JWKS_URL, { cache: 'no-store' });
      if (!response.ok) {
        console.error(`[scan] JWKS HTTP ${response.status}`);
        return null;
      }
      const payload = (await response.json()) as { keys?: unknown };
      const keys = Array.isArray(payload.keys) ? (payload.keys as JsonWebKey[]) : [];
      if (keys.length === 0) return null;
      jwksCache = { keys, fetchedAt: Date.now() };
      return keys;
    } catch (error) {
      console.error('[scan] JWKS request failed', error);
      return null;
    } finally {
      jwksInFlight = null;
    }
  })();

  return jwksInFlight;
}

async function verifyIdToken(idToken: string): Promise<boolean> {
  try {
    const parts = idToken.split('.');
    if (parts.length !== 3) return false;
    const [encodedHeader, encodedPayload, encodedSignature] = parts;

    const header = decodeBase64UrlJson(encodedHeader) as { alg?: string; kid?: string };
    if (header.alg !== 'RS256' || !header.kid) return false;

    const payload = decodeBase64UrlJson(encodedPayload) as {
      aud?: string;
      iss?: string;
      exp?: string | number;
      sub?: string;
    };
    if (
      payload.aud !== PROJECT_ID ||
      payload.iss !== `https://securetoken.google.com/${PROJECT_ID}` ||
      !payload.sub ||
      Number(payload.exp) * 1000 <= Date.now()
    ) {
      return false;
    }

    let keys = await fetchJwks(false);
    let jwk = keys?.find((key) => key.kid === header.kid);
    if (!jwk) {
      keys = await fetchJwks(true);
      jwk = keys?.find((key) => key.kid === header.kid);
    }
    if (!jwk?.n || !jwk?.e) return false;

    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const signedData = new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`);
    const signature = base64UrlToBytes(encodedSignature);

    return await crypto.subtle.verify(
      { name: 'RSASSA-PKCS1-v1_5' },
      cryptoKey,
      signature,
      signedData,
    );
  } catch {
    return false;
  }
}

function parseRequest(
  body: unknown,
): { ok: true; imageBase64: string; catalog: CatalogItem[] } | { ok: false; result: ScanResult } {
  if (!body || typeof body !== 'object') {
    return { ok: false, result: errorResult(400, 'Permintaan tidak valid.') };
  }
  const raw = body as Record<string, unknown>;
  const imageBase64 = raw.imageBase64;
  if (typeof imageBase64 !== 'string') {
    return { ok: false, result: errorResult(400, 'Gambar tidak valid.') };
  }
  if (imageBase64.length > MAX_IMAGE_CHARS) {
    return { ok: false, result: errorResult(413, 'Ukuran gambar terlalu besar.') };
  }
  if (imageBase64.length < 100) {
    return { ok: false, result: errorResult(400, 'Gambar tidak valid.') };
  }
  if (raw.mimeType !== 'image/jpeg') {
    return { ok: false, result: errorResult(400, 'Format gambar harus JPEG.') };
  }
  if (!Array.isArray(raw.products) || raw.products.length < 1 || raw.products.length > 200) {
    return { ok: false, result: errorResult(400, 'Daftar produk tidak valid.') };
  }

  const catalog: CatalogItem[] = [];
  for (const item of raw.products) {
    if (!item || typeof item !== 'object') {
      return { ok: false, result: errorResult(400, 'Daftar produk tidak valid.') };
    }
    const entry = item as Record<string, unknown>;
    if (
      typeof entry.id !== 'string' ||
      typeof entry.name !== 'string' ||
      typeof entry.category !== 'string'
    ) {
      return { ok: false, result: errorResult(400, 'Daftar produk tidak valid.') };
    }
    const id = entry.id.trim();
    const name = entry.name.trim().slice(0, 120);
    const category = entry.category.trim().slice(0, 120);
    if (!id || !name) {
      return { ok: false, result: errorResult(400, 'Daftar produk tidak valid.') };
    }
    catalog.push({ id, name, category });
  }

  return { ok: true, imageBase64, catalog };
}

function buildPrompt(catalog: CatalogItem[]): string {
  return [
    'Anda adalah pengenal produk untuk kantin sekolah/madrasah.',
    'Perhatikan produk utama pada foto dan pilih TEPAT SATU produk dari katalog di bawah yang paling cocok.',
    'Abaikan tulisan, orang, dan latar belakang. Fokus pada bentuk, warna, dan kemasan produk.',
    'Jika produk tidak ada di katalog atau Anda tidak yakin, kosongkan productId.',
    'Balas hanya dengan JSON berisi productId dan confidence (angka 0 sampai 1).',
    'Katalog produk:',
    JSON.stringify(catalog),
  ].join('\n');
}

function extractCandidateText(data: unknown): string {
  const root = (data ?? {}) as Record<string, unknown>;
  const candidates = Array.isArray(root.candidates) ? root.candidates : [];
  const first = (candidates[0] ?? {}) as Record<string, unknown>;
  const content = (first.content ?? {}) as Record<string, unknown>;
  const parts = Array.isArray(content.parts) ? content.parts : [];
  return parts
    .map((part) => {
      if (part && typeof part === 'object') {
        const record = part as Record<string, unknown>;
        if (record.thought === true) return '';
        const text = record.text;
        if (typeof text === 'string') return text;
      }
      return '';
    })
    .join('');
}

async function recognizeProduct(
  imageBase64: string,
  catalog: CatalogItem[],
  env: ScanEnv,
): Promise<ScanResult> {
  const apiKey = env.geminiApiKey;
  if (!apiKey) {
    return errorResult(500, 'GEMINI_API_KEY belum diatur di server.');
  }
  const model = env.geminiModel?.trim() || DEFAULT_MODEL;

  const requestBody = {
    contents: [
      {
        role: 'user',
        parts: [
          { text: buildPrompt(catalog) },
          { inline_data: { mime_type: 'image/jpeg', data: imageBase64 } },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      maxOutputTokens: 200,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          productId: { type: 'STRING' },
          confidence: { type: 'NUMBER' },
        },
        required: ['productId', 'confidence'],
      },
    },
  };

  let response: Response;
  try {
    response = await fetch(
      `${GEMINI_BASE_URL}/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(requestBody),
      },
    );
  } catch (error) {
    console.error('[scan] Gemini request failed', error);
    return errorResult(502, 'Gagal menghubungi layanan AI. Coba lagi.');
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    console.error(
      `[scan] Gemini HTTP ${response.status}${detail ? `: ${detail.slice(0, 300)}` : ''}`,
    );
    return errorResult(502, 'Gagal menghubungi layanan AI. Coba lagi.');
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    return errorResult(502, 'AI tidak mengembalikan hasil yang valid.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(extractCandidateText(data));
  } catch {
    return errorResult(502, 'AI tidak mengembalikan hasil yang valid.');
  }

  const parsedObject = (parsed ?? {}) as Record<string, unknown>;
  const rawProductId =
    typeof parsedObject.productId === 'string' ? parsedObject.productId.trim() : '';
  const confidenceValue = Number(parsedObject.confidence);
  const confidence = Number.isFinite(confidenceValue)
    ? Math.min(1, Math.max(0, confidenceValue))
    : 0;
  const match = rawProductId ? catalog.find((item) => item.id === rawProductId) : undefined;
  const productId = match && confidence >= MIN_CONFIDENCE ? match.id : null;

  return { status: 200, body: { productId, confidence } };
}

export async function handleScan(
  body: unknown,
  idToken: string,
  env: ScanEnv,
): Promise<ScanResult> {
  const isAuthenticated = await verifyIdToken(idToken);
  if (!isAuthenticated) {
    return errorResult(401, 'Sesi login tidak valid. Silakan masuk ulang.');
  }
  if (!env.geminiApiKey) {
    return errorResult(500, 'GEMINI_API_KEY belum diatur di server.');
  }
  const parsed = parseRequest(body);
  if (!parsed.ok) return parsed.result;
  return recognizeProduct(parsed.imageBase64, parsed.catalog, env);
}
