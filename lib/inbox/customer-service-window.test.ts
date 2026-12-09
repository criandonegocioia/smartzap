import { describe, it, expect, vi } from 'vitest'
import {
  CUSTOMER_SERVICE_WINDOW_CLOSED_MESSAGE,
  computeCustomerServiceWindow,
  getCustomerServiceWindow,
  type WindowMessage,
  type WindowQueryClient,
} from './customer-service-window'

const NOW = Date.parse('2026-12-09T12:00:00.000Z')
const hoursAgo = (h: number) => new Date(NOW - h * 60 * 60 * 1000).toISOString()

describe('computeCustomerServiceWindow (CA-11)', () => {
  it('última mensagem do cliente há 30 h: bloqueado', () => {
    const messages: WindowMessage[] = [{ direction: 'inbound', created_at: hoursAgo(30) }]
    expect(computeCustomerServiceWindow(messages, NOW).isOpen).toBe(false)
  })

  it('última mensagem do cliente há 1 h: liberado', () => {
    const messages: WindowMessage[] = [
      { direction: 'inbound', created_at: hoursAgo(30) },
      { direction: 'inbound', created_at: hoursAgo(1) },
    ]
    const state = computeCustomerServiceWindow(messages, NOW)
    expect(state.isOpen).toBe(true)
    expect(state.lastInboundAt).toBe(hoursAgo(1))
    expect(state.expiresAt).toBe(new Date(NOW + 23 * 60 * 60 * 1000).toISOString())
  })

  it('só echo recente do app Business (e outbound): continua bloqueado', () => {
    const messages: WindowMessage[] = [
      { direction: 'inbound', created_at: hoursAgo(30) },
      { direction: 'inbound', created_at: hoursAgo(1), payload: { source: 'business_app' } },
      { direction: 'outbound', created_at: hoursAgo(0.5) },
    ]
    expect(computeCustomerServiceWindow(messages, NOW).isOpen).toBe(false)
  })

  it('sem mensagem do cliente: bloqueado', () => {
    expect(computeCustomerServiceWindow([], NOW)).toEqual({ isOpen: false, lastInboundAt: null, expiresAt: null })
    expect(computeCustomerServiceWindow([{ direction: 'outbound', created_at: hoursAgo(1) }], NOW).isOpen).toBe(false)
  })

  it('mensagem pt-BR exibida no composer', () => {
    expect(CUSTOMER_SERVICE_WINDOW_CLOSED_MESSAGE).toBe('Fora da janela de 24h, use template')
  })
})

describe('getCustomerServiceWindow (consulta)', () => {
  it('consulta só inbound da conversa e aplica a regra', async () => {
    const limit = vi.fn().mockResolvedValue({
      data: [{ direction: 'inbound', created_at: hoursAgo(2), payload: null }],
      error: null,
    })
    const order = vi.fn(() => ({ limit }))
    const eq2 = vi.fn(() => ({ order }))
    const eq1 = vi.fn(() => ({ eq: eq2 }))
    const select = vi.fn(() => ({ eq: eq1 }))
    const from = vi.fn(() => ({ select }))
    const client = { from } as unknown as WindowQueryClient

    const state = await getCustomerServiceWindow(client, 'conv-1', NOW)

    expect(from).toHaveBeenCalledWith('inbox_messages')
    expect(eq1).toHaveBeenCalledWith('conversation_id', 'conv-1')
    expect(eq2).toHaveBeenCalledWith('direction', 'inbound')
    expect(state.isOpen).toBe(true)
  })

  it('erro na consulta é propagado (não envia às cegas)', async () => {
    const limit = vi.fn().mockResolvedValue({ data: null, error: { message: 'boom' } })
    const client = {
      from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ order: () => ({ limit }) }) }) }) }),
    } as unknown as WindowQueryClient

    await expect(getCustomerServiceWindow(client, 'conv-1', NOW)).rejects.toThrow('janela de 24h')
  })
})
