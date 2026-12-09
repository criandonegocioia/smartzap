import { countItems, type WebhookChange } from './types'

/**
 * `smb_message_echoes`: mensagens enviadas pelo app WhatsApp Business (eco).
 * Stub (T2): só registra um resumo, sem dados pessoais.
 */
export async function handleSmbMessageEchoes(change: WebhookChange): Promise<void> {
  console.log(
    '[Coexistência] smb_message_echoes recebido:',
    JSON.stringify({ echoes: countItems(change.value?.message_echoes) })
  )
}
