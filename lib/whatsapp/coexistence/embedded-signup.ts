/**
 * Embedded Signup da Meta no navegador (coexistência com o app WhatsApp Business).
 *
 * Doc Meta: Embedded Signup > Implementation e Custom flows > Onboarding WhatsApp Business app users.
 * - SDK: https://connect.facebook.net/en_US/sdk.js, carregado só quando o admin clica no botão.
 * - FB.login com config_id, response_type 'code', override_default_response_type e
 *   extras { setup: {}, featureType: 'whatsapp_business_app_onboarding', sessionInfoVersion: '3' }.
 * - Os dados da sessão (waba_id, phone_number_id) chegam por `postMessage` de *.facebook.com
 *   com type 'WA_EMBEDDED_SIGNUP'.
 *
 * Só código de cliente; nenhum segredo passa por aqui (o `code` vai direto para o servidor).
 */

const FB_SDK_URL = 'https://connect.facebook.net/en_US/sdk.js'
const FB_SDK_SCRIPT_ID = 'facebook-jssdk'

export const COEXISTENCE_FEATURE_TYPE = 'whatsapp_business_app_onboarding'

type FbLoginResponse = {
  authResponse?: { code?: string } | null
  status?: string
}

type FbSdk = {
  init: (params: { appId: string; autoLogAppEvents: boolean; xfbml: boolean; version: string }) => void
  login: (callback: (response: FbLoginResponse) => void, options: Record<string, unknown>) => void
}

declare global {
  interface Window {
    FB?: FbSdk
    fbAsyncInit?: () => void
  }
}

let sdkPromise: Promise<FbSdk> | null = null
let initializedAppId: string | null = null

/** Carrega o SDK do Facebook uma vez e inicializa com o App ID público. */
export function loadFacebookSdk(appId: string, graphVersion: string): Promise<FbSdk> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('O SDK da Meta só roda no navegador.'))
  }

  const init = (fb: FbSdk): FbSdk => {
    if (initializedAppId !== appId) {
      fb.init({ appId, autoLogAppEvents: true, xfbml: true, version: graphVersion })
      initializedAppId = appId
    }
    return fb
  }

  if (window.FB) return Promise.resolve(init(window.FB))

  if (!sdkPromise) {
    sdkPromise = new Promise<FbSdk>((resolve, reject) => {
      window.fbAsyncInit = () => {
        if (window.FB) resolve(window.FB)
        else reject(new Error('SDK da Meta não inicializou.'))
      }
      if (document.getElementById(FB_SDK_SCRIPT_ID)) return
      const script = document.createElement('script')
      script.id = FB_SDK_SCRIPT_ID
      script.src = FB_SDK_URL
      script.async = true
      script.defer = true
      script.crossOrigin = 'anonymous'
      script.onerror = () => {
        sdkPromise = null
        reject(new Error('Não foi possível carregar o SDK da Meta. Verifique bloqueadores de anúncio e tente de novo.'))
      }
      document.body.appendChild(script)
    })
  }

  return sdkPromise.then(init)
}

/** Abre a janela do Embedded Signup no modo de coexistência e devolve o `code` (ou null se cancelado). */
export function launchCoexistenceSignup(fb: FbSdk, configId: string): Promise<string | null> {
  return new Promise((resolve) => {
    fb.login(
      (response) => {
        const code = response?.authResponse?.code
        resolve(typeof code === 'string' && code ? code : null)
      },
      {
        config_id: configId,
        response_type: 'code',
        override_default_response_type: true,
        extras: {
          setup: {},
          featureType: COEXISTENCE_FEATURE_TYPE,
          sessionInfoVersion: '3',
        },
      }
    )
  })
}

export type EmbeddedSignupEvent =
  | { kind: 'business_app'; wabaId: string; phoneNumberId: string }
  /** Fluxo terminou com número da Cloud API (não é do app Business): CA-01. */
  | { kind: 'not_business_app' }
  | { kind: 'cancel'; step?: string }
  | { kind: 'error'; message: string }

function str(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
}

/** Interpreta a mensagem `WA_EMBEDDED_SIGNUP` vinda de facebook.com. Devolve null para qualquer outra. */
export function parseEmbeddedSignupMessage(origin: string, raw: unknown): EmbeddedSignupEvent | null {
  let host = ''
  try {
    host = new URL(origin).hostname
  } catch {
    return null
  }
  if (host !== 'facebook.com' && !host.endsWith('.facebook.com')) return null

  let data: unknown = raw
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw)
    } catch {
      return null
    }
  }
  if (!data || typeof data !== 'object') return null
  const msg = data as { type?: unknown; event?: unknown; data?: Record<string, unknown> }
  if (msg.type !== 'WA_EMBEDDED_SIGNUP') return null

  const payload = msg.data ?? {}
  switch (msg.event) {
    case 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING':
      return { kind: 'business_app', wabaId: str(payload.waba_id), phoneNumberId: str(payload.phone_number_id) }
    case 'FINISH':
    case 'FINISH_ONLY_WABA':
      return { kind: 'not_business_app' }
    case 'CANCEL':
      return { kind: 'cancel', step: str(payload.current_step) || undefined }
    case 'ERROR':
      return { kind: 'error', message: str(payload.error_message) || 'A Meta informou um erro no cadastro.' }
    default:
      return null
  }
}
