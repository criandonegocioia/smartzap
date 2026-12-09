// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mockRequireAuth = vi.fn()
const mockIsSupabaseConfigured = vi.fn()
const mockSettingsSet = vi.fn()

vi.mock('@/lib/request-auth', () => ({
  requireSessionOrApiKey: (...args: unknown[]) => mockRequireAuth(...args),
}))

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: () => mockIsSupabaseConfigured(),
}))

vi.mock('@/lib/supabase-db', () => ({
  settingsDb: {
    set: (...args: unknown[]) => mockSettingsSet(...args),
  },
}))

// Import da rota DEPOIS dos mocks
import { DELETE, POST } from './route'

const URL = 'http://localhost/api/whatsapp/coexistence/config'

function postRequest(body: unknown) {
  return new NextRequest(URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

describe('POST /api/whatsapp/coexistence/config', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRequireAuth.mockResolvedValue(null)
    mockIsSupabaseConfigured.mockReturnValue(true)
    mockSettingsSet.mockResolvedValue(undefined)
  })

  it('ID válido: grava metaEmbeddedSignupConfigId (sem espaços) e devolve 200', async () => {
    const response = await POST(postRequest({ configId: ' 1234567890123456 ' }))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ success: true, configId: '1234567890123456' })
    expect(mockSettingsSet).toHaveBeenCalledWith('metaEmbeddedSignupConfigId', '1234567890123456')
  })

  it.each([
    ['letras', { configId: 'abc123456' }],
    ['curto demais', { configId: '1234' }],
    ['longo demais', { configId: '1'.repeat(31) }],
    ['vazio', { configId: '' }],
    ['sem campo', {}],
    ['JSON inválido', '{nao-e-json'],
  ])('ID inválido (%s): 400 e não grava', async (_label, body) => {
    const response = await POST(postRequest(body))
    expect(response.status).toBe(400)
    const payload = await response.json()
    expect(typeof payload.error).toBe('string')
    expect(mockSettingsSet).not.toHaveBeenCalled()
  })

  it('sem sessão nem API key: devolve a resposta de auth e não grava', async () => {
    mockRequireAuth.mockResolvedValue(new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 }))
    const response = await POST(postRequest({ configId: '1234567890' }))
    expect(response.status).toBe(401)
    expect(mockSettingsSet).not.toHaveBeenCalled()
  })

  it('falha ao gravar: 500 com mensagem pt-BR', async () => {
    mockSettingsSet.mockRejectedValue(new Error('db down'))
    const response = await POST(postRequest({ configId: '1234567890' }))
    expect(response.status).toBe(500)
    expect((await response.json()).error).toBe('Não foi possível salvar o ID da configuração.')
  })
})

describe('DELETE /api/whatsapp/coexistence/config', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRequireAuth.mockResolvedValue(null)
    mockIsSupabaseConfigured.mockReturnValue(true)
    mockSettingsSet.mockResolvedValue(undefined)
  })

  it('limpa a chave (grava vazio) e devolve configId null', async () => {
    const response = await DELETE(new NextRequest(URL, { method: 'DELETE' }))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ success: true, configId: null })
    expect(mockSettingsSet).toHaveBeenCalledWith('metaEmbeddedSignupConfigId', '')
  })

  it('Supabase não configurado: 400 e não grava', async () => {
    mockIsSupabaseConfigured.mockReturnValue(false)
    const response = await DELETE(new NextRequest(URL, { method: 'DELETE' }))
    expect(response.status).toBe(400)
    expect(mockSettingsSet).not.toHaveBeenCalled()
  })
})
