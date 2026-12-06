import { handleScan } from '../server/scanHandler';

export const config = { runtime: 'edge' };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return json(405, { error: 'Metode tidak didukung.' });
  }

  const authHeader = req.headers.get('authorization') ?? '';
  const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: 'Permintaan tidak valid.' });
  }

  const result = await handleScan(body, idToken, {
    geminiApiKey: process.env.GEMINI_API_KEY,
    geminiModel: process.env.GEMINI_MODEL,
  });
  return json(result.status, result.body);
}
