import {
  createMessage,
  findMessageByWhatsAppId,
  getOrCreateConversation,
  switchToHumanMode,
} from '@/lib/inbox/inbox-db'
import { cancelDebounce } from '@/lib/ai/agents/chat-agent'
import { normalizePhoneNumber } from '@/lib/phone-formatter'
import type { InboxMessageType } from '@/types'
import { countItems, type WebhookChange } from './types'

/** Valor gravado em `inbox_messages.payload.source` para ecos do app Business. */
export const BUSINESS_APP_SOURCE = 'business_app'

/**
 * Item de `value.message_echoes[]` (doc Meta "Onboarding WhatsApp Business app users"):
 * `from`, `to` (ausente quando o número não está disponível), `to_user_id`, `id`,
 * `timestamp`, `type` e o conteúdo num objeto com o nome do tipo (ex.: `text.body`).
 */
interface MessageEcho {
  from?: string
  to?: string
  to_user_id?: string
  id?: string
  timestamp?: string
  type?: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any
}

const MEDIA_TYPES: ReadonlySet<string> = new Set(['image', 'audio', 'video', 'document'])

function mapMessageType(type: string | undefined): InboxMessageType {
  if (type && MEDIA_TYPES.has(type)) return type as InboxMessageType
  if (type === 'interactive') return 'interactive'
  return 'text'
}

/** Texto legível do eco: corpo do texto, legenda da mídia ou `[tipo]`. */
function extractContent(echo: MessageEcho): string {
  const type = echo.type || 'unknown'
  const body = echo[type]
  if (type === 'text' && typeof body?.body === 'string') return body.body
  if (typeof body?.caption === 'string' && body.caption) return body.caption
  return `[${type}]`
}

/** Violação de índice único (23505) — o índice de `whatsapp_message_id` vem do PR #3. */
function isUniqueViolation(error: unknown): boolean {
  const err = error as { code?: string; message?: string } | null
  if (err?.code === '23505') return true
  return /23505|duplicate key/i.test(err?.message ?? '')
}

/**
 * Processa um eco (mensagem que o dono enviou pelo app no celular).
 * Retorna `true` quando gravou a mensagem nova.
 */
async function processEcho(echo: MessageEcho): Promise<boolean> {
  if (!echo.to) {
    // Sem telefone do destinatário não há como achar a conversa (só `to_user_id`).
    console.warn('[Coexistência] eco sem "to"; ignorado')
    return false
  }

  // CA-19: mensagem que já existe (enviada pelo próprio SmartZap ou eco reentregue)
  // não vira cópia — e também não muda o modo da conversa.
  if (echo.id && (await findMessageByWhatsAppId(echo.id))) {
    return false
  }

  const phone = normalizePhoneNumber(echo.to)
  const conversation = await getOrCreateConversation(phone)

  try {
    // Mensagem de saída: o contador de não lidas e o modo de IA não são afetados.
    // O SmartZap não guarda "última mensagem do cliente": a janela de 24 h é
    // controlada pela Meta (erro 131047), então o eco não abre nem estende janela.
    await createMessage({
      conversation_id: conversation.id,
      direction: 'outbound',
      content: extractContent(echo),
      message_type: mapMessageType(echo.type),
      whatsapp_message_id: echo.id ?? null,
      delivery_status: 'sent',
      payload: {
        source: BUSINESS_APP_SOURCE,
        raw_type: echo.type ?? null,
        timestamp: echo.timestamp ?? null,
      },
    })
  } catch (error) {
    if (isUniqueViolation(error)) return false // corrida com outro webhook: já gravado
    throw error
  }

  // CA-10: o dono respondeu pelo celular → atendimento humano sem prazo (0 = sem expiração, PR #2).
  // A IA não é acionada aqui; o modo humano também barra respostas de IA pendentes.
  await switchToHumanMode(conversation.id, 0)
  cancelDebounce(conversation.id)
  return true
}

/**
 * `smb_message_echoes`: mensagens enviadas pelo app WhatsApp Business (eco).
 * Grava como saída com `payload.source = 'business_app'` e põe a conversa em modo humano.
 */
export async function handleSmbMessageEchoes(change: WebhookChange): Promise<void> {
  const echoes: MessageEcho[] = Array.isArray(change.value?.message_echoes)
    ? change.value.message_echoes
    : []

  let inserted = 0
  for (const echo of echoes) {
    if (await processEcho(echo)) inserted++
  }

  console.log(
    '[Coexistência] smb_message_echoes processado:',
    JSON.stringify({ echoes: countItems(change.value?.message_echoes), inserted })
  )
}
