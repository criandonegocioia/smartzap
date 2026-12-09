import type { CoexistenceStatus } from './connection-status'

/**
 * Teto da Meta para números em coexistência (app WhatsApp Business + Cloud API):
 * throughput fixo de 20 mensagens por segundo (CA-18 / RN-12).
 */
export const COEXISTENCE_MAX_MPS = 20

/**
 * Decide a taxa (mensagens/segundo) do limitador da campanha.
 * - Coexistência conectada: `min(targetMps, 20)`; sem alvo (turbo desligado), 20.
 * - Qualquer outro caso: devolve `targetMps` sem mudança (`null` = sem limitador).
 */
export function resolveCampaignTargetMps(
  targetMps: number | null | undefined,
  coexistenceStatus: CoexistenceStatus | null | undefined
): number | null {
  const hasTarget = typeof targetMps === 'number' && Number.isFinite(targetMps) && targetMps > 0

  if (coexistenceStatus === 'connected') {
    return hasTarget ? Math.min(targetMps as number, COEXISTENCE_MAX_MPS) : COEXISTENCE_MAX_MPS
  }

  return hasTarget ? (targetMps as number) : null
}
