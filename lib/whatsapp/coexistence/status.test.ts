import { describe, expect, it } from 'vitest'
import { COEXISTENCE_SYNC_WINDOW_MS, computeCoexistenceStatus } from './status'

const ONBOARDED_AT = '2026-12-08T12:00:00.000Z'
const ONBOARDED_MS = Date.parse(ONBOARDED_AT)
const HOUR = 60 * 60 * 1000

const at = (offsetMs: number) => new Date(ONBOARDED_MS + offsetMs)

describe('computeCoexistenceStatus', () => {
  it('sem settings: não conectado e sem sync', () => {
    const result = computeCoexistenceStatus({}, at(0))
    expect(result).toMatchObject({
      state: 'not_connected',
      status: null,
      onboardedAt: null,
      windowExpiresAt: null,
      canSync: false,
    })
  })

  it('token manual (CA-03): isConnected sem coexistenceStatus continua "não conectado" na coexistência', () => {
    const result = computeCoexistenceStatus({ status: '', onboardedAt: '' }, at(0))
    expect(result.state).toBe('not_connected')
  })

  it('status connected com data inválida é tratado como não conectado', () => {
    const result = computeCoexistenceStatus({ status: 'connected', onboardedAt: 'lixo' }, at(0))
    expect(result.state).toBe('not_connected')
    expect(result.canSync).toBe(false)
  })

  it('sync pedido e histórico não terminado: sincronizando (CA-04)', () => {
    const result = computeCoexistenceStatus(
      {
        status: 'connected',
        onboardedAt: ONBOARDED_AT,
        syncRequestedAt: ONBOARDED_AT,
        contactsRequestId: 'c-1',
        historyRequestId: 'h-1',
      },
      at(HOUR)
    )
    expect(result).toMatchObject({
      state: 'syncing',
      canSync: false,
      contactsRequestId: 'c-1',
      historyRequestId: 'h-1',
      windowExpiresAt: new Date(ONBOARDED_MS + COEXISTENCE_SYNC_WINDOW_MS).toISOString(),
    })
  })

  it('histórico concluído: conectado sem botão de sync', () => {
    const result = computeCoexistenceStatus(
      { status: 'connected', onboardedAt: ONBOARDED_AT, syncRequestedAt: ONBOARDED_AT, historyStatus: 'completed' },
      at(2 * HOUR)
    )
    expect(result.state).toBe('connected')
    expect(result.canSync).toBe(false)
  })

  it('sync não pedido dentro de 24 h: conectado com canSync', () => {
    const result = computeCoexistenceStatus({ status: 'connected', onboardedAt: ONBOARDED_AT }, at(23 * HOUR))
    expect(result.state).toBe('connected')
    expect(result.canSync).toBe(true)
  })

  it('exatamente no limite de 24 h ainda pode sincronizar', () => {
    const result = computeCoexistenceStatus(
      { status: 'connected', onboardedAt: ONBOARDED_AT },
      at(COEXISTENCE_SYNC_WINDOW_MS)
    )
    expect(result.canSync).toBe(true)
  })

  it('mais de 24 h sem sync: prazo encerrado e sem botão (CA-05)', () => {
    const result = computeCoexistenceStatus(
      { status: 'connected', onboardedAt: ONBOARDED_AT },
      at(COEXISTENCE_SYNC_WINDOW_MS + 1)
    )
    expect(result.state).toBe('window_expired')
    expect(result.canSync).toBe(false)
  })

  it('histórico recusado pelo dono (2593109): estado próprio, sem sync (CA-08)', () => {
    const result = computeCoexistenceStatus(
      { status: 'connected', onboardedAt: ONBOARDED_AT, syncRequestedAt: ONBOARDED_AT, historyStatus: 'declined' },
      at(HOUR)
    )
    expect(result.state).toBe('history_declined')
    expect(result.historyStatus).toBe('declined')
    expect(result.canSync).toBe(false)
  })

  it('PARTNER_REMOVED (T8): desconectado tem prioridade sobre o resto', () => {
    const result = computeCoexistenceStatus(
      { status: 'disconnected', onboardedAt: ONBOARDED_AT, historyStatus: 'declined' },
      at(HOUR)
    )
    expect(result.state).toBe('disconnected')
    expect(result.canSync).toBe(false)
  })

  it('nunca expõe campos além do contrato (sem token)', () => {
    const result = computeCoexistenceStatus({ status: 'connected', onboardedAt: ONBOARDED_AT }, at(HOUR))
    expect(Object.keys(result).sort()).toEqual(
      ['canSync', 'onboardedAt', 'state', 'status', 'syncRequestedAt', 'windowExpiresAt'].sort()
    )
  })
})
