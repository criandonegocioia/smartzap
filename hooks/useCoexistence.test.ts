import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHookWithProviders, waitFor } from '@/tests/helpers/hook-test-utils'

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}))

const mockGetStatus = vi.fn()
const mockSaveConfigId = vi.fn()

vi.mock('@/services/coexistenceService', () => ({
  coexistenceService: {
    getStatus: (...args: unknown[]) => mockGetStatus(...args),
    onboard: vi.fn(),
    sync: vi.fn(),
    saveConfigId: (...args: unknown[]) => mockSaveConfigId(...args),
    clearConfigId: vi.fn(),
  },
}))

const mockSaveMetaAppConfig = vi.fn()

vi.mock('@/services/settingsService', () => ({
  settingsService: {
    saveMetaAppConfig: (...args: unknown[]) => mockSaveMetaAppConfig(...args),
  },
}))

// Import do hook DEPOIS dos mocks
import { COEXISTENCE_STATUS_KEY, useCoexistence } from './useCoexistence'

const baseStatus = {
  state: 'not_connected',
  status: null,
  onboardedAt: null,
  syncRequestedAt: null,
  windowExpiresAt: null,
  canSync: false,
  appId: '1627226575279532',
  configId: null,
  graphVersion: 'v24.0',
}

describe('useCoexistence: ID da configuração do Embedded Signup (T9)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetStatus.mockResolvedValue(baseStatus)
    mockSaveConfigId.mockResolvedValue({ success: true, configId: '1234567890' })
  })

  it('sem configId: configMissing e o campo recebe onSaveConfig', async () => {
    const { result } = renderHookWithProviders(() => useCoexistence())
    await waitFor(() => expect(result.current.sectionProps.isLoading).toBe(false))
    expect(result.current.sectionProps.configMissing).toBe(true)
    expect(result.current.sectionProps.configId).toBeNull()
    expect(typeof result.current.sectionProps.onSaveConfig).toBe('function')
  })

  it('salvar chama o service e invalida o status', async () => {
    const { result, queryClient } = renderHookWithProviders(() => useCoexistence())
    await waitFor(() => expect(result.current.sectionProps.isLoading).toBe(false))
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')

    await act(async () => {
      await result.current.sectionProps.onSaveConfig?.('1234567890')
    })

    expect(mockSaveConfigId).toHaveBeenCalledTimes(1)
    expect(mockSaveConfigId.mock.calls[0][0]).toBe('1234567890')
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: COEXISTENCE_STATUS_KEY })
  })

  it('erro do service: onSaveConfig rejeita (o campo continua aberto)', async () => {
    mockSaveConfigId.mockRejectedValue(new Error('Não foi possível salvar o ID da configuração.'))
    const { result } = renderHookWithProviders(() => useCoexistence())
    await waitFor(() => expect(result.current.sectionProps.isLoading).toBe(false))

    await act(async () => {
      await expect(result.current.sectionProps.onSaveConfig?.('1234567890')).rejects.toThrow(
        'Não foi possível salvar o ID da configuração.'
      )
    })
  })
})

describe('useCoexistence: App ID e App Secret da Meta', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetStatus.mockResolvedValue({ ...baseStatus, appId: null })
    mockSaveMetaAppConfig.mockResolvedValue(undefined)
  })

  it('sem appId: appIdMissing e os campos recebem onSaveMetaApp', async () => {
    const { result } = renderHookWithProviders(() => useCoexistence())
    await waitFor(() => expect(result.current.sectionProps.isLoading).toBe(false))
    expect(result.current.sectionProps.appIdMissing).toBe(true)
    expect(result.current.sectionProps.metaAppId).toBeNull()
    expect(typeof result.current.sectionProps.onSaveMetaApp).toBe('function')
  })

  it('salvar chama saveMetaAppConfig e invalida status da coexistência e settings', async () => {
    const { result, queryClient } = renderHookWithProviders(() => useCoexistence())
    await waitFor(() => expect(result.current.sectionProps.isLoading).toBe(false))
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')

    const data = { appId: '1627226575279532', appSecret: '0123456789abcdef0123456789abcdef' }
    await act(async () => {
      await result.current.sectionProps.onSaveMetaApp?.(data)
    })

    expect(mockSaveMetaAppConfig).toHaveBeenCalledWith(data)
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: COEXISTENCE_STATUS_KEY })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['allSettings'] })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['metaAppConfig'] })
  })

  it('erro do service: onSaveMetaApp rejeita', async () => {
    mockSaveMetaAppConfig.mockRejectedValue(new Error('Supabase não configurado.'))
    const { result } = renderHookWithProviders(() => useCoexistence())
    await waitFor(() => expect(result.current.sectionProps.isLoading).toBe(false))

    await act(async () => {
      await expect(
        result.current.sectionProps.onSaveMetaApp?.({ appId: '12345', appSecret: '0123456789abcdef' })
      ).rejects.toThrow('Supabase não configurado.')
    })
  })
})
