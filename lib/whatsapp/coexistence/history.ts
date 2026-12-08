import { countItems, type WebhookChange } from './types'

/**
 * `history`: sincronização do histórico de conversas do app WhatsApp Business.
 * Stub (T2): só registra um resumo, sem dados pessoais.
 */
export async function handleHistory(change: WebhookChange): Promise<void> {
  const history: Array<{ threads?: unknown }> = Array.isArray(change.value?.history)
    ? change.value.history
    : []
  const threads = history.reduce((acc, h) => acc + countItems(h?.threads), 0)
  console.log('[Coexistência] history recebido:', JSON.stringify({ chunks: history.length, threads }))
}
