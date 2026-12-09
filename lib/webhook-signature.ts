import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Verificação da assinatura `X-Hub-Signature-256` do webhook da Meta.
 *
 * Política (RN-11, fail-closed):
 * - Segredo: `metaAppSecret` do banco (configurado pela UI) primeiro; env `META_APP_SECRET` de reserva.
 * - Sem segredo em nenhum dos dois: recusa e registra "webhook sem segredo configurado".
 * - Assinatura ausente/inválida com segredo: recusa.
 * - `WEBHOOK_SIGNATURE_MODE=open`: chave de rollback que restaura o comportamento antigo
 *   (só env `META_APP_SECRET`; sem ele, aceita sem verificar), com aviso no log.
 *
 * Referência: https://developers.facebook.com/docs/graph-api/webhooks/getting-started
 */

export const WEBHOOK_NO_SECRET_LOG = 'webhook sem segredo configurado'

export type WebhookSignatureResult =
  | { ok: true; mode: 'verified' | 'open' }
  | { ok: false; reason: 'no_secret' | 'invalid_signature' }

/** Compara a assinatura recebida com o HMAC-SHA256 esperado (comparação timing-safe). */
export function isValidHubSignature(input: {
  appSecret: string
  rawBody: string
  signatureHeader: string | null | undefined
}): boolean {
  const appSecret = String(input.appSecret || '').trim()
  const header = String(input.signatureHeader || '')
  if (!appSecret) return false
  if (!header.startsWith('sha256=')) return false

  const expected = `sha256=${createHmac('sha256', appSecret).update(input.rawBody, 'utf8').digest('hex')}`
  try {
    const a = Buffer.from(header)
    const b = Buffer.from(expected)
    if (a.length !== b.length) return false
    return timingSafeEqual(a, b)
  } catch {
    return false
  }
}

function isOpenMode(env: Record<string, string | undefined>): boolean {
  return String(env.WEBHOOK_SIGNATURE_MODE || '').trim().toLowerCase() === 'open'
}

/**
 * Decide se o POST do webhook pode ser processado.
 *
 * `getDbSecret` é injetado (a rota passa a leitura do `metaAppSecret` no banco)
 * para manter este módulo sem dependência de Supabase e testável.
 */
export async function verifyMetaWebhookRequest(input: {
  rawBody: string
  signatureHeader: string | null | undefined
  getDbSecret: () => Promise<string | null | undefined>
  env?: Record<string, string | undefined>
  logger?: Pick<Console, 'warn' | 'error'>
}): Promise<WebhookSignatureResult> {
  const env = input.env ?? process.env
  const logger = input.logger ?? console
  const envSecret = String(env.META_APP_SECRET || '').trim()

  if (isOpenMode(env)) {
    // Rollback: comportamento anterior (só env; sem env, não bloqueia).
    if (!envSecret) {
      logger.warn('[Webhook] WEBHOOK_SIGNATURE_MODE=open: assinatura NÃO verificada (sem META_APP_SECRET)')
      return { ok: true, mode: 'open' }
    }
    logger.warn('[Webhook] WEBHOOK_SIGNATURE_MODE=open: verificando só com META_APP_SECRET do env')
    return isValidHubSignature({ appSecret: envSecret, rawBody: input.rawBody, signatureHeader: input.signatureHeader })
      ? { ok: true, mode: 'verified' }
      : { ok: false, reason: 'invalid_signature' }
  }

  let dbSecret = ''
  try {
    dbSecret = String((await input.getDbSecret()) || '').trim()
  } catch {
    dbSecret = ''
  }

  const appSecret = dbSecret || envSecret
  if (!appSecret) {
    logger.error(WEBHOOK_NO_SECRET_LOG)
    return { ok: false, reason: 'no_secret' }
  }

  return isValidHubSignature({ appSecret, rawBody: input.rawBody, signatureHeader: input.signatureHeader })
    ? { ok: true, mode: 'verified' }
    : { ok: false, reason: 'invalid_signature' }
}
