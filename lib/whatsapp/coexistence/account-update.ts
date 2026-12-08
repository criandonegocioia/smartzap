import type { WebhookChange } from './types'

/**
 * `account_update`: eventos da conta (ex.: PARTNER_APP_INSTALLED, onboarding de coexistência).
 * Stub (T2): só registra o tipo do evento, sem dados pessoais.
 */
export async function handleAccountUpdate(change: WebhookChange): Promise<void> {
  const event = typeof change.value?.event === 'string' ? change.value.event : 'desconhecido'
  console.log('[Coexistência] account_update recebido:', JSON.stringify({ event }))
}
