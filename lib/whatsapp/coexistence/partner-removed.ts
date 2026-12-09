import { supabase } from '@/lib/supabase'
import { settingsDb } from '@/lib/supabase-db'
import { COEXISTENCE_DISCONNECTED_AT_KEY, COEXISTENCE_STATUS_KEY } from './connection-status'

/** Id fixo: um novo PARTNER_REMOVED reativa o mesmo alerta em vez de empilhar duplicados. */
export const PARTNER_REMOVED_ALERT_ID = 'alert_coexistence_partner_removed'
export const PARTNER_REMOVED_ALERT_MESSAGE = 'Número desconectado pelo app WhatsApp Business'

export interface PartnerRemovedInfo {
  /** `disconnection_info.reason` do webhook (ex.: PRIMARY_INACTIVITY). */
  reason?: string | null
  /** `disconnection_info.initiated_by` do webhook (ex.: SYSTEM, BUSINESS). */
  initiatedBy?: string | null
  /** `waba_info.waba_id` do webhook. */
  wabaId?: string | null
}

/**
 * `account_update` com `event = PARTNER_REMOVED` (CA-14 / RN-08): o número saiu da coexistência.
 * Marca `coexistenceStatus = 'disconnected'`, grava a data e cria o alerta da conta.
 * A partir daí campanhas (dispatch/workflow) e a IA do inbox param de enviar.
 */
export async function handlePartnerRemoved(info: PartnerRemovedInfo = {}, now: Date = new Date()): Promise<void> {
  const nowIso = now.toISOString()

  await settingsDb.set(COEXISTENCE_STATUS_KEY, 'disconnected')
  await settingsDb.set(COEXISTENCE_DISCONNECTED_AT_KEY, nowIso)

  const { error } = await supabase.from('account_alerts').upsert({
    id: PARTNER_REMOVED_ALERT_ID,
    type: 'coexistence',
    code: null,
    message: PARTNER_REMOVED_ALERT_MESSAGE,
    details: JSON.stringify({
      title: 'Coexistência desconectada',
      details: `Motivo informado pela Meta: ${info.reason || 'não informado'} (iniciado por: ${info.initiatedBy || 'não informado'}).`,
      action: 'Campanhas e respostas automáticas da IA estão pausadas. Refaça a conexão do número com o app WhatsApp Business para voltar a enviar.',
    }),
    dismissed: false,
    created_at: nowIso,
  })

  if (error) {
    console.error('[Coexistência] Falha ao gravar alerta PARTNER_REMOVED:', error)
  }

  console.warn(
    '[Coexistência] PARTNER_REMOVED: número marcado como desconectado.',
    JSON.stringify({ reason: info.reason ?? null, initiatedBy: info.initiatedBy ?? null })
  )
}
