import { Client } from '@upstash/qstash'
import { settingsDb } from '@/lib/supabase-db'
import {
  HISTORY_BATCH_SIZE,
  HISTORY_STATUS_KEY,
  processHistoryBatch,
  setHistoryStatus,
  type HistoryBatch,
  type HistoryBatchItem,
  type HistoryRawMessage,
} from './history-batch'
import type { WebhookChange } from './types'

/** Erro da Meta: o dono desligou o compartilhamento do histórico no app (CA-08). */
export const HISTORY_DECLINED_ERROR_CODE = 2593109

/** Rota que processa um lote publicado no QStash. */
export const HISTORY_BATCH_PATH = '/api/whatsapp/coexistence/history-batch'

interface HistoryThread {
  id?: string
  type?: string
  context?: { wa_id?: string; group_id?: string; [key: string]: unknown }
  messages?: HistoryRawMessage[]
}

interface HistoryChunk {
  metadata?: { phase?: number; chunk_order?: number; progress?: number }
  threads?: HistoryThread[]
  errors?: Array<{ code?: number | string }>
}

function hasDeclinedError(errors: unknown): boolean {
  return (
    Array.isArray(errors) &&
    errors.some((e) => Number((e as { code?: unknown })?.code) === HISTORY_DECLINED_ERROR_CODE)
  )
}

/**
 * A doc diz que conversas em grupo não vêm no `history`. Mesmo assim, por segurança,
 * descarta threads com cara de grupo (não verificado na doc: `@g.us`, `group_id`, `type: 'group'`).
 */
export function isGroupThread(thread: HistoryThread): boolean {
  const id = String(thread?.id ?? '')
  return id.endsWith('@g.us') || Boolean(thread?.context?.group_id) || thread?.type === 'group'
}

/** Telefone do cliente: `context.wa_id`; sem ele, o id da thread se for só dígitos. */
function threadPhone(thread: HistoryThread): string | null {
  const waId = thread?.context?.wa_id
  if (typeof waId === 'string' && waId.trim()) return waId.trim()
  const id = String(thread?.id ?? '').trim()
  return /^\+?\d{8,15}$/.test(id) ? id : null
}

/** Achata as threads de um `change` em itens com a conversa de origem. Ignora grupos. */
export function extractHistoryItems(chunks: HistoryChunk[]): { items: HistoryBatchItem[]; groups: number; noPhone: number } {
  const items: HistoryBatchItem[] = []
  let groups = 0
  let noPhone = 0
  for (const chunk of chunks) {
    const phase = chunk?.metadata?.phase ?? null
    const chunkOrder = chunk?.metadata?.chunk_order ?? null
    for (const thread of Array.isArray(chunk?.threads) ? chunk.threads : []) {
      const messages = Array.isArray(thread?.messages) ? thread.messages : []
      if (isGroupThread(thread)) {
        groups += messages.length
        continue
      }
      const phone = threadPhone(thread)
      if (!phone) {
        noPhone += messages.length
        continue
      }
      for (const message of messages) {
        items.push({ threadId: String(thread.id ?? phone), contactPhone: phone, phase, chunkOrder, message })
      }
    }
  }
  return { items, groups, noPhone }
}

function getBaseUrl(): string | null {
  const explicit = process.env.NEXT_PUBLIC_APP_URL?.trim()
  if (explicit) return explicit.replace(/\/$/, '')
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim()) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.trim()}`
  if (process.env.VERCEL_URL?.trim()) return `https://${process.env.VERCEL_URL.trim()}`
  return null
}

/**
 * Fila só quando tudo que a rota de lote precisa existe: token para publicar, chave de
 * assinatura para a rota aceitar, URL pública e API key para passar pelo proxy.
 */
function getQueueConfig(): { client: Client; url: string; headers: Record<string, string> } | null {
  const token = process.env.QSTASH_TOKEN?.trim()
  const signingKey = process.env.QSTASH_CURRENT_SIGNING_KEY?.trim()
  const apiKey = process.env.SMARTZAP_API_KEY?.trim()
  const baseUrl = getBaseUrl()
  if (!token || !signingKey || !apiKey || !baseUrl) return null

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  }
  const bypassSecret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET?.trim()
  if (bypassSecret) headers['x-vercel-protection-bypass'] = bypassSecret

  return { client: new Client({ token }), url: `${baseUrl}${HISTORY_BATCH_PATH}`, headers }
}

function dedupeId(batch: HistoryBatch): string {
  const first = String(batch.items[0]?.message?.id ?? '')
  const last = String(batch.items[batch.items.length - 1]?.message?.id ?? '')
  return `history_${first}_${last}_${batch.items.length}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 200)
}

/**
 * Enfileira os lotes no QStash (um por vez na fila, `parallelism: 1`, para o `completed`
 * sair depois dos anteriores). Sem QStash configurado — ou se a publicação falhar —
 * processa o lote na hora, para não perder dados.
 */
export async function enqueueHistoryBatches(batches: HistoryBatch[]): Promise<{ queued: number; inline: number }> {
  const queue = getQueueConfig()
  if (!queue && batches.length > 0) {
    console.warn('[Coexistência] QStash não configurado; histórico processado na hora em lotes de', HISTORY_BATCH_SIZE)
  }

  let queued = 0
  let inline = 0
  for (const batch of batches) {
    if (queue) {
      try {
        await queue.client.publishJSON({
          url: queue.url,
          body: batch,
          headers: queue.headers,
          retries: 3,
          deduplicationId: dedupeId(batch),
          flowControl: { key: 'coexistence-history', parallelism: 1 },
        })
        queued++
        continue
      } catch (error) {
        console.error('[Coexistência] falha ao enfileirar lote do histórico; processando na hora:', error)
      }
    }
    await processHistoryBatch(batch)
    inline++
  }
  return { queued, inline }
}

/**
 * `history`: sincronização do histórico de conversas do app WhatsApp Business (T6).
 * - erro 2593109 → `coexistenceHistoryStatus = 'declined'`;
 * - primeiro chunk → `in_progress`; `progress = 100` → `completed` (no último lote);
 * - mensagens vão em lotes de até 50 para `/api/whatsapp/coexistence/history-batch`.
 * Nunca aciona IA nem automações.
 */
export async function handleHistory(change: WebhookChange): Promise<void> {
  const value = change.value ?? {}
  const chunks: HistoryChunk[] = Array.isArray(value.history) ? value.history : []

  if (hasDeclinedError(value.errors) || chunks.some((c) => hasDeclinedError(c?.errors))) {
    console.log('[Coexistência] histórico recusado pelo dono (erro 2593109)')
    await setHistoryStatus('declined')
    return
  }

  const dataChunks = chunks.filter((c) => Array.isArray(c?.threads))
  if (dataChunks.length === 0) {
    console.log('[Coexistência] history sem threads; nada a importar')
    return
  }

  const isFinal = dataChunks.some((c) => Number(c?.metadata?.progress) >= 100)
  if (!isFinal) {
    const current = await settingsDb.get(HISTORY_STATUS_KEY).catch(() => null)
    if (current !== 'in_progress' && current !== 'completed') await setHistoryStatus('in_progress')
  }

  const { items, groups, noPhone } = extractHistoryItems(dataChunks)
  const businessPhone = typeof value.metadata?.display_phone_number === 'string' ? value.metadata.display_phone_number : null
  const phoneNumberId = typeof value.metadata?.phone_number_id === 'string' ? value.metadata.phone_number_id : null

  const batches: HistoryBatch[] = []
  for (let i = 0; i < items.length; i += HISTORY_BATCH_SIZE) {
    batches.push({ businessPhone, phoneNumberId, items: items.slice(i, i + HISTORY_BATCH_SIZE) })
  }
  if (isFinal) {
    if (batches.length > 0) batches[batches.length - 1].markCompleted = true
    else await setHistoryStatus('completed')
  }

  const { queued, inline } = await enqueueHistoryBatches(batches)
  console.log(
    '[Coexistência] history recebido:',
    JSON.stringify({ chunks: dataChunks.length, messages: items.length, groups, noPhone, queued, inline, final: isFinal })
  )
}
