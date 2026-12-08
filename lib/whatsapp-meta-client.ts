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
 * Valida se um ID da Meta (WABA ID ou Phone Number ID) contém apenas dígitos
 * no comprimento esperado, evitando path traversal/injection.
 */
export function isValidMetaId(id: string): boolean {
  return META_ID_RE.test(id.trim())
}

/**
 * Formata uma resposta de erro da Graph API em mensagem legível, sem expor segredos.
 */
export function formatMetaGraphError(
  result: Extract<MetaGraphResult<unknown>, { ok: false }>
): string {
  if (result.code === 'http_error' && result.status) {
    return `Meta Graph API HTTP ${result.status}: ${result.message}`
  }
  return result.message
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

  const accessToken = dbToken || envToken
  const phoneNumberId = dbPhoneId || envPhoneId
  const businessAccountId = dbWabaId || envWabaId

  const usedDb = Boolean(dbToken || dbPhoneId || dbWabaId)
  const usedEnv = Boolean(
    (!dbToken && envToken) ||
      (!dbPhoneId && envPhoneId) ||
      (!dbWabaId && envWabaId)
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

/**
 * Executa uma requisição GET autenticada na Graph API da Meta.
 */
export async function metaGraphGet<T = Record<string, unknown>>(
  path: string,
  params?: Record<string, string | number | undefined>,
  accessToken?: string
): Promise<MetaGraphResult<T>> {
  const token =
    accessToken !== undefined
      ? accessToken.trim()
      : (await resolveWhatsAppMetaCredentials()).accessToken

  if (!token) {
    return {
      ok: false,
      code: 'nao_configurado',
      message:
        'Credenciais WhatsApp não configuradas (configure em Ajustes ou defina WHATSAPP_TOKEN).',
    }
  }

  const url = buildGraphUrl(path, params)

  try {
    const res = await fetchWithTimeout(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      cache: 'no-store',
      timeoutMs: 30_000,
    })

    const payload = await safeJson<T>(res)
    if (!res.ok) {
      return extractHttpErrorResult(res.status, payload)
    }

    return {
      ok: true,
      data: (payload ?? ({} as T)),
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
 * Executa uma requisição POST JSON autenticada na Graph API da Meta.
 */
export async function metaGraphPost<T = Record<string, unknown>>(
  path: string,
  body: Record<string, unknown>,
  accessToken?: string
): Promise<MetaGraphResult<T>> {
  const token =
    accessToken !== undefined
      ? accessToken.trim()
      : (await resolveWhatsAppMetaCredentials()).accessToken

  if (!token) {
    return {
      ok: false,
      code: 'nao_configurado',
      message:
        'Credenciais WhatsApp não configuradas (configure em Ajustes ou defina WHATSAPP_TOKEN).',
    }
  }

  const url = buildGraphUrl(path)

  try {
    const res = await fetchWithTimeout(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      cache: 'no-store',
      timeoutMs: 40_000,
    })

    const payload = await safeJson<T>(res)
    if (!res.ok) {
      return extractHttpErrorResult(res.status, payload)
    }

    return {
      ok: true,
      data: (payload ?? ({} as T)),
    }
  } catch (error) {
    return {
      ok: false,
      code: 'network_error',
      message: extractNetworkErrorMessage(error),
    }
  }
}
