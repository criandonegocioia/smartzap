import { describe, it, expect, vi } from 'vitest'
import { createHmac } from 'node:crypto'
import {
  isValidHubSignature,
  verifyMetaWebhookRequest,
  WEBHOOK_NO_SECRET_LOG,
} from './webhook-signature'

/**
 * Testa a verificação de assinatura do webhook Meta (lib/webhook-signature.ts),
 * usada por app/api/webhook/route.ts.
 *
 * Referencia: https://developers.facebook.com/docs/graph-api/webhooks/getting-started
 */

// Helper: gera assinatura HMAC-SHA256 valida
function generateValidSignature(secret: string, body: string): string {
  return `sha256=${createHmac('sha256', secret).update(body, 'utf8').digest('hex')}`
}

function silentLogger() {
  return { warn: vi.fn(), error: vi.fn() }
}

describe('webhook signature verification', () => {
  const APP_SECRET = 'test-meta-app-secret-12345'
  const VALID_BODY = JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [{ id: '123', changes: [] }],
  })

  describe('isValidHubSignature — assinatura valida', () => {
    it('deve aceitar assinatura HMAC-SHA256 correta', () => {
      const signature = generateValidSignature(APP_SECRET, VALID_BODY)
      expect(
        isValidHubSignature({ appSecret: APP_SECRET, rawBody: VALID_BODY, signatureHeader: signature })
      ).toBe(true)
    })

    it('deve aceitar assinatura para body vazio', () => {
      const signature = generateValidSignature(APP_SECRET, '')
      expect(isValidHubSignature({ appSecret: APP_SECRET, rawBody: '', signatureHeader: signature })).toBe(true)
    })

    it('deve aceitar assinatura para body com caracteres unicode', () => {
      const unicodeBody = JSON.stringify({ message: 'Olá, como você está? 🇧🇷' })
      const signature = generateValidSignature(APP_SECRET, unicodeBody)
      expect(
        isValidHubSignature({ appSecret: APP_SECRET, rawBody: unicodeBody, signatureHeader: signature })
      ).toBe(true)
    })
  })

  describe('isValidHubSignature — assinatura invalida', () => {
    it('deve rejeitar assinatura incorreta', () => {
      expect(
        isValidHubSignature({
          appSecret: APP_SECRET,
          rawBody: VALID_BODY,
          signatureHeader: 'sha256=0000000000000000000000000000000000000000000000000000000000000000',
        })
      ).toBe(false)
    })

    it('deve rejeitar header sem prefixo sha256=', () => {
      const withoutPrefix = generateValidSignature(APP_SECRET, VALID_BODY).replace('sha256=', '')
      expect(
        isValidHubSignature({ appSecret: APP_SECRET, rawBody: VALID_BODY, signatureHeader: withoutPrefix })
      ).toBe(false)
    })

    it('deve rejeitar header vazio ou ausente', () => {
      expect(isValidHubSignature({ appSecret: APP_SECRET, rawBody: VALID_BODY, signatureHeader: '' })).toBe(false)
      expect(isValidHubSignature({ appSecret: APP_SECRET, rawBody: VALID_BODY, signatureHeader: null })).toBe(false)
    })

    it('deve rejeitar quando body foi alterado', () => {
      const signature = generateValidSignature(APP_SECRET, VALID_BODY)
      expect(
        isValidHubSignature({ appSecret: APP_SECRET, rawBody: VALID_BODY + ' tampered', signatureHeader: signature })
      ).toBe(false)
    })

    it('deve rejeitar quando secret e diferente', () => {
      const signature = generateValidSignature('wrong-secret', VALID_BODY)
      expect(
        isValidHubSignature({ appSecret: APP_SECRET, rawBody: VALID_BODY, signatureHeader: signature })
      ).toBe(false)
    })

    it('deve rejeitar assinatura com comprimento diferente', () => {
      expect(
        isValidHubSignature({ appSecret: APP_SECRET, rawBody: VALID_BODY, signatureHeader: 'sha256=abc' })
      ).toBe(false)
    })

    it('deve rejeitar quando o secret esta vazio ou so com espacos', () => {
      expect(isValidHubSignature({ appSecret: '', rawBody: VALID_BODY, signatureHeader: 'sha256=x' })).toBe(false)
      expect(isValidHubSignature({ appSecret: '   ', rawBody: VALID_BODY, signatureHeader: 'sha256=x' })).toBe(false)
    })
  })

  describe('verifyMetaWebhookRequest — fail-closed (RN-11)', () => {
    it('secret so no banco + sem header → rejeita', async () => {
      const result = await verifyMetaWebhookRequest({
        rawBody: VALID_BODY,
        signatureHeader: null,
        getDbSecret: async () => APP_SECRET,
        env: {},
        logger: silentLogger(),
      })
      expect(result).toEqual({ ok: false, reason: 'invalid_signature' })
    })

    it('secret no banco + HMAC valido → aceita', async () => {
      const result = await verifyMetaWebhookRequest({
        rawBody: VALID_BODY,
        signatureHeader: generateValidSignature(APP_SECRET, VALID_BODY),
        getDbSecret: async () => APP_SECRET,
        env: {},
        logger: silentLogger(),
      })
      expect(result).toEqual({ ok: true, mode: 'verified' })
    })

    it('banco tem prioridade sobre o env', async () => {
      const env = { META_APP_SECRET: 'env-secret' }
      const signedWithEnv = await verifyMetaWebhookRequest({
        rawBody: VALID_BODY,
        signatureHeader: generateValidSignature('env-secret', VALID_BODY),
        getDbSecret: async () => APP_SECRET,
        env,
        logger: silentLogger(),
      })
      expect(signedWithEnv.ok).toBe(false)
    })

    it('sem secret no banco → usa META_APP_SECRET do env', async () => {
      const result = await verifyMetaWebhookRequest({
        rawBody: VALID_BODY,
        signatureHeader: generateValidSignature('env-secret', VALID_BODY),
        getDbSecret: async () => null,
        env: { META_APP_SECRET: 'env-secret' },
        logger: silentLogger(),
      })
      expect(result).toEqual({ ok: true, mode: 'verified' })
    })

    it('falha ao ler o banco → cai para o env', async () => {
      const result = await verifyMetaWebhookRequest({
        rawBody: VALID_BODY,
        signatureHeader: generateValidSignature('env-secret', VALID_BODY),
        getDbSecret: async () => {
          throw new Error('db down')
        },
        env: { META_APP_SECRET: 'env-secret' },
        logger: silentLogger(),
      })
      expect(result.ok).toBe(true)
    })

    it('sem secret em lugar nenhum → rejeita e registra "webhook sem segredo configurado"', async () => {
      const logger = silentLogger()
      const result = await verifyMetaWebhookRequest({
        rawBody: VALID_BODY,
        signatureHeader: '',
        getDbSecret: async () => '   ',
        env: {},
        logger,
      })
      expect(result).toEqual({ ok: false, reason: 'no_secret' })
      expect(WEBHOOK_NO_SECRET_LOG).toBe('webhook sem segredo configurado')
      expect(logger.error).toHaveBeenCalledWith('webhook sem segredo configurado')
    })

    it('sem secret + WEBHOOK_SIGNATURE_MODE=open → aceita com aviso (rollback)', async () => {
      const logger = silentLogger()
      const result = await verifyMetaWebhookRequest({
        rawBody: VALID_BODY,
        signatureHeader: '',
        getDbSecret: async () => null,
        env: { WEBHOOK_SIGNATURE_MODE: 'open' },
        logger,
      })
      expect(result).toEqual({ ok: true, mode: 'open' })
      expect(logger.warn).toHaveBeenCalled()
      expect(logger.error).not.toHaveBeenCalled()
    })

    it('modo open ignora o secret do banco e verifica so com o env (comportamento anterior)', async () => {
      const logger = silentLogger()
      const ok = await verifyMetaWebhookRequest({
        rawBody: VALID_BODY,
        signatureHeader: generateValidSignature('env-secret', VALID_BODY),
        getDbSecret: async () => APP_SECRET,
        env: { WEBHOOK_SIGNATURE_MODE: 'open', META_APP_SECRET: 'env-secret' },
        logger,
      })
      expect(ok).toEqual({ ok: true, mode: 'verified' })

      const bad = await verifyMetaWebhookRequest({
        rawBody: VALID_BODY,
        signatureHeader: 'sha256=invalid',
        getDbSecret: async () => APP_SECRET,
        env: { WEBHOOK_SIGNATURE_MODE: 'open', META_APP_SECRET: 'env-secret' },
        logger,
      })
      expect(bad.ok).toBe(false)
    })
  })
})
