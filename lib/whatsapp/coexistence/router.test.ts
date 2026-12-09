import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('./history', () => ({ handleHistory: vi.fn() }))
vi.mock('./smb-message-echoes', () => ({ handleSmbMessageEchoes: vi.fn() }))
vi.mock('./smb-app-state-sync', () => ({ handleSmbAppStateSync: vi.fn() }))
vi.mock('./account-update', () => ({ handleAccountUpdate: vi.fn() }))

import { routeCoexistenceChange } from './router'
import { handleHistory } from './history'
import { handleSmbMessageEchoes } from './smb-message-echoes'
import { handleSmbAppStateSync } from './smb-app-state-sync'
import { handleAccountUpdate } from './account-update'

const allHandlers = [handleHistory, handleSmbMessageEchoes, handleSmbAppStateSync, handleAccountUpdate]

describe('routeCoexistenceChange', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it.each([
    ['history', handleHistory],
    ['smb_message_echoes', handleSmbMessageEchoes],
    ['smb_app_state_sync', handleSmbAppStateSync],
    ['account_update', handleAccountUpdate],
  ] as const)('roteia "%s" para o handler próprio', async (field, handler) => {
    const change = { field, value: { foo: 'bar' } }
    await expect(routeCoexistenceChange(change)).resolves.toBe(true)
    expect(handler).toHaveBeenCalledTimes(1)
    expect(handler).toHaveBeenCalledWith(change)
    for (const other of allHandlers) {
      if (other !== handler) expect(other).not.toHaveBeenCalled()
    }
  })

  it.each(['messages', 'statuses', 'message_template_status_update'])(
    'não trata "%s" (segue o fluxo atual da rota)',
    async (field) => {
      await expect(routeCoexistenceChange({ field, value: {} })).resolves.toBe(false)
      for (const h of allHandlers) expect(h).not.toHaveBeenCalled()
    }
  )

  it('não trata change sem field, nulo ou com field herdado de Object', async () => {
    await expect(routeCoexistenceChange({ value: { statuses: [] } })).resolves.toBe(false)
    await expect(routeCoexistenceChange(null)).resolves.toBe(false)
    await expect(routeCoexistenceChange(undefined)).resolves.toBe(false)
    await expect(routeCoexistenceChange({ field: 'toString' })).resolves.toBe(false)
    for (const h of allHandlers) expect(h).not.toHaveBeenCalled()
  })
})
