import { countItems, type WebhookChange } from './types'

/**
 * `smb_app_state_sync`: sincronização de contatos do app WhatsApp Business.
 * Stub (T2): só registra um resumo, sem dados pessoais.
 */
export async function handleSmbAppStateSync(change: WebhookChange): Promise<void> {
  console.log(
    '[Coexistência] smb_app_state_sync recebido:',
    JSON.stringify({ items: countItems(change.value?.state_sync) })
  )
}
