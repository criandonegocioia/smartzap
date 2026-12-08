/** Campos de webhook da coexistência (WhatsApp Business App + Cloud API). */
export type CoexistenceField =
  | 'history'
  | 'smb_message_echoes'
  | 'smb_app_state_sync'
  | 'account_update'

/** Formato mínimo de um item de `entry[].changes[]` do webhook da Meta. */
export interface WebhookChange {
  field?: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  value?: any
}

export type CoexistenceHandler = (change: WebhookChange) => void | Promise<void>

/** Tamanho de um campo que pode vir como lista; 0 quando ausente. */
export function countItems(value: unknown): number {
  return Array.isArray(value) ? value.length : 0
}
