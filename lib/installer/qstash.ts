import { fetchWithTimeout } from './fetch-with-timeout';
import { normalizeToken } from './types';

const FALLBACK_QSTASH_URLS = [
  'https://qstash-us-east-1.upstash.io',
  'https://qstash.upstash.io',
  'https://qstash-eu-central-1.upstash.io',
] as const;

export type ValidateQStashResult =
  | { ok: true; baseUrl: string; normalizedToken: string }
  | { ok: false; status: number; error: string };

/**
 * Normaliza o token QStash colado pelo usuário:
 * remove espaços, prefixo opcional `QSTASH_TOKEN=` e aspas/crases.
 */
export function normalizeQStashToken(raw: string): string {
  const trimmed = raw.trim();
  const withoutPrefix = trimmed.replace(/^QSTASH_TOKEN\s*=\s*/i, '');
  return normalizeToken(withoutPrefix);
}

function tryDecodeJsonPayload(segment: string): Record<string, unknown> | null {
  if (!segment) return null;
  try {
    const jsonText = Buffer.from(segment, 'base64url').toString('utf8');
    const parsed = JSON.parse(jsonText);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function extractUrlsFromPayload(payload: Record<string, unknown> | null): string[] {
  if (!payload) return [];
  const urls: string[] = [];

  if (typeof payload.iss === 'string' && payload.iss.startsWith('https://')) {
    try {
      const parsed = new URL(payload.iss);
      if (parsed.hostname.endsWith('.upstash.io')) {
        urls.push(parsed.origin);
      }
    } catch {
      // Ignora iss inválido
    }
  }

  const regionRaw = payload.Region ?? payload.region;
  if (typeof regionRaw === 'string' && /^[a-z0-9-]+$/i.test(regionRaw.trim())) {
    urls.push(`https://qstash-${regionRaw.trim().toLowerCase()}.upstash.io`);
  }

  return urls;
}

/**
 * Resolve URLs candidatas do QStash a partir de tokens JWT ou JSON base64
 * da Upstash, mantendo fallbacks regionais padrão em ordem deduplicada.
 */
export function resolveQStashCandidateUrls(rawToken: string): string[] {
  const normalized = normalizeQStashToken(rawToken);
  const candidates: string[] = [];

  // Formato 1: Token padrão da Upstash (JSON inteiro em base64)
  candidates.push(...extractUrlsFromPayload(tryDecodeJsonPayload(normalized)));

  // Formato 2: JWT (header.payload.signature)
  const parts = normalized.split('.');
  if (parts.length === 3 && parts[1]) {
    candidates.push(...extractUrlsFromPayload(tryDecodeJsonPayload(parts[1])));
  }

  candidates.push(...FALLBACK_QSTASH_URLS);

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const url of candidates) {
    if (!seen.has(url)) {
      seen.add(url);
      unique.push(url);
    }
  }
  return unique;
}

/**
 * Valida o token QStash testando a região detectada e fallbacks padrão da Upstash.
 */
export async function validateQStashToken(
  rawToken: string
): Promise<ValidateQStashResult> {
  const normalizedToken = normalizeQStashToken(rawToken);
  if (!normalizedToken) {
    return {
      ok: false,
      status: 400,
      error: 'Token QStash é obrigatório',
    };
  }

  const candidateUrls = resolveQStashCandidateUrls(normalizedToken);
  let sawUnauthorized = false;
  let lastStatus = 0;
  let lastDetail = '';

  for (const baseUrl of candidateUrls) {
    try {
      const res = await fetchWithTimeout(`${baseUrl}/v2/schedules`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${normalizedToken}`,
        },
      });

      if (res.ok) {
        return {
          ok: true,
          baseUrl,
          normalizedToken,
        };
      }

      lastStatus = res.status;
      if (res.status === 401 || res.status === 403) {
        sawUnauthorized = true;
      }

      const detailText = (await res.text().catch(() => '')).trim();
      if (detailText) {
        lastDetail = detailText.slice(0, 200);
      }
    } catch (err) {
      lastDetail = err instanceof Error ? err.message : 'erro de rede';
    }
  }

  if (sawUnauthorized) {
    return {
      ok: false,
      status: 401,
      error:
        'Token QStash inválido. Verifique se criou o QStash na região US-East-1 no Upstash e copiou o QSTASH_TOKEN sem aspas.',
    };
  }

  return {
    ok: false,
    status: lastStatus || 502,
    error: `Erro ao validar token QStash (HTTP ${lastStatus || 'network'}): ${
      lastDetail || 'falha de comunicação com Upstash'
    }`,
  };
}
