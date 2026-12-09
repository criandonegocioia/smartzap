import { describe, it, expect, vi, beforeEach } from 'vitest'

const { settingsSet, settingsGet, upsert, from } = vi.hoisted(() => {
  const upsert = vi.fn().mockResolvedValue({ error: null })
  return {
    settingsSet: vi.fn().mockResolvedValue(undefined),
    settingsGet: vi.fn(),
    upsert,
    from: vi.fn(() => ({ upsert })),
  }
})

vi.mock('@/lib/supabase-db', () => ({ settingsDb: { set: settingsSet, get: settingsGet } }))
vi.mock('@/lib/supabase', () => ({ supabase: { from } }))

import { handleAccountUpdate } from './account-update'
import { PARTNER_REMOVED_ALERT_ID, PARTNER_REMOVED_ALERT_MESSAGE } from './partner-removed'
import { isCoexistenceDisconnected, parseCoexistenceStatus } from './connection-status'

/** Payload no formato do exemplo da Meta (account_update / PARTNER_REMOVED). */
const partnerRemovedChange = {
  field: 'account_update',
  value: {
    event: 'PARTNER_REMOVED',
    waba_info: { waba_id: '123', owner_business_id: '456' },
    disconnection_info: { reason: 'PRIMARY_INACTIVITY', initiated_by: 'SYSTEM' },
  },
}

describe('account_update PARTNER_REMOVED (CA-14)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    upsert.mockResolvedValue({ error: null })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  it('marca coexistenceStatus=disconnected e grava a data da desconexão', async () => {
    await handleAccountUpdate(partnerRemovedChange)

    expect(settingsSet).toHaveBeenCalledWith('coexistenceStatus', 'disconnected')
    const dateCall = settingsSet.mock.calls.find(([key]) => key === 'coexistenceDisconnectedAt')
    expect(dateCall).toBeDefined()
    expect(Number.isFinite(Date.parse(String(dateCall?.[1])))).toBe(true)
  })

  it('cria (upsert) o alerta da conta com a mensagem em pt-BR', async () => {
    await handleAccountUpdate(partnerRemovedChange)

    expect(from).toHaveBeenCalledWith('account_alerts')
    expect(upsert).toHaveBeenCalledTimes(1)
    const row = upsert.mock.calls[0][0]
    expect(row).toMatchObject({
      id: PARTNER_REMOVED_ALERT_ID,
      type: 'coexistence',
      message: 'Número desconectado pelo app WhatsApp Business',
      dismissed: false,
    })
    expect(PARTNER_REMOVED_ALERT_MESSAGE).toBe('Número desconectado pelo app WhatsApp Business')
    expect(JSON.parse(row.details).details).toContain('PRIMARY_INACTIVITY')
  })

  it('outros eventos de account_update só registram (sem estado nem alerta)', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    await handleAccountUpdate({ field: 'account_update', value: { event: 'PARTNER_APP_INSTALLED' } })

    expect(settingsSet).not.toHaveBeenCalled()
    expect(upsert).not.toHaveBeenCalled()
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })

  it('campanhas e IA enxergam o número como desconectado depois do evento', async () => {
    settingsGet.mockResolvedValueOnce('disconnected')
    await expect(isCoexistenceDisconnected()).resolves.toBe(true)

    settingsGet.mockResolvedValueOnce('connected')
    await expect(isCoexistenceDisconnected()).resolves.toBe(false)

    settingsGet.mockResolvedValueOnce(null)
    await expect(isCoexistenceDisconnected()).resolves.toBe(false)
  })

  it('erro ao ler settings não trava envio (fail-open)', async () => {
    settingsGet.mockRejectedValueOnce(new Error('db down'))
    await expect(isCoexistenceDisconnected()).resolves.toBe(false)
  })

  it('parseCoexistenceStatus aceita só connected/disconnected', () => {
    expect(parseCoexistenceStatus('connected')).toBe('connected')
    expect(parseCoexistenceStatus(' DISCONNECTED ')).toBe('disconnected')
    expect(parseCoexistenceStatus('outro')).toBeNull()
    expect(parseCoexistenceStatus(undefined)).toBeNull()
  })
})
