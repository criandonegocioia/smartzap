import { getWhatsAppCredentials } from '@/lib/whatsapp-credentials'
import { fetchWithTimeout, safeJson } from '@/lib/server-http'

const DEFAULT_META_GRAPH_VERSION = 'v24.0'
const META_GRAPH_VERSION_RE = /^v\d+\.\d+$/
const META_ID_RE = /^\d{5,30}$/

export type WhatsAppCredentialSource = 'database' | 'env' | 'mixed' | 'none'

export interface ResolvedWhatsAppMetaCredentials {
  accessToken: string
  phoneNumberId: string
  businessAccountId: string
  businessPortfolioId: string
  source: WhatsAppCredentialSource
}

export type MetaGraphResult<T = Record<string, unknown>> =
  | { ok: true; data: T }
  | {
      ok: false
      code: 'nao_configurado' | 'http_error' | 'network_error'
      status?: number
      message: string
      details?: unknown
    }

/**
 * Retorna a versão da Graph API da Meta configurada via WHATSAPP_GRAPH_VERSION,
 * com fallback seguro para v24.0.
 */
export function getMetaGraphVersion(): string {
  const raw = process.env.WHATSAPP_GRAPH_VERSION?.trim()
  if (raw && META_GRAPH_VERSION_RE.test(raw)) {
    return raw
  }
  return DEFAULT_META_GRAPH_VERSION
}

/**
 * Valida se um ID da Meta (WABA ID, Phone Number ID ou Business ID) contém apenas
 * dígitos no comprimento esperado, evitando path traversal/injection.
 */
export function isValidMetaId(id: string): boolean {
  return META_ID_RE.test(id.trim())
}

function isMetaAuthOrPermissionError(
  result: Extract<MetaGraphResult<unknown>, { ok: false }>
): boolean {
  if (result.status === 401 || result.status === 403) return true
  const details =
    result.details && typeof result.details === 'object'
      ? (result.details as Record<string, unknown>)
      : null
  const errorCode = typeof details?.code === 'number' ? details.code : undefined
  return errorCode === 10 || errorCode === 190 || errorCode === 200
}

/**
 * Formata uma resposta de erro da Graph API em mensagem legível, sem expor segredos,
 * incluindo orientação acionável para erros de permissão ou token.
 */
export function formatMetaGraphError(
  result: Extract<MetaGraphResult<unknown>, { ok: false }>
): string {
  const base =
    result.code === 'http_error' && result.status
      ? `Meta Graph API HTTP ${result.status}: ${result.message}`
      : result.message

  if (result.code === 'http_error' && isMetaAuthOrPermissionError(result)) {
    return `${base} — Verifique as permissões do System User (whatsapp_business_management, whatsapp_business_messaging, business_management) em https://business.facebook.com/settings/system-users`
  }

  return base
}

/**
 * Resolve e valida um ID da Meta (phoneNumberId ou businessAccountId) a partir de
 * um override opcional ou das credenciais configuradas.
 */
export async function resolveMetaTarget(
  kind: 'phoneNumberId' | 'businessAccountId',
  override?: string
): Promise<
  | { ok: true; id: string; accessToken: string }
  | { ok: false; message: string }
> {
  const creds = await resolveWhatsAppMetaCredentials()
  const rawId =
    override?.trim() ||
    (kind === 'phoneNumberId' ? creds.phoneNumberId : creds.businessAccountId)

  if (!rawId) {
    const label =
      kind === 'phoneNumberId'
        ? 'Phone Number ID (configure em Ajustes, defina WHATSAPP_PHONE_NUMBER_ID ou informe phoneNumberId)'
        : 'WABA ID (configure em Ajustes, defina WHATSAPP_WABA_ID ou informe wabaId)'
    return { ok: false, message: `${label} não configurado.` }
  }

  if (!isValidMetaId(rawId)) {
    const fieldName = kind === 'phoneNumberId' ? 'Phone Number ID' : 'WABA ID'
    return {
      ok: false,
      message: `${fieldName} inválido: informe apenas dígitos (5 a 30 caracteres).`,
    }
  }

  return { ok: true, id: rawId, accessToken: creds.accessToken }
}

/**
 * Resolve credenciais do WhatsApp priorizando Supabase Settings e fazendo
 * fallback por campo para variáveis de ambiente. Nunca expõe ou loga o token.
 */
export async function resolveWhatsAppMetaCredentials(): Promise<ResolvedWhatsAppMetaCredentials> {
  let dbCreds: {
    accessToken?: string
    phoneNumberId?: string
    businessAccountId?: string
  } | null = null

  try {
    dbCreds = await getWhatsAppCredentials()
  } catch {
    dbCreds = null
  }

  let dbBusinessId = ''
  try {
    const { settingsDb } = await import('@/lib/supabase-db')
    const rawBusinessId = await settingsDb.get('metaBusinessId')
    dbBusinessId = String(rawBusinessId || '').trim()
  } catch {
    dbBusinessId = ''
  }

  const dbToken = dbCreds?.accessToken?.trim() || ''
  const dbPhoneId = dbCreds?.phoneNumberId?.trim() || ''
  const dbWabaId = dbCreds?.businessAccountId?.trim() || ''

  const envToken = process.env.WHATSAPP_TOKEN?.trim() || ''
  const envPhoneId =
    process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() ||
    process.env.WHATSAPP_PHONE_ID?.trim() ||
    ''
  const envWabaId =
    process.env.WHATSAPP_WABA_ID?.trim() ||
    process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim() ||
    ''
  const envBusinessId =
    process.env.WHATSAPP_BUSINESS_PORTFOLIO_ID?.trim() || ''

  const accessToken = dbToken || envToken
  const phoneNumberId = dbPhoneId || envPhoneId
  const businessAccountId = dbWabaId || envWabaId
  const businessPortfolioId = dbBusinessId || envBusinessId

  const usedDb = Boolean(dbToken || dbPhoneId || dbWabaId || dbBusinessId)
  const usedEnv = Boolean(
    (!dbToken && envToken) ||
      (!dbPhoneId && envPhoneId) ||
      (!dbWabaId && envWabaId) ||
      (!dbBusinessId && envBusinessId)
  )

  let source: WhatsAppCredentialSource = 'none'
  if (usedDb && usedEnv) {
    source = 'mixed'
  } else if (usedDb) {
    source = 'database'
  } else if (usedEnv) {
    source = 'env'
  }

  return {
    accessToken,
    phoneNumberId,
    businessAccountId,
    businessPortfolioId,
    source,
  }
}

function buildGraphUrl(
  path: string,
  params?: Record<string, string | number | undefined>
): string {
  const version = getMetaGraphVersion()
  const normalizedPath = path.replace(/^\/+/, '')
  const url = new URL(`https://graph.facebook.com/${version}/${normalizedPath}`)

  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== '') {
        url.searchParams.set(key, String(value))
      }
    }
  }

  return url.toString()
}

function extractHttpErrorResult(
  status: number,
  payload: unknown
): MetaGraphResult<never> {
  const obj =
    payload && typeof payload === 'object'
      ? (payload as Record<string, unknown>)
      : null
  const nestedError =
    obj?.error && typeof obj.error === 'object'
      ? (obj.error as Record<string, unknown>)
      : null

  const message =
    (typeof nestedError?.message === 'string' && nestedError.message) ||
    (typeof obj?.message === 'string' && obj.message) ||
    `Erro HTTP ${status} na Graph API da Meta`

  return {
    ok: false,
    code: 'http_error',
    status,
    message,
    details: nestedError ?? payload ?? undefined,
  }
}

function extractNetworkErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'AbortError') {
      return 'Timeout ao consultar a Graph API da Meta'
    }
    return error.message || 'Erro de rede ao consultar a Graph API da Meta'
  }
  return 'Erro de rede ao consultar a Graph API da Meta'
}

async function executeMetaGraphRequest<T = Record<string, unknown>>(opts: {
  method: 'GET' | 'POST' | 'DELETE'
  path: string
  params?: Record<string, string | number | undefined>
  body?: Record<string, unknown>
  accessToken?: string
  timeoutMs: number
}): Promise<MetaGraphResult<T>> {
  const token =
    opts.accessToken !== undefined
      ? opts.accessToken.trim()
      : (await resolveWhatsAppMetaCredentials()).accessToken

  if (!token) {
    return {
      ok: false,
      code: 'nao_configurado',
      message:
        'Credenciais WhatsApp não configuradas (configure em Ajustes ou defina WHATSAPP_TOKEN).',
    }
  }

  const url = buildGraphUrl(opts.path, opts.params)
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  }
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }

  try {
    const res = await fetchWithTimeout(url, {
      method: opts.method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      cache: 'no-store',
      timeoutMs: opts.timeoutMs,
    })

    const payload = await safeJson<T>(res)
    if (!res.ok) {
      return extractHttpErrorResult(res.status, payload)
    }

    return {
      ok: true,
      data: payload ?? ({} as T),
    }
  } catch (error) {
    return {
      ok: false,
      code: 'network_error',
      message: extractNetworkErrorMessage(error),
    }
  }
}

/**
 * Executa uma requisição GET autenticada na Graph API da Meta.
 */
export async function metaGraphGet<T = Record<string, unknown>>(
  path: string,
  params?: Record<string, string | number | undefined>,
  accessToken?: string
): Promise<MetaGraphResult<T>> {
  return executeMetaGraphRequest<T>({
    method: 'GET',
    path,
    params,
    accessToken,
    timeoutMs: 30_000,
  })
}

/**
 * Executa uma requisição POST JSON autenticada na Graph API da Meta.
 */
export async function metaGraphPost<T = Record<string, unknown>>(
  path: string,
  body: Record<string, unknown>,
  accessToken?: string
): Promise<MetaGraphResult<T>> {
  return executeMetaGraphRequest<T>({
    method: 'POST',
    path,
    body,
    accessToken,
    timeoutMs: 40_000,
  })
}

/**
 * Executa uma requisição DELETE autenticada na Graph API da Meta.
 */
export async function metaGraphDelete<T = Record<string, unknown>>(
  path: string,
  params?: Record<string, string | number | undefined>,
  accessToken?: string
): Promise<MetaGraphResult<T>> {
  return executeMetaGraphRequest<T>({
    method: 'DELETE',
    path,
    params,
    accessToken,
    timeoutMs: 30_000,
  })
}
