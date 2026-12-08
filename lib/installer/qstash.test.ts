import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  normalizeQStashToken,
  resolveQStashCandidateUrls,
  validateQStashToken,
} from '@/lib/installer/qstash';

function b64url(obj: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
}

describe('lib/installer/qstash', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('normalizeQStashToken', () => {
    it('remove espaços, aspas e prefixo QSTASH_TOKEN=', () => {
      expect(normalizeQStashToken('  QSTASH_TOKEN="eyJabc.def.ghi"  ')).toBe(
        'eyJabc.def.ghi'
      );
      expect(normalizeQStashToken(" 'qstash_token_123' ")).toBe('qstash_token_123');
    });
  });

  describe('resolveQStashCandidateUrls', () => {
    it('detecta região de token base64 JSON padrão da Upstash (us-east-1 e eu-central-1)', () => {
      const tokenUs = b64url({
        UserID: 'u1',
        Password: 'p1',
        Region: 'us-east-1',
      });
      const urlsUs = resolveQStashCandidateUrls(tokenUs);
      expect(urlsUs[0]).toBe('https://qstash-us-east-1.upstash.io');
      expect(urlsUs).toContain('https://qstash.upstash.io');

      const tokenEu = b64url({
        UserID: 'u2',
        Password: 'p2',
        Region: 'eu-central-1',
      });
      const urlsEu = resolveQStashCandidateUrls(tokenEu);
      expect(urlsEu[0]).toBe('https://qstash-eu-central-1.upstash.io');
      expect(urlsEu).toContain('https://qstash-us-east-1.upstash.io');
    });

    it('usa iss apenas quando é URL https válida da Upstash e ignora iss não-URL', () => {
      const header = b64url({ alg: 'HS256', typ: 'JWT' });
      const validIssToken = `${header}.${b64url({
        iss: 'https://qstash-us-east-1.upstash.io/v2',
      })}.sig`;
      expect(resolveQStashCandidateUrls(validIssToken)[0]).toBe(
        'https://qstash-us-east-1.upstash.io'
      );

      const nonUrlIssToken = `${header}.${b64url({ iss: 'Upstash' })}.sig`;
      const urls = resolveQStashCandidateUrls(nonUrlIssToken);
      expect(urls[0]).toBe('https://qstash-us-east-1.upstash.io');
      expect(urls.every((u) => u.startsWith('https://'))).toBe(true);
    });
  });

  describe('validateQStashToken', () => {
    it('valida com sucesso no endpoint primário US-East-1', async () => {
      const token = b64url({ UserID: 'u', Password: 'p', Region: 'us-east-1' });
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify([]), { status: 200 })
      );
      vi.stubGlobal('fetch', fetchMock);

      const res = await validateQStashToken(`"${token}"`);
      expect(res).toEqual({
        ok: true,
        baseUrl: 'https://qstash-us-east-1.upstash.io',
        normalizedToken: token,
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0][0]).toBe(
        'https://qstash-us-east-1.upstash.io/v2/schedules'
      );
    });

    it('faz fallback para endpoint secundário quando o primeiro falha', async () => {
      const token = b64url({ UserID: 'u', Password: 'p', Region: 'us-east-1' });
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response('unauthorized', { status: 401 }))
        .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));
      vi.stubGlobal('fetch', fetchMock);

      const res = await validateQStashToken(token);
      expect(res).toEqual({
        ok: true,
        baseUrl: 'https://qstash.upstash.io',
        normalizedToken: token,
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('retorna erro 401 claro quando todos os endpoints rejeitam o token', async () => {
      const fetchMock = vi.fn().mockImplementation(
        async () => new Response('invalid token', { status: 401 })
      );
      vi.stubGlobal('fetch', fetchMock);

      const res = await validateQStashToken('eyJinvalid.payload.sig');
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.status).toBe(401);
        expect(res.error).toContain('Token QStash inválido');
      }
    });
  });
});
