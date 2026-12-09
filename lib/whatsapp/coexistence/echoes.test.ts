import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest'

vi.mock('@/lib/inbox/inbox-db', () => ({
  findMessageByWhatsAppId: vi.fn(),
  getOrCreateConversation: vi.fn(),
  createMessage: vi.fn(),
  switchToHumanMode: vi.fn(),
}))

vi.mock('@/lib/ai/agents/chat-agent', () => ({
  cancelDebounce: vi.fn(),
  processChatAgent: vi.fn(),
  scheduleWithDebounce: vi.fn(),
}))

vi.mock('@/lib/inbox/inbox-webhook', () => ({
  handleInboundMessage: vi.fn(),
}))

import { handleSmbMessageEchoes, BUSINESS_APP_SOURCE } from './smb-message-echoes'
import {
  findMessageByWhatsAppId,
  getOrCreateConversation,
  createMessage,
  switchToHumanMode,
} from '@/lib/inbox/inbox-db'
import { processChatAgent, scheduleWithDebounce } from '@/lib/ai/agents/chat-agent'
import { handleInboundMessage } from '@/lib/inbox/inbox-webhook'

const mockFind = findMessageByWhatsAppId as Mock
const mockGetOrCreate = getOrCreateConversation as Mock
const mockCreate = createMessage as Mock
const mockHuman = switchToHumanMode as Mock

/** Payload no formato da doc da Meta (`smb_message_echoes`). */
function echoChange(echo: Record<string, unknown>) {
  return {
    field: 'smb_message_echoes',
    value: {
      messaging_product: 'whatsapp',
      metadata: { display_phone_number: '5511900000000', phone_number_id: '123' },
      message_echoes: [echo],
    },
  }
}

const textEcho = {
  from: '5511900000000',
  to: '5511988887777',
  id: 'wamid.ECHO1',
  timestamp: '1733700000',
  type: 'text',
  text: { body: 'Oi, aqui é o dono' },
}

function expectAINeverCalled() {
  expect(processChatAgent).not.toHaveBeenCalled()
  expect(scheduleWithDebounce).not.toHaveBeenCalled()
  expect(handleInboundMessage).not.toHaveBeenCalled()
}

describe('handleSmbMessageEchoes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    mockFind.mockResolvedValue(null)
    mockGetOrCreate.mockResolvedValue({ id: 'conv_1', mode: 'bot' })
    mockCreate.mockResolvedValue({ id: 'msg_1' })
    mockHuman.mockResolvedValue(undefined)
  })

  it('CA-09: grava saída com source business_app e o id da Meta, pela conversa do destinatário', async () => {
    await handleSmbMessageEchoes(echoChange(textEcho))

    expect(mockGetOrCreate).toHaveBeenCalledWith('+5511988887777')
    expect(mockCreate).toHaveBeenCalledTimes(1)
    const dto = mockCreate.mock.calls[0][0]
    expect(dto).toMatchObject({
      conversation_id: 'conv_1',
      direction: 'outbound',
      content: 'Oi, aqui é o dono',
      message_type: 'text',
      whatsapp_message_id: 'wamid.ECHO1',
    })
    expect(dto.payload.source).toBe(BUSINESS_APP_SOURCE)
    expect(dto.payload.source).toBe('business_app')
    // Nunca entra como mensagem do cliente (não conta para não lidas nem janela)
    expect(dto.direction).not.toBe('inbound')
    expectAINeverCalled()
  })

  it('CA-10: põe a conversa em modo humano sem prazo (timeout 0)', async () => {
    await handleSmbMessageEchoes(echoChange(textEcho))

    expect(mockHuman).toHaveBeenCalledTimes(1)
    expect(mockHuman).toHaveBeenCalledWith('conv_1', 0)
    expectAINeverCalled()
  })

  it('CA-19: não duplica mensagem que já existe com o mesmo whatsapp_message_id', async () => {
    mockFind.mockResolvedValue({ id: 'msg_existing', whatsapp_message_id: 'wamid.ECHO1' })

    await handleSmbMessageEchoes(echoChange(textEcho))

    expect(mockFind).toHaveBeenCalledWith('wamid.ECHO1')
    expect(mockCreate).not.toHaveBeenCalled()
    expect(mockHuman).not.toHaveBeenCalled()
    expectAINeverCalled()
  })

  it('CA-19: tolera violação de índice único (23505) em corrida', async () => {
    mockCreate.mockRejectedValue(
      new Error('Failed to create message: duplicate key value violates unique constraint (23505)')
    )

    await expect(handleSmbMessageEchoes(echoChange(textEcho))).resolves.toBeUndefined()
    expect(mockHuman).not.toHaveBeenCalled()
    expectAINeverCalled()
  })

  it('propaga erro que não é de duplicidade', async () => {
    mockCreate.mockRejectedValue(new Error('Failed to create message: timeout'))
    await expect(handleSmbMessageEchoes(echoChange(textEcho))).rejects.toThrow('timeout')
  })

  it('mídia sem texto vira legenda ou [tipo]', async () => {
    await handleSmbMessageEchoes(
      echoChange({ ...textEcho, id: 'wamid.IMG', type: 'image', text: undefined, image: { id: 'm1', caption: 'Foto' } })
    )
    expect(mockCreate.mock.calls[0][0]).toMatchObject({ content: 'Foto', message_type: 'image' })

    mockCreate.mockClear()
    await handleSmbMessageEchoes(
      echoChange({ ...textEcho, id: 'wamid.STK', type: 'sticker', text: undefined, sticker: { id: 's1' } })
    )
    expect(mockCreate.mock.calls[0][0]).toMatchObject({ content: '[sticker]', message_type: 'text' })
  })

  it('eco sem "to" (telefone indisponível) é ignorado', async () => {
    const noPhone: Record<string, unknown> = { ...textEcho, to_user_id: 'BR.123' }
    delete noPhone.to
    await handleSmbMessageEchoes(echoChange(noPhone))

    expect(mockGetOrCreate).not.toHaveBeenCalled()
    expect(mockCreate).not.toHaveBeenCalled()
    expect(mockHuman).not.toHaveBeenCalled()
  })
})
