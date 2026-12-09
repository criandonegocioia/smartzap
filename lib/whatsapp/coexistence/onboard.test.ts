import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const store = new Map<string, string>()

vi.mock('@/lib/supabase-db', () => ({
  settingsDb: {
    get: vi.fn(async (key: string) => (store.has(key) ? store.get(key)! : null)),
    set: vi.fn(async (key: string, value: string) => {
      store.set(key, value)
    }),
  },
}))

import { settingsDb } from '@/lib/supabase-db'
import {
  CoexistenceError,
  onboardCoexistence,
  requestCoexistenceSync,
} from './onboard'

const APP_ID = '111111111111'
const APP_SECRET = 'segredo-do-app-123456'
const CODE = 'codigo-embedded-signup-abcdef'
const TOKEN = 'EAAG-token-de-negocio-xyz987'
const WABA_ID = '222222222222'
const PHONE_ID = '333333333333'

const fetchMock = vi.fn()

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function graphRouter(overrides: Partial<Record<'oauth' | 'subscribe' | 'contacts' | 'history', Response>> = {}) {
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.includes('/oauth/access_token')) {
      return overrides.oauth ?? jsonResponse({ access_token: TOKEN, token_type: 'bearer' })
    }
    if (url.includes(`/${WABA_ID}/subscribed_apps`)) {
      return overrides.subscribe ?? jsonResponse({ success: true })
    }
    if (url.includes(`/${PHONE_ID}/smb_app_data`)) {
      const body = JSON.parse(String(init?.body ?? '{}'))
      if (body.sync_type === 'smb_app_state_sync') {
        return overrides.contacts ?? jsonResponse({ messaging_product: 'whatsapp', request_id: 'req-contatos' })
      }
      return overrides.history ?? jsonResponse({ messaging_product: 'whatsapp', request_id: 'req-historico' })
    }
    return jsonResponse({ error: { message: 'rota inesperada', code: 100 } }, 404)
  })
}

function calledUrls(): string[] {
  return fetchMock.mock.calls.map(([input]) => String(input))
}

beforeEach(() => {
  store.clear()
  store.set('metaAppId', APP_ID)
  store.set('metaAppSecret', APP_SECRET)
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  vi.mocked(settingsDb.set).mockClear()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('onboardCoexistence', () => {
  it('troca o código, assina o WABA, grava as chaves e pede a sincronização na ordem', async () => {
    graphRouter()
    const now = new Date('2026-12-08T12:00:00.000Z')

    const result = await onboardCoexistence({ code: CODE, wabaId: WABA_ID, phoneNumberId: PHONE_ID }, { now })

    const urls = calledUrls()
    expect(urls).toHaveLength(4)
    expect(urls[0]).toContain('/oauth/access_token')
    expect(urls[0]).toContain(`client_id=${APP_ID}`)
    expect(urls[1]).toContain(`/${WABA_ID}/subscribed_apps`)
    expect(urls[2]).toContain(`/${PHONE_ID}/smb_app_data`)
    expect(urls[3]).toContain(`/${PHONE_ID}/smb_app_data`)

    const bodies = fetchMock.mock.calls.slice(2).map(([, init]) => JSON.parse(String(init?.body)))
    expect(bodies).toEqual([
      { messaging_product: 'whatsapp', sync_type: 'smb_app_state_sync' },
      { messaging_product: 'whatsapp', sync_type: 'history' },
    ])
    expect(fetchMock.mock.calls[1][1]?.method).toBe('POST')
    expect((fetchMock.mock.calls[1][1]?.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`)

    expect(store.get('phoneNumberId')).toBe(PHONE_ID)
    expect(store.get('businessAccountId')).toBe(WABA_ID)
    expect(store.get('accessToken')).toBe(TOKEN)
    expect(store.get('isConnected')).toBe('true')
    expect(store.get('coexistenceStatus')).toBe('connected')
    expect(store.get('coexistenceOnboardedAt')).toBe(now.toISOString())
    expect(store.get('coexistenceContactsSyncRequestId')).toBe('req-contatos')
    expect(store.get('coexistenceHistorySyncRequestId')).toBe('req-historico')
    expect(store.get('coexistenceSyncRequestedAt')).toBeTruthy()

    expect(result.sync).toMatchObject({ ok: true, contactsRequestId: 'req-contatos', historyRequestId: 'req-historico' })
    // Nenhum segredo volta no resultado
    const serialized = JSON.stringify(result)
    expect(serialized).not.toContain(TOKEN)
    expect(serialized).not.toContain(CODE)
    expect(serialized).not.toContain(APP_SECRET)
  })

  it('nunca chama /register', async () => {
    graphRouter()
    await onboardCoexistence({ code: CODE, wabaId: WABA_ID, phoneNumberId: PHONE_ID })
    expect(fetchMock).toHaveBeenCalled()
    for (const url of calledUrls()) {
      expect(url).not.toContain('/register')
    }
  })

  it('recusa com 400 quando o app secret não está configurado', async () => {
    store.delete('metaAppSecret')
    graphRouter()

    const err = await onboardCoexistence({ code: CODE, wabaId: WABA_ID, phoneNumberId: PHONE_ID }).catch((e) => e)

    expect(err).toBeInstanceOf(CoexistenceError)
    expect(err.status).toBe(400)
    expect(err.message).toMatch(/App Secret/)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(store.has('accessToken')).toBe(false)
  })

  it('código expirado vira 400 em pt-BR sem vazar o código nem o secret', async () => {
    graphRouter({
      oauth: jsonResponse({ error: { message: `Invalid code ${CODE} secret ${APP_SECRET}`, code: 100 } }, 400),
    })
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const err = await onboardCoexistence({ code: CODE, wabaId: WABA_ID, phoneNumberId: PHONE_ID }).catch((e) => e)

    expect(err).toBeInstanceOf(CoexistenceError)
    expect(err.status).toBe(400)
    expect(err.message).not.toContain(CODE)
    expect(err.message).not.toContain(APP_SECRET)
    const logged = errorSpy.mock.calls.flat().map(String).join(' ')
    expect(logged).not.toContain(CODE)
    expect(logged).not.toContain(APP_SECRET)
    expect(store.has('accessToken')).toBe(false)
  })

  it('falha da Meta ao assinar o WABA vira 502 sem gravar credenciais', async () => {
    graphRouter({ subscribe: jsonResponse({ error: { message: 'erro interno', code: 2 } }, 500) })
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const err = await onboardCoexistence({ code: CODE, wabaId: WABA_ID, phoneNumberId: PHONE_ID }).catch((e) => e)

    expect(err).toBeInstanceOf(CoexistenceError)
    expect(err.status).toBe(502)
    expect(store.has('accessToken')).toBe(false)
  })

  it('rejeita IDs inválidos antes de chamar a Meta', async () => {
    graphRouter()
    await expect(
      onboardCoexistence({ code: CODE, wabaId: '../x', phoneNumberId: PHONE_ID })
    ).rejects.toThrow()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('requestCoexistenceSync', () => {
  function seedOnboarded(onboardedAt: string) {
    store.set('phoneNumberId', PHONE_ID)
    store.set('accessToken', TOKEN)
    store.set('coexistenceOnboardedAt', onboardedAt)
  }

  it('recusa depois de 24 h do onboarding', async () => {
    seedOnboarded('2026-12-07T10:00:00.000Z')
    graphRouter()

    const err = await requestCoexistenceSync({ now: new Date('2026-12-08T10:00:01.000Z') }).catch((e) => e)

    expect(err).toBeInstanceOf(CoexistenceError)
    expect(err.message).toBe('Prazo de 24h da Meta encerrado')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('recusa a segunda chamada', async () => {
    seedOnboarded('2026-12-08T10:00:00.000Z')
    graphRouter()
    const now = new Date('2026-12-08T11:00:00.000Z')

    await requestCoexistenceSync({ now })
    expect(fetchMock).toHaveBeenCalledTimes(2)

    const err = await requestCoexistenceSync({ now }).catch((e) => e)
    expect(err).toBeInstanceOf(CoexistenceError)
    expect(err.status).toBe(409)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('se os contatos já foram pedidos e o histórico falhou, a nova tentativa pede só o histórico', async () => {
    seedOnboarded('2026-12-08T10:00:00.000Z')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const now = new Date('2026-12-08T11:00:00.000Z')

    graphRouter({ history: jsonResponse({ error: { message: 'falhou', code: 1 } }, 500) })
    await expect(requestCoexistenceSync({ now })).rejects.toBeInstanceOf(CoexistenceError)
    expect(store.get('coexistenceContactsSyncRequestId')).toBe('req-contatos')
    expect(store.get('coexistenceSyncRequestedAt')).toBeUndefined()

    fetchMock.mockReset()
    graphRouter()
    const result = await requestCoexistenceSync({ now })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).sync_type).toBe('history')
    expect(result).toMatchObject({ contactsRequestId: 'req-contatos', historyRequestId: 'req-historico' })
  })
})
