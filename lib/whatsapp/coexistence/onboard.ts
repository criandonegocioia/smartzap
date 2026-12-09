/**
 * Onboarding da coexistência (WhatsApp Business app + Cloud API) no servidor.
 *
 * Fluxo (doc Meta: Embedded Signup > Onboarding WhatsApp Business app users):
 * 1. Troca o `code` do Embedded Signup pelo token de negócio (GET /oauth/access_token).
 * 2. Assina o app no WABA (POST /{wabaId}/subscribed_apps).
 * 3. Grava as credenciais em `settings` (settingsDb.set invalida o cache Redis `settings:<chave>`).
 * 4. Pede UMA vez a sincronização de contatos e histórico (POST /{phoneNumberId}/smb_app_data),
 *    só dentro de 24 h do onboarding.
 *
 * IMPORTANTE: número em coexistência JÁ está registrado pelo app Business.
 * Este módulo NUNCA chama `/{phoneNumberId}/register`.
 *
 * Segurança: o token, o `code` e o app secret nunca são logados nem devolvidos.
 */

import { z } from 'zod'
import { settingsDb } from '@/lib/supabase-db'
import { getMetaAppCredentials } from '@/lib/meta-app-credentials'
import { getMetaGraphVersion } from '@/lib/whatsapp-meta-client'
import { fetchWithTimeout, safeJson } from '@/lib/server-http'
import { mapWhatsAppError } from '@/lib/whatsapp-errors'

const META_ID_RE = /^\d{5,30}$/
const GRAPH_TIMEOUT_MS = 15_000

/** Janela da Meta para pedir a sincronização após o onboarding. */
export const COEXISTENCE_SYNC_WINDOW_MS = 24 * 60 * 60 * 1000

/** Chaves gravadas em `settings` (mesmos nomes do fluxo manual de credenciais). */
export const COEXISTENCE_SETTINGS_KEYS = {
  phoneNumberId: 'phoneNumberId',
  businessAccountId: 'businessAccountId',
  accessToken: 'accessToken',
  isConnected: 'isConnected',
  status: 'coexistenceStatus',
  onboardedAt: 'coexistenceOnboardedAt',
  contactsSyncRequestId: 'coexistenceContactsSyncRequestId',
  historySyncRequestId: 'coexistenceHistorySyncRequestId',
  syncRequestedAt: 'coexistenceSyncRequestedAt',
} as const

export const coexistenceOnboardSchema = z.object({
  code: z.string().trim().min(1, 'code é obrigatório'),
  wabaId: z.string().trim().regex(META_ID_RE, 'wabaId inválido'),
  phoneNumberId: z.string().trim().regex(META_ID_RE, 'phoneNumberId inválido'),
})

export type CoexistenceOnboardInput = z.infer<typeof coexistenceOnboardSchema>

/** Erro com status HTTP e mensagem em pt-BR já segura para o cliente. */
export class CoexistenceError extends Error {
  readonly status: number
  readonly metaCode?: number

  constructor(message: string, status: number, metaCode?: number) {
    super(message)
    this.name = 'CoexistenceError'
    this.status = status
    this.metaCode = metaCode
  }
}

export type CoexistenceSyncResult = {
  contactsRequestId: string
  historyRequestId: string
  requestedAt: string
}

export type CoexistenceOnboardResult = {
  phoneNumberId: string
  wabaId: string
  onboardedAt: string
  sync:
    | ({ ok: true } & CoexistenceSyncResult)
    | { ok: false; error: string }
}

/** Mesmo formato do `maskTokenPreview` usado nas rotas de webhook/diagnóstico. */
export function maskSecretPreview(value: string | null | undefined): string {
  if (!value) return '—'
  const t = String(value)
  if (t.length <= 8) return `${t.slice(0, 2)}…(${t.length})`
  return `${t.slice(0, 3)}…${t.slice(-3)}(${t.length})`
}

function redact(text: string, secrets: Array<string | undefined>): string {
  let out = text
  for (const secret of secrets) {
    if (secret && secret.length >= 4) {
      out = out.split(secret).join(maskSecretPreview(secret))
    }
  }
  return out
}

function graphUrl(path: string, params?: Record<string, string>): string {
  const url = new URL(`https://graph.facebook.com/${getMetaGraphVersion()}/${path.replace(/^\/+/, '')}`)
  if (params) {
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
  }
  return url.toString()
}

type GraphCall = {
  step: string
  method: 'GET' | 'POST'
  url: string
  accessToken?: string
  body?: Record<string, unknown>
  /** Status devolvido quando a Meta responde HTTP 4xx (padrão 502). */
  clientErrorStatus?: number
  secrets: Array<string | undefined>
}

async function callGraph<T extends Record<string, unknown>>(call: GraphCall): Promise<T> {
  const headers: Record<string, string> = {}
  if (call.accessToken) headers.Authorization = `Bearer ${call.accessToken}`
  if (call.body) headers['Content-Type'] = 'application/json'

  let res: Response
  try {
    res = await fetchWithTimeout(call.url, {
      method: call.method,
      headers,
      body: call.body ? JSON.stringify(call.body) : undefined,
      cache: 'no-store',
      timeoutMs: GRAPH_TIMEOUT_MS,
    })
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err)
    console.error(`[coexistence] Falha de rede em ${call.step}:`, redact(raw, call.secrets))
    throw new CoexistenceError(`Falha de comunicação com a Meta (${call.step}). Tente novamente.`, 502)
  }

  const payload = (await safeJson<Record<string, unknown>>(res)) ?? {}

  if (!res.ok) {
    const error =
      payload.error && typeof payload.error === 'object'
        ? (payload.error as Record<string, unknown>)
        : {}
    const metaCode = typeof error.code === 'number' ? error.code : undefined
    const metaMessage = typeof error.message === 'string' ? redact(error.message, call.secrets) : ''

    console.error(
      `[coexistence] Meta recusou ${call.step}: HTTP ${res.status}` +
        (metaCode !== undefined ? ` código ${metaCode}` : '') +
        (metaMessage ? ` — ${metaMessage}` : '')
    )

    const mapped = metaCode !== undefined ? mapWhatsAppError(metaCode) : null
    const friendly =
      mapped && mapped.category !== 'unknown'
        ? mapped.userMessage
        : `A Meta recusou a etapa "${call.step}"${metaCode !== undefined ? ` (código ${metaCode})` : ''}.`

    const status = res.status >= 400 && res.status < 500 ? (call.clientErrorStatus ?? 502) : 502
    throw new CoexistenceError(friendly, status, metaCode)
  }

  return payload as T
}

async function exchangeCodeForToken(code: string, appId: string, appSecret: string): Promise<string> {
  const data = await callGraph<{ access_token?: unknown }>({
    step: 'troca do código pelo token',
    method: 'GET',
    url: graphUrl('oauth/access_token', { client_id: appId, client_secret: appSecret, code }),
    // Código inválido/expirado é erro do cliente: precisa refazer o Embedded Signup.
    clientErrorStatus: 400,
    secrets: [code, appSecret],
  })

  const token = typeof data.access_token === 'string' ? data.access_token.trim() : ''
  if (!token) {
    throw new CoexistenceError('A Meta não devolveu o token de acesso. Refaça a conexão.', 502)
  }
  return token
}

async function subscribeAppToWaba(wabaId: string, accessToken: string): Promise<void> {
  await callGraph({
    step: 'assinatura do app no WABA',
    method: 'POST',
    url: graphUrl(`${wabaId}/subscribed_apps`),
    accessToken,
    secrets: [accessToken],
  })
}

async function requestSmbAppData(
  phoneNumberId: string,
  accessToken: string,
  syncType: 'smb_app_state_sync' | 'history'
): Promise<string> {
  const data = await callGraph<{ request_id?: unknown }>({
    step: syncType === 'history' ? 'sincronização do histórico' : 'sincronização dos contatos',
    method: 'POST',
    url: graphUrl(`${phoneNumberId}/smb_app_data`),
    accessToken,
    body: { messaging_product: 'whatsapp', sync_type: syncType },
    secrets: [accessToken],
  })
  return typeof data.request_id === 'string' || typeof data.request_id === 'number'
    ? String(data.request_id)
    : ''
}

async function readSetting(key: string): Promise<string> {
  return String((await settingsDb.get(key)) ?? '').trim()
}

/**
 * Pede à Meta a sincronização única de contatos e histórico do app Business.
 * Reaproveitada pelo botão "tentar de novo" (T5).
 *
 * Regras da Meta: só dentro de 24 h do onboarding e uma única vez por tipo.
 * Se os contatos já foram pedidos e o histórico falhou, a nova chamada pede só o histórico.
 */
export async function requestCoexistenceSync(opts: { now?: Date } = {}): Promise<CoexistenceSyncResult> {
  const now = opts.now ?? new Date()
  const keys = COEXISTENCE_SETTINGS_KEYS

  const [onboardedAt, syncRequestedAt, phoneNumberId, accessToken, contactsDone, historyDone] =
    await Promise.all([
      readSetting(keys.onboardedAt),
      readSetting(keys.syncRequestedAt),
      readSetting(keys.phoneNumberId),
      readSetting(keys.accessToken),
      readSetting(keys.contactsSyncRequestId),
      readSetting(keys.historySyncRequestId),
    ])

  const onboardedMs = onboardedAt ? Date.parse(onboardedAt) : NaN
  if (!Number.isFinite(onboardedMs)) {
    throw new CoexistenceError('Coexistência ainda não conectada. Conecte o número antes de sincronizar.', 400)
  }

  if (syncRequestedAt) {
    throw new CoexistenceError(
      'A sincronização de contatos e histórico já foi solicitada. A Meta só permite uma vez.',
      409
    )
  }

  if (now.getTime() - onboardedMs > COEXISTENCE_SYNC_WINDOW_MS) {
    throw new CoexistenceError('Prazo de 24h da Meta encerrado', 400)
  }

  if (!phoneNumberId || !accessToken) {
    throw new CoexistenceError('Credenciais do WhatsApp ausentes. Refaça a conexão.', 400)
  }

  // Grava cada request_id logo após o sucesso: a Meta não aceita repetir o mesmo tipo.
  let contactsRequestId = contactsDone
  if (!contactsRequestId) {
    contactsRequestId = (await requestSmbAppData(phoneNumberId, accessToken, 'smb_app_state_sync')) || 'solicitado'
    await settingsDb.set(keys.contactsSyncRequestId, contactsRequestId)
  }

  let historyRequestId = historyDone
  if (!historyRequestId) {
    historyRequestId = (await requestSmbAppData(phoneNumberId, accessToken, 'history')) || 'solicitado'
    await settingsDb.set(keys.historySyncRequestId, historyRequestId)
  }

  const requestedAt = new Date().toISOString()
  await settingsDb.set(keys.syncRequestedAt, requestedAt)

  return { contactsRequestId, historyRequestId, requestedAt }
}

/**
 * Onboarding completo da coexistência. Deve rodar logo após o Embedded Signup:
 * o `code` vale pouco tempo, por isso não há fila.
 */
export async function onboardCoexistence(
  input: CoexistenceOnboardInput,
  opts: { now?: Date } = {}
): Promise<CoexistenceOnboardResult> {
  const { code, wabaId, phoneNumberId } = coexistenceOnboardSchema.parse(input)
  const keys = COEXISTENCE_SETTINGS_KEYS

  const app = await getMetaAppCredentials()
  if (!app) {
    throw new CoexistenceError(
      'App ID e App Secret da Meta não configurados. Preencha em Configurações > Meta App antes de conectar.',
      400
    )
  }

  const accessToken = await exchangeCodeForToken(code, app.appId, app.appSecret)
  await subscribeAppToWaba(wabaId, accessToken)

  const onboardedAt = (opts.now ?? new Date()).toISOString()

  await settingsDb.set(keys.phoneNumberId, phoneNumberId)
  await settingsDb.set(keys.businessAccountId, wabaId)
  await settingsDb.set(keys.accessToken, accessToken)
  await settingsDb.set(keys.isConnected, 'true')
  await settingsDb.set(keys.status, 'connected')
  await settingsDb.set(keys.onboardedAt, onboardedAt)
  // Novo onboarding abre nova janela de 24 h na Meta: zera o controle de sincronização.
  await settingsDb.set(keys.contactsSyncRequestId, '')
  await settingsDb.set(keys.historySyncRequestId, '')
  await settingsDb.set(keys.syncRequestedAt, '')

  let sync: CoexistenceOnboardResult['sync']
  try {
    sync = { ok: true, ...(await requestCoexistenceSync({ now: opts.now })) }
  } catch (err) {
    const message = err instanceof CoexistenceError ? err.message : 'Falha ao pedir a sincronização.'
    console.error('[coexistence] Sincronização não solicitada:', message)
    sync = { ok: false, error: message }
  }

  return { phoneNumberId, wabaId, onboardedAt, sync }
}
