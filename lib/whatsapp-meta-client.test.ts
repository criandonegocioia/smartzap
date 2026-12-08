import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mockGetWhatsAppCredentials = vi.fn()
const mockSettingsGet = vi.fn()

vi.mock('@/lib/whatsapp-credentials', () => ({
  getWhatsAppCredentials: () => mockGetWhatsAppCredentials(),
}))

vi.mock('@/lib/supabase-db', () => ({
  settingsDb: {
    get: (key: string) => mockSettingsGet(key),
  },
}))

import {
  formatMetaGraphError,
  getMetaGraphVersion,
  isValidMetaId,
  metaGraphDelete,
  metaGraphGet,
  metaGraphPost,
  resolveMetaTarget,
  resolveWhatsAppMetaCredentials,
} from '@/lib/whatsapp-meta-client'

describe('whatsapp-meta-client', () => {
  const originalEnv = { ...process.env }

  beforeEach(() => {
    vi.clearAllMocks()
    process.env = { ...originalEnv }
    delete process.env.WHATSAPP_TOKEN
    delete process.env.WHATSAPP_PHONE_NUMBER_ID
    delete process.env.WHATSAPP_PHONE_ID
    delete process.env.WHATSAPP_WABA_ID
    delete process.env.WHATSAPP_BUSINESS_ACCOUNT_ID
    delete process.env.WHATSAPP_BUSINESS_PORTFOLIO_ID
    delete process.env.WHATSAPP_GRAPH_VERSION
    mockSettingsGet.mockResolvedValue(null)
  })

  afterEach(() => {
    process.env = originalEnv
    vi.unstubAllGlobals()
  })

  describe('getMetaGraphVersion', () => {
    it('usa v24.0 por padrão quando WHATSAPP_GRAPH_VERSION não está definido', () => {
      expect(getMetaGraphVersion()).toBe('v24.0')
    })

    it('aceita versão válida via WHATSAPP_GRAPH_VERSION', () => {
      process.env.WHATSAPP_GRAPH_VERSION = 'v21.0'
      expect(getMetaGraphVersion()).toBe('v21.0')
    })

    it('faz fallback para v24.0 quando WHATSAPP_GRAPH_VERSION é inválido', () => {
      process.env.WHATSAPP_GRAPH_VERSION = 'v24/../../me'
      expect(getMetaGraphVersion()).toBe('v24.0')
    })
  })

  describe('isValidMetaId', () => {
    it('aceita IDs numéricos da Meta', () => {
      expect(isValidMetaId('1203030589565473')).toBe(true)
      expect(isValidMetaId(' 2287341885336163 ')).toBe(true)
    })

    it('rejeita IDs curtos, alfanuméricos ou com path traversal', () => {
      expect(isValidMetaId('123')).toBe(false)
      expect(isValidMetaId('abc12345')).toBe(false)
      expect(isValidMetaId('../me')).toBe(false)
      expect(isValidMetaId('12345/messages')).toBe(false)
    })
  })

  describe('resolveWhatsAppMetaCredentials', () => {
    it('prioriza credenciais do Supabase (incluindo metaBusinessId) quando completas', async () => {
      mockGetWhatsAppCredentials.mockResolvedValue({
        accessToken: 'db-token',
        phoneNumberId: '1111111111',
        businessAccountId: '2222222222',
      })
      mockSettingsGet.mockResolvedValue('1606952063902454')
      process.env.WHATSAPP_TOKEN = 'env-token'
      process.env.WHATSAPP_PHONE_NUMBER_ID = '9999999999'
      process.env.WHATSAPP_WABA_ID = '8888888888'
      process.env.WHATSAPP_BUSINESS_PORTFOLIO_ID = '7777777777'

      const creds = await resolveWhatsAppMetaCredentials()
      expect(creds).toEqual({
        accessToken: 'db-token',
        phoneNumberId: '1111111111',
        businessAccountId: '2222222222',
        businessPortfolioId: '1606952063902454',
        source: 'database',
      })
    })

    it('faz fallback para variáveis de ambiente canônicas e aliases', async () => {
      mockGetWhatsAppCredentials.mockResolvedValue(null)
      process.env.WHATSAPP_TOKEN = 'env-token'
      process.env.WHATSAPP_PHONE_ID = '3333333333'
      process.env.WHATSAPP_BUSINESS_ACCOUNT_ID = '4444444444'
      process.env.WHATSAPP_BUSINESS_PORTFOLIO_ID = '1606952063902454'

      const creds = await resolveWhatsAppMetaCredentials()
      expect(creds).toEqual({
        accessToken: 'env-token',
        phoneNumberId: '3333333333',
        businessAccountId: '4444444444',
        businessPortfolioId: '1606952063902454',
        source: 'env',
      })
    })

    it('marca source como mixed quando parte vem do banco e parte do env', async () => {
      mockGetWhatsAppCredentials.mockResolvedValue({
        accessToken: 'db-token',
        phoneNumberId: '',
        businessAccountId: '2222222222',
      })
      process.env.WHATSAPP_PHONE_NUMBER_ID = '5555555555'

      const creds = await resolveWhatsAppMetaCredentials()
      expect(creds).toEqual({
        accessToken: 'db-token',
        phoneNumberId: '5555555555',
        businessAccountId: '2222222222',
        businessPortfolioId: '',
        source: 'mixed',
      })
    })

    it('retorna source none sem lançar erro se o Supabase falhar', async () => {
      mockGetWhatsAppCredentials.mockRejectedValue(new Error('DB offline'))
      mockSettingsGet.mockRejectedValue(new Error('DB offline'))

      const creds = await resolveWhatsAppMetaCredentials()
      expect(creds).toEqual({
        accessToken: '',
        phoneNumberId: '',
        businessAccountId: '',
        businessPortfolioId: '',
        source: 'none',
      })
    })
  })

  describe('resolveMetaTarget', () => {
    it('valida override inválido antes de chamar a API', async () => {
      mockGetWhatsAppCredentials.mockResolvedValue({
        accessToken: 'tok',
        phoneNumberId: '1111111111',
        businessAccountId: '2222222222',
      })

      const res = await resolveMetaTarget('phoneNumberId', '../hack')
      expect(res.ok).toBe(false)
      if (!res.ok) {
        expect(res.message).toContain('inválido')
      }
    })
  })

  describe('metaGraphGet, metaGraphPost & metaGraphDelete', () => {
    it('retorna nao_configurado sem chamar fetch quando não há token', async () => {
      mockGetWhatsAppCredentials.mockResolvedValue(null)
      const fetchMock = vi.fn()
      vi.stubGlobal('fetch', fetchMock)

      const res = await metaGraphGet('me', { fields: 'id' })
      expect(res).toMatchObject({
        ok: false,
        code: 'nao_configurado',
      })
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('executa GET com query params e header Bearer', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ id: '12345' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      vi.stubGlobal('fetch', fetchMock)

      const res = await metaGraphGet(
        '1203030589565473',
        { fields: 'status,quality_rating', limit: 50, empty: undefined },
        'test-meta-token'
      )

      expect(res).toEqual({ ok: true, data: { id: '12345' } })
      expect(fetchMock).toHaveBeenCalledTimes(1)
      const [calledUrl, init] = fetchMock.mock.calls[0]
      expect(calledUrl).toBe(
        'https://graph.facebook.com/v24.0/1203030589565473?fields=status%2Cquality_rating&limit=50'
      )
      expect(init.method).toBe('GET')
      expect(init.headers).toEqual({ Authorization: 'Bearer test-meta-token' })
    })

    it('executa POST com JSON e inclui dica acionável em erro de permissão/token da Meta', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: { message: 'Invalid OAuth access token.', code: 190 },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        )
      )
      vi.stubGlobal('fetch', fetchMock)

      const res = await metaGraphPost(
        '1203030589565473/register',
        { messaging_product: 'whatsapp', pin: '123456' },
        'bad-token'
      )

      expect(res).toMatchObject({
        ok: false,
        code: 'http_error',
        status: 401,
        message: 'Invalid OAuth access token.',
      })
      if (!res.ok) {
        const formatted = formatMetaGraphError(res)
        expect(formatted).toContain(
          'Meta Graph API HTTP 401: Invalid OAuth access token.'
        )
        expect(formatted).toContain(
          'https://business.facebook.com/settings/system-users'
        )
      }

      const [calledUrl, init] = fetchMock.mock.calls[0]
      expect(calledUrl).toBe(
        'https://graph.facebook.com/v24.0/1203030589565473/register'
      )
      expect(init.method).toBe('POST')
      expect(init.headers).toEqual({
        Authorization: 'Bearer bad-token',
        'Content-Type': 'application/json',
      })
      expect(JSON.parse(init.body)).toEqual({
        messaging_product: 'whatsapp',
        pin: '123456',
      })
    })

    it('executa DELETE com query params e header Bearer', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      vi.stubGlobal('fetch', fetchMock)

      const res = await metaGraphDelete(
        '2287341885336163/message_templates',
        { name: 'promo_v1', hsm_id: '987654321' },
        'test-meta-token'
      )

      expect(res).toEqual({ ok: true, data: { success: true } })
      const [calledUrl, init] = fetchMock.mock.calls[0]
      expect(calledUrl).toBe(
        'https://graph.facebook.com/v24.0/2287341885336163/message_templates?name=promo_v1&hsm_id=987654321'
      )
      expect(init.method).toBe('DELETE')
      expect(init.headers).toEqual({ Authorization: 'Bearer test-meta-token' })
    })

    it('retorna network_error quando fetch lança exceção', async () => {
      const fetchMock = vi.fn().mockRejectedValue(new Error('ECONNRESET'))
      vi.stubGlobal('fetch', fetchMock)

      const res = await metaGraphGet('me', undefined, 'tok')
      expect(res).toEqual({
        ok: false,
        code: 'network_error',
        message: 'ECONNRESET',
      })
    })
  })
})
