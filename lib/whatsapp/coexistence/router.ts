import { handleAccountUpdate } from './account-update'
import { handleHistory } from './history'
import { handleSmbAppStateSync } from './smb-app-state-sync'
import { handleSmbMessageEchoes } from './smb-message-echoes'
import type { CoexistenceField, CoexistenceHandler, WebhookChange } from './types'

export type { CoexistenceField, WebhookChange } from './types'

const handlers: Record<CoexistenceField, CoexistenceHandler> = {
  history: handleHistory,
  smb_message_echoes: handleSmbMessageEchoes,
  smb_app_state_sync: handleSmbAppStateSync,
  account_update: handleAccountUpdate,
}

/**
 * Roteia um `change` do webhook pelo `change.field`.
 * Retorna `true` quando um handler de coexistência tratou o change (a rota faz `continue`);
 * `false` para os demais campos (`messages`, `statuses`, templates…), que seguem o fluxo atual.
 */
export async function routeCoexistenceChange(
  change: WebhookChange | null | undefined
): Promise<boolean> {
  const field = change?.field
  if (!change || !field || !Object.prototype.hasOwnProperty.call(handlers, field)) return false
  await handlers[field as CoexistenceField](change)
  return true
}
