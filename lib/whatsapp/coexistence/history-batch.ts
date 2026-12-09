/**
 * Importação do histórico da coexistência (T6) — processamento de UM lote.
 *
 * Grava as mensagens do app WhatsApp Business direto em `inbox_messages`,
 * SEM passar por `handleInboundMessage`, IA ou automações:
 * - `payload.source = 'history'` + tipo e ids originais;
 * - `created_at` = horário original da mensagem (campo `timestamp`, Unix em segundos);
 * - direção pelo campo `from` (número da empresa → outbound; cliente → inbound);
 * - tipos fora do CHECK de `message_type` viram 'text' com descrição em pt-BR;
 * - duplicadas são ignoradas (checagem prévia + captura do 23505 do índice único, quando existir).
 */

import { getSupabaseAdmin } from '@/lib/supabase'
import { getOrCreateConversation } from '@/lib/inbox/inbox-db'
import { normalizePhoneNumber } from '@/lib/phone-formatter'
import { settingsDb } from '@/lib/supabase-db'
import type { DeliveryStatus, InboxMessageType, MessageDirection } from '@/types'

/** Chave em `settings` lida pela tela da coexistência (T5). */
export const HISTORY_STATUS_KEY = 'coexistenceHistoryStatus'
export type HistoryStatus = 'in_progress' | 'completed' | 'declined'

/** Tamanho máximo de um lote (mensagens por chamada da rota de lote). */
export const HISTORY_BATCH_SIZE = 50

/** Mensagem crua do webhook `history` (formato da doc da Meta). */
export interface HistoryRawMessage {
  id?: string
  from?: string
  from_user_id?: string
  timestamp?: string | number
  type?: string
  history_context?: { status?: string }
  [key: string]: unknown
}

/** Uma mensagem do histórico já ligada à conversa (thread) de origem. */
export interface HistoryBatchItem {
  /** `threads[].id` da Meta */
  threadId: string
  /** Telefone do cliente (`threads[].context.wa_id`, ou o id da thread) */
  contactPhone: string
  phase?: number | null
  chunkOrder?: number | null
  message: HistoryRawMessage
}

/** Corpo publicado no QStash para `/api/whatsapp/coexistence/history-batch`. */
export interface HistoryBatch {
  /** `metadata.display_phone_number` — número da empresa, usado para saber a direção */
  businessPhone: string | null
  phoneNumberId: string | null
  items: HistoryBatchItem[]
  /** Último lote do último chunk (`progress = 100`): grava `completed` ao terminar. */
  markCompleted?: boolean
}

export interface HistoryBatchResult {
  inserted: number
  duplicates: number
  skipped: number
}

type InboxRow = {
  conversation_id: string
  direction: MessageDirection
  content: string
  message_type: InboxMessageType
  whatsapp_message_id: string
  delivery_status: DeliveryStatus
  payload: Record<string, unknown>
  created_at: string
}

const UNIQUE_VIOLATION = '23505'

/** Tipos aceitos pelo CHECK de `inbox_messages.message_type` (exceto 'internal_note'). */
const SUPPORTED_TYPES = new Set<InboxMessageType>([
  'text',
  'image',
  'audio',
  'video',
  'document',
  'template',
  'interactive',
])

/** Descrição em pt-BR para tipos sem texto. */
const TYPE_LABELS: Record<string, string> = {
  image: '[imagem]',
  audio: '[áudio]',
  voice: '[áudio]',
  video: '[vídeo]',
  document: '[documento]',
  sticker: '[figurinha]',
  location: '[localização]',
  contacts: '[contato]',
  media_placeholder: '[mídia]',
  template: '[modelo]',
  interactive: '[mensagem interativa]',
  button: '[botão]',
  order: '[pedido]',
  system: '[mensagem do sistema]',
  unsupported: '[mensagem não suportada]',
  errors: '[mensagem não suportada]',
}

const STATUS_MAP: Record<string, DeliveryStatus> = {
  pending: 'pending',
  sent: 'sent',
  delivered: 'delivered',
  read: 'read',
  played: 'read',
  error: 'failed',
}

function digits(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).replace(/\D/g, '') : ''
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/**
 * Direção pela doc: `from` traz o número da empresa nas mensagens que ela enviou e o
 * do cliente nas que ele enviou (`from` some quando o número do cliente não está disponível;
 * `from_user_id` só vem em mensagem do cliente).
 */
export function resolveDirection(
  message: HistoryRawMessage,
  businessPhone: string | null,
  contactPhone: string
): MessageDirection {
  if (message.from_user_id) return 'inbound'
  const from = digits(message.from)
  if (!from) return 'inbound'
  const business = digits(businessPhone)
  if (business && from === business) return 'outbound'
  if (from === digits(contactPhone)) return 'inbound'
  // Sem o número da empresa no payload: qualquer `from` diferente do cliente é da empresa.
  return business ? 'inbound' : 'outbound'
}

/** Converte o tipo da Meta para o CHECK do banco + conteúdo legível. */
export function mapHistoryContent(message: HistoryRawMessage): {
  messageType: InboxMessageType
  content: string
  originalType: string
} {
  const originalType = str(message.type) ?? 'unknown'
  const body = asRecord(message[originalType])

  if (originalType === 'text') {
    return { messageType: 'text', content: str(body.body) ?? '', originalType }
  }

  if (originalType === 'reaction') {
    const emoji = str(body.emoji)
    return { messageType: 'text', content: emoji ? `[reação: ${emoji}]` : '[reação removida]', originalType }
  }

  if (originalType === 'location') {
    const label = str(body.name) ?? str(body.address)
    return { messageType: 'text', content: label ? `[localização: ${label}]` : '[localização]', originalType }
  }

  if (originalType === 'button') {
    const text = str(body.text)
    return { messageType: 'text', content: text ?? TYPE_LABELS.button, originalType }
  }

  const label = TYPE_LABELS[originalType] ?? `[mensagem: ${originalType}]`
  const caption = str(body.caption)
  if (SUPPORTED_TYPES.has(originalType as InboxMessageType)) {
    return { messageType: originalType as InboxMessageType, content: caption ?? label, originalType }
  }
  if (originalType === 'voice') {
    return { messageType: 'audio', content: label, originalType }
  }
  return { messageType: 'text', content: caption ? `${label} ${caption}` : label, originalType }
}

/** Horário original (Unix em segundos) → ISO; `null` se inválido. */
export function toIsoTimestamp(ts: unknown): string | null {
  const n = Number(ts)
  if (!Number.isFinite(n) || n <= 0) return null
  const d = new Date(n * 1000)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/** Grava o status da importação (lido pela tela T5). Nunca lança. */
export async function setHistoryStatus(status: HistoryStatus): Promise<void> {
  try {
    await settingsDb.set(HISTORY_STATUS_KEY, status)
  } catch (error) {
    console.error('[Coexistência] falha ao gravar coexistenceHistoryStatus:', status, error)
  }
}

function getClient() {
  const client = getSupabaseAdmin()
  if (!client) throw new Error('Supabase admin client não configurado (SUPABASE_SECRET_KEY).')
  return client
}

async function findContactId(phone: string): Promise<string | undefined> {
  const { data } = await getClient().from('contacts').select('id').eq('phone', phone).maybeSingle()
  return (data as { id?: string } | null)?.id ?? undefined
}

async function findExistingIds(ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set()
  const { data, error } = await getClient()
    .from('inbox_messages')
    .select('whatsapp_message_id')
    .in('whatsapp_message_id', ids)
  if (error) throw new Error(`Falha ao checar duplicadas do histórico: ${error.message}`)
  return new Set(((data ?? []) as Array<{ whatsapp_message_id: string }>).map((r) => r.whatsapp_message_id))
}

/**
 * Insert-ignore: tenta em bloco; se o índice único (PR #3) acusar 23505 (corrida com outro
 * lote/webhook), refaz linha a linha ignorando só as duplicadas.
 */
async function insertIgnoringDuplicates(rows: InboxRow[]): Promise<{ inserted: InboxRow[]; duplicates: number }> {
  if (rows.length === 0) return { inserted: [], duplicates: 0 }
  const supabase = getClient()
  const { error } = await supabase.from('inbox_messages').insert(rows)
  if (!error) return { inserted: rows, duplicates: 0 }
  if (error.code !== UNIQUE_VIOLATION) throw new Error(`Falha ao gravar histórico: ${error.message}`)

  const inserted: InboxRow[] = []
  let duplicates = 0
  for (const row of rows) {
    const { error: rowError } = await supabase.from('inbox_messages').insert(row)
    if (!rowError) inserted.push(row)
    else if (rowError.code === UNIQUE_VIOLATION) duplicates++
    else throw new Error(`Falha ao gravar histórico: ${rowError.message}`)
  }
  return { inserted, duplicates }
}

/**
 * Atualiza a conversa sem mexer em `unread_count` (histórico não é mensagem nova):
 * soma `total_messages` e só avança `last_message_at`/preview se o histórico for mais recente.
 */
async function touchConversation(conversationId: string, rows: InboxRow[]): Promise<void> {
  if (rows.length === 0) return
  const supabase = getClient()
  const newest = rows.reduce((a, b) => (a.created_at >= b.created_at ? a : b))
  const { data } = await supabase
    .from('inbox_conversations')
    .select('last_message_at, total_messages')
    .eq('id', conversationId)
    .maybeSingle()
  const current = (data ?? {}) as { last_message_at?: string | null; total_messages?: number | null }

  const updates: Record<string, unknown> = { total_messages: (current.total_messages ?? 0) + rows.length }
  const currentLast = current.last_message_at ? new Date(current.last_message_at).getTime() : 0
  if (new Date(newest.created_at).getTime() > currentLast) {
    updates.last_message_at = newest.created_at
    updates.last_message_preview =
      newest.content.length > 100 ? `${newest.content.slice(0, 100)}...` : newest.content
  }
  const { error } = await supabase.from('inbox_conversations').update(updates).eq('id', conversationId)
  if (error) console.warn('[Coexistência] falha ao atualizar conversa do histórico:', error.message)
}

/** Processa um lote: resolve conversas, deduplica e grava. Idempotente (retry do QStash é seguro). */
export async function processHistoryBatch(batch: HistoryBatch): Promise<HistoryBatchResult> {
  const result: HistoryBatchResult = { inserted: 0, duplicates: 0, skipped: 0 }
  const items = Array.isArray(batch?.items) ? batch.items : []

  // Deduplica dentro do próprio lote e descarta itens sem id/telefone.
  const seen = new Set<string>()
  const valid: HistoryBatchItem[] = []
  for (const item of items) {
    const id = str(item?.message?.id)
    const phone = normalizePhoneNumber(String(item?.contactPhone ?? ''))
    if (!id || !phone) {
      result.skipped++
      continue
    }
    if (seen.has(id)) {
      result.duplicates++
      continue
    }
    seen.add(id)
    valid.push({ ...item, contactPhone: phone })
  }

  const existing = await findExistingIds([...seen])
  const conversationByPhone = new Map<string, string>()
  const rowsByConversation = new Map<string, InboxRow[]>()

  for (const item of valid) {
    const message = item.message
    const id = message.id as string
    if (existing.has(id)) {
      result.duplicates++
      continue
    }

    let conversationId = conversationByPhone.get(item.contactPhone)
    if (!conversationId) {
      const contactId = await findContactId(item.contactPhone)
      const conversation = await getOrCreateConversation(item.contactPhone, contactId)
      conversationId = conversation.id
      conversationByPhone.set(item.contactPhone, conversationId)
    }

    const { messageType, content, originalType } = mapHistoryContent(message)
    const historyStatus = str(message.history_context?.status)
    const row: InboxRow = {
      conversation_id: conversationId,
      direction: resolveDirection(message, batch.businessPhone, item.contactPhone),
      content,
      message_type: messageType,
      whatsapp_message_id: id,
      delivery_status: (historyStatus && STATUS_MAP[historyStatus]) || 'delivered',
      created_at: toIsoTimestamp(message.timestamp) ?? new Date().toISOString(),
      payload: {
        source: 'history',
        original_type: originalType,
        raw_id: id,
        thread_id: item.threadId,
        from: message.from ?? null,
        from_user_id: message.from_user_id ?? null,
        timestamp: message.timestamp ?? null,
        history_status: historyStatus,
        phase: item.phase ?? null,
        chunk_order: item.chunkOrder ?? null,
        phone_number_id: batch.phoneNumberId ?? null,
        raw: message,
      },
    }
    const list = rowsByConversation.get(conversationId) ?? []
    list.push(row)
    rowsByConversation.set(conversationId, list)
  }

  for (const [conversationId, rows] of rowsByConversation) {
    const { inserted, duplicates } = await insertIgnoringDuplicates(rows)
    result.inserted += inserted.length
    result.duplicates += duplicates
    await touchConversation(conversationId, inserted)
  }

  if (batch?.markCompleted) await setHistoryStatus('completed')

  console.log('[Coexistência] lote do histórico processado:', JSON.stringify(result))
  return result
}
