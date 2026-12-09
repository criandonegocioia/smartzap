import { settingsDb } from '@/lib/supabase-db'

/**
 * Estado da coexistência (app WhatsApp Business + Cloud API) gravado em `settings`.
 * As chaves `coexistenceStatus` e `coexistenceOnboardedAt` nascem no onboarding (T4);
 * `coexistenceDisconnectedAt` é gravada aqui quando a Meta avisa `PARTNER_REMOVED`.
 * `settingsDb.set` invalida o cache Redis `settings:<key>`, então a leitura seguinte já vê o valor novo.
 */
export const COEXISTENCE_STATUS_KEY = 'coexistenceStatus'
export const COEXISTENCE_DISCONNECTED_AT_KEY = 'coexistenceDisconnectedAt'

export type CoexistenceStatus = 'connected' | 'disconnected'

/** Motivo exibido quando um envio é recusado porque o número foi desconectado. */
export const COEXISTENCE_DISCONNECTED_REASON =
  'Número desconectado pelo app WhatsApp Business. Reconecte a coexistência antes de enviar.'

/** Normaliza o valor salvo em `settings`; qualquer outro valor vira `null` (número sem coexistência). */
export function parseCoexistenceStatus(raw: string | null | undefined): CoexistenceStatus | null {
  const value = String(raw ?? '').trim().toLowerCase()
  return value === 'connected' || value === 'disconnected' ? value : null
}

/**
 * Lê o estado da coexistência. Falha de leitura vira `null` (fail-open): um erro
 * transitório de banco/Redis não pode travar campanhas de números sem coexistência.
 */
export async function getCoexistenceStatus(): Promise<CoexistenceStatus | null> {
  try {
    return parseCoexistenceStatus(await settingsDb.get(COEXISTENCE_STATUS_KEY))
  } catch (e) {
    console.warn('[Coexistência] Falha ao ler coexistenceStatus (seguindo como sem coexistência):', e)
    return null
  }
}

export async function isCoexistenceDisconnected(): Promise<boolean> {
  return (await getCoexistenceStatus()) === 'disconnected'
}
