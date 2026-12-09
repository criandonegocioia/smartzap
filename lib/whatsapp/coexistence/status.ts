/**
 * Estado da coexistência (WhatsApp Business app + Cloud API) calculado a partir de `settings`.
 *
 * Função pura: recebe o retrato das chaves de `settings` e o "agora" e devolve o estado
 * que a tela de Configurações > WhatsApp mostra. Nunca recebe nem devolve token/segredo.
 *
 * Quem grava cada chave:
 * - T4 (onboard.ts): coexistenceStatus = 'connected', coexistenceOnboardedAt, request_ids, coexistenceSyncRequestedAt.
 * - T6 (webhook history): coexistenceHistoryStatus = 'declined' no erro 2593109 da Meta;
 *   'completed' quando o histórico terminar de chegar.
 * - T8 (account_update PARTNER_REMOVED): coexistenceStatus = 'disconnected'.
 */

/** Janela da Meta para pedir a sincronização após o onboarding (mesmo valor de onboard.ts). */
export const COEXISTENCE_SYNC_WINDOW_MS = 24 * 60 * 60 * 1000

/** Chave gravada pelo handler de histórico (T6). */
export const COEXISTENCE_HISTORY_STATUS_KEY = 'coexistenceHistoryStatus'

/** ID da configuração do Embedded Signup (painel da Meta > WhatsApp > Embedded Signup). Público. */
export const META_EMBEDDED_SIGNUP_CONFIG_KEY = 'metaEmbeddedSignupConfigId'

/** Formato aceito do ID da configuração do Embedded Signup: só dígitos, de 5 a 30. */
export const EMBEDDED_SIGNUP_CONFIG_ID_PATTERN = /^\d{5,30}$/

/** Formato aceito do App ID da Meta (`metaAppId`): só dígitos, de 5 a 30. */
export const META_APP_ID_PATTERN = /^\d{5,30}$/

/** Formato aceito da Chave Secreta do app da Meta (`metaAppSecret`): 16 a 64 caracteres hexadecimais. */
export const META_APP_SECRET_PATTERN = /^[0-9a-fA-F]{16,64}$/

/** Estados vindos do servidor. O estado "conectando" é só do cliente (janela da Meta aberta). */
export type CoexistenceState =
  | 'not_connected'
  | 'syncing'
  | 'connected'
  | 'history_declined'
  | 'window_expired'
  | 'disconnected'

export type CoexistenceSettingsSnapshot = {
  status?: string | null
  onboardedAt?: string | null
  syncRequestedAt?: string | null
  contactsRequestId?: string | null
  historyRequestId?: string | null
  historyStatus?: string | null
}

export type CoexistenceComputedStatus = {
  state: CoexistenceState
  status: string | null
  onboardedAt: string | null
  syncRequestedAt: string | null
  contactsRequestId?: string
  historyRequestId?: string
  historyStatus?: string
  windowExpiresAt: string | null
  canSync: boolean
}

/** Payload de GET /api/whatsapp/coexistence/status (só dados públicos). */
export type CoexistenceStatusPayload = CoexistenceComputedStatus & {
  appId: string | null
  configId: string | null
  graphVersion: string
}

function clean(value: string | null | undefined): string {
  return String(value ?? '').trim()
}

function parseDateMs(value: string): number | null {
  if (!value) return null
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? ms : null
}

export function computeCoexistenceStatus(
  snapshot: CoexistenceSettingsSnapshot,
  now: Date = new Date()
): CoexistenceComputedStatus {
  const status = clean(snapshot.status)
  const onboardedAt = clean(snapshot.onboardedAt)
  const syncRequestedAt = clean(snapshot.syncRequestedAt)
  const contactsRequestId = clean(snapshot.contactsRequestId)
  const historyRequestId = clean(snapshot.historyRequestId)
  const historyStatus = clean(snapshot.historyStatus)

  const onboardedMs = parseDateMs(onboardedAt)
  const windowExpiresMs = onboardedMs !== null ? onboardedMs + COEXISTENCE_SYNC_WINDOW_MS : null
  const windowOpen = windowExpiresMs !== null && now.getTime() <= windowExpiresMs

  const base = {
    status: status || null,
    onboardedAt: onboardedMs !== null ? onboardedAt : null,
    syncRequestedAt: syncRequestedAt || null,
    ...(contactsRequestId ? { contactsRequestId } : {}),
    ...(historyRequestId ? { historyRequestId } : {}),
    ...(historyStatus ? { historyStatus } : {}),
    windowExpiresAt: windowExpiresMs !== null ? new Date(windowExpiresMs).toISOString() : null,
  }

  if (status === 'disconnected') {
    return { ...base, state: 'disconnected', canSync: false }
  }

  if (status !== 'connected' || onboardedMs === null) {
    return { ...base, state: 'not_connected', canSync: false }
  }

  if (historyStatus === 'declined') {
    return { ...base, state: 'history_declined', canSync: false }
  }

  if (syncRequestedAt) {
    const state: CoexistenceState = historyStatus === 'completed' ? 'connected' : 'syncing'
    return { ...base, state, canSync: false }
  }

  // Sync ainda não pedido (falhou no onboarding): dentro das 24 h dá para tentar de novo.
  if (!windowOpen) {
    return { ...base, state: 'window_expired', canSync: false }
  }

  return { ...base, state: 'connected', canSync: true }
}
