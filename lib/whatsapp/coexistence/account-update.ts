import { handlePartnerRemoved } from './partner-removed'
import type { WebhookChange } from './types'

/**
 * `account_update`: eventos da conta (ex.: PARTNER_APP_INSTALLED, PARTNER_REMOVED).
 * - `PARTNER_REMOVED` (CA-14): desconecta a coexistência (status, alerta, campanhas e IA param).
 * - Demais eventos: só registra o tipo do evento, sem dados pessoais.
 */
export async function handleAccountUpdate(change: WebhookChange): Promise<void> {
  const value = change.value
  const event = typeof value?.event === 'string' ? value.event : 'desconhecido'

  if (event === 'PARTNER_REMOVED') {
    const info = value?.disconnection_info
    await handlePartnerRemoved({
      reason: typeof info?.reason === 'string' ? info.reason : null,
      initiatedBy: typeof info?.initiated_by === 'string' ? info.initiated_by : null,
      wabaId: typeof value?.waba_info?.waba_id === 'string' ? value.waba_info.waba_id : null,
    })
    return
  }

  console.log('[Coexistência] account_update recebido:', JSON.stringify({ event }))
}
