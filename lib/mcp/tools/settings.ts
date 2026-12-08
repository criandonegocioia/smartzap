import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { getMcpContext } from '@/lib/mcp/context'
import { ok, err, getMcpBaseUrl, getInternalApiKey } from '@/lib/mcp/helpers'
import { getMetaAppConfigPublic } from '@/lib/meta-app-credentials'
import { isSupabaseConfigured } from '@/lib/supabase'
import { settingsDb } from '@/lib/supabase-db'
import { isValidMetaId } from '@/lib/whatsapp-meta-client'

const baseUrl = () => getMcpBaseUrl()
const adminKey = () => getInternalApiKey(true)
const apiKey = () => getInternalApiKey(false)

export function registerSettingsTools(server: McpServer) {
  // ─── sz.settings.get_whatsapp ─────────────────────────────────────────────
  server.registerTool(
    'sz.settings.get_whatsapp',
    {
      title: 'Credenciais WhatsApp',
      description: 'Retorna status das credenciais WhatsApp configuradas (sem expor o token).',
      inputSchema: {},
    },
    async () => {
      const res = await fetch(`${baseUrl()}/api/settings/credentials`, {
        headers: { 'x-api-key': apiKey() },
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) return err(body.error ?? `HTTP ${res.status}`)
      return ok(body)
    }
  )

  // ─── sz.settings.set_whatsapp ─────────────────────────────────────────────
  server.registerTool(
    'sz.settings.set_whatsapp',
    {
      title: 'Configurar credenciais WhatsApp',
      description:
        'Salva as credenciais do WhatsApp Cloud API. Valida o token chamando a API da Meta antes de salvar.',
      inputSchema: {
        phoneNumberId: z.string().min(1).describe('Phone Number ID do Meta Business'),
        businessAccountId: z.string().min(1).describe('Business Account ID do Meta'),
        accessToken: z.string().min(1).describe('Access Token do WhatsApp Cloud API'),
      },
    },
    async ({ phoneNumberId, businessAccountId, accessToken }) => {
      const res = await fetch(`${baseUrl()}/api/settings/credentials`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': adminKey(),
        },
        body: JSON.stringify({ phoneNumberId, businessAccountId, accessToken }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) return err(body.error ?? body.details ?? `HTTP ${res.status}`)
      return ok(body)
    }
  )

  // ─── sz.settings.get_ai ───────────────────────────────────────────────────
  server.registerTool(
    'sz.settings.get_ai',
    {
      title: 'Configuração de IA',
      description: 'Retorna provider, modelo, rotas e status das chaves de API (sem expor os valores).',
      inputSchema: {},
    },
    async () => {
      const res = await fetch(`${baseUrl()}/api/settings/ai`, {
        headers: { 'x-api-key': apiKey() },
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) return err(body.error ?? `HTTP ${res.status}`)
      return ok(body)
    }
  )

  // ─── sz.settings.set_ai ───────────────────────────────────────────────────
  server.registerTool(
    'sz.settings.set_ai',
    {
      title: 'Configurar IA',
      description:
        'Configura provider (google/openai), modelo, chaves de API e rotas de IA. Valida a chave antes de salvar.',
      inputSchema: {
        provider: z.enum(['google', 'openai']).optional().describe('Provider de IA'),
        model: z.string().optional().describe('Model ID (ex: gemini-2.5-flash, gpt-4o)'),
        google_api_key: z.string().optional().describe('Chave API do Google Gemini'),
        openai_api_key: z.string().optional().describe('Chave API da OpenAI'),
        routes: z
          .object({
            inbox_suggest: z.boolean().optional(),
            inbox_chat: z.boolean().optional(),
            template_generation: z.boolean().optional(),
            ocr: z.boolean().optional(),
          })
          .optional()
          .describe('Rotas que usam IA (habilitar/desabilitar individualmente)'),
      },
    },
    async ({ provider, model, google_api_key, openai_api_key, routes }) => {
      const res = await fetch(`${baseUrl()}/api/settings/ai`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': adminKey(),
        },
        body: JSON.stringify({ provider, model, google_api_key, openai_api_key, routes }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) return err(body.error ?? `HTTP ${res.status}`)
      return ok(body)
    }
  )

  // ─── sz.settings.remove_ai_key ────────────────────────────────────────────
  server.registerTool(
    'sz.settings.remove_ai_key',
    {
      title: 'Remover chave de API de IA',
      description: 'Remove a chave de API de um provider (google ou openai) do banco.',
      inputSchema: {
        provider: z.enum(['google', 'openai']).describe('Provider cuja chave será removida'),
      },
    },
    async ({ provider }) => {
      const res = await fetch(`${baseUrl()}/api/settings/ai?provider=${provider}`, {
        method: 'DELETE',
        headers: { 'x-api-key': adminKey() },
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) return err(body.error ?? `HTTP ${res.status}`)
      return ok(body)
    }
  )

  // ─── sz.settings.get_integrations ─────────────────────────────────────────
  server.registerTool(
    'sz.settings.get_integrations',
    {
      title: 'Status das integrações',
      description: 'Retorna status do Helicone e Mem0 (sem expor as chaves).',
      inputSchema: {},
    },
    async () => {
      const [heliconeRes, mem0Res] = await Promise.all([
        fetch(`${baseUrl()}/api/settings/helicone`, { headers: { 'x-api-key': apiKey() } }),
        fetch(`${baseUrl()}/api/settings/mem0`, { headers: { 'x-api-key': apiKey() } }),
      ])
      const [helicone, mem0] = await Promise.all([
        heliconeRes.json().catch(() => ({})),
        mem0Res.json().catch(() => ({})),
      ])
      return ok({ helicone, mem0 })
    }
  )

  // ─── sz.settings.set_helicone ─────────────────────────────────────────────
  server.registerTool(
    'sz.settings.set_helicone',
    {
      title: 'Configurar Helicone',
      description: 'Ativa/desativa Helicone e configura a chave de API para observabilidade de LLM.',
      inputSchema: {
        enabled: z.boolean().describe('Ativar ou desativar Helicone'),
        apiKey: z.string().optional().describe('Chave de API do Helicone (deixar em branco para manter a atual)'),
      },
    },
    async ({ enabled, apiKey: heliconeKey }) => {
      const res = await fetch(`${baseUrl()}/api/settings/helicone`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': adminKey(),
        },
        body: JSON.stringify({ enabled, apiKey: heliconeKey }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) return err(body.error ?? `HTTP ${res.status}`)
      return ok(body)
    }
  )

  // ─── sz.settings.set_mem0 ─────────────────────────────────────────────────
  server.registerTool(
    'sz.settings.set_mem0',
    {
      title: 'Configurar Mem0',
      description: 'Ativa/desativa Mem0 (memória de conversas) e configura a chave de API.',
      inputSchema: {
        enabled: z.boolean().describe('Ativar ou desativar Mem0'),
        apiKey: z.string().optional().describe('Chave de API do Mem0 (deixar em branco para manter a atual)'),
      },
    },
    async ({ enabled, apiKey: mem0Key }) => {
      const res = await fetch(`${baseUrl()}/api/settings/mem0`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': adminKey(),
        },
        body: JSON.stringify({ enabled, apiKey: mem0Key }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) return err(body.error ?? `HTTP ${res.status}`)
      return ok(body)
    }
  )

  // ─── sz.settings.webhook_status ───────────────────────────────────────────
  server.registerTool(
    'sz.settings.webhook_status',
    {
      title: 'Status do webhook WhatsApp',
      description:
        'Retorna o status da assinatura de webhook na Meta: se está subscrito, qual URL está configurada e a hierarquia de override.',
      inputSchema: {},
    },
    async () => {
      const res = await fetch(`${baseUrl()}/api/meta/webhooks/subscription`, {
        headers: { 'x-api-key': apiKey() },
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) return err(body.error ?? `HTTP ${res.status}`)
      return ok(body)
    }
  )

  // ─── sz.settings.subscribe_webhook ────────────────────────────────────────
  server.registerTool(
    'sz.settings.subscribe_webhook',
    {
      title: 'Assinar webhook WhatsApp',
      description:
        'Registra o SmartZap como receptor de eventos WhatsApp na Meta. ' +
        'Usa a URL do SmartZap automaticamente se callbackUrl for omitido. ' +
        'Requer que as credenciais WhatsApp já estejam configuradas (set_whatsapp). ' +
        'URLs localhost são rejeitadas pela Meta — use uma URL pública.',
      inputSchema: {
        callbackUrl: z
          .string()
          .url()
          .optional()
          .describe(
            'URL pública do webhook (opcional — se omitida, usa a URL auto-detectada do SmartZap via VERCEL_PROJECT_PRODUCTION_URL ou NEXT_PUBLIC_APP_URL)'
          ),
      },
    },
    async ({ callbackUrl }) => {
      const res = await fetch(`${baseUrl()}/api/meta/webhooks/subscription`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': adminKey(),
        },
        body: JSON.stringify(callbackUrl ? { callbackUrl } : {}),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) return err(body.error ?? body.message ?? `HTTP ${res.status}`)
      return ok(body)
    }
  )

  // ─── sz.settings.unsubscribe_webhook ──────────────────────────────────────
  server.registerTool(
    'sz.settings.unsubscribe_webhook',
    {
      title: 'Remover override de webhook',
      description:
        'Remove o override de URL do webhook (callback_uri), voltando ao padrão do app Meta. ' +
        'A assinatura de mensagens permanece ativa — apenas o override de URL é removido.',
      inputSchema: {},
    },
    async () => {
      const res = await fetch(`${baseUrl()}/api/meta/webhooks/subscription`, {
        method: 'DELETE',
        headers: { 'x-api-key': adminKey() },
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) return err(body.error ?? `HTTP ${res.status}`)
      return ok(body)
    }
  )

  // ─── sz.settings.get_meta_app ─────────────────────────────────────────────
  server.registerTool(
    'sz.settings.get_meta_app',
    {
      title: 'Configuração do Meta App e Business ID',
      description:
        'Retorna Meta App ID, Business Portfolio ID e se o App Secret está configurado (sem expor o segredo).',
      inputSchema: {},
    },
    async () => {
      const cfg = await getMetaAppConfigPublic()
      let businessId: string | null = null
      try {
        const raw = await settingsDb.get('metaBusinessId')
        businessId = String(raw || '').trim() || null
      } catch {
        businessId = null
      }

      return ok({
        ...cfg,
        businessId,
      })
    }
  )

  // ─── sz.settings.set_meta_app ─────────────────────────────────────────────
  server.registerTool(
    'sz.settings.set_meta_app',
    {
      title: 'Configurar Meta App e Business ID',
      description:
        'Salva App ID, Business Portfolio ID (opcional) e App Secret (opcional) no Supabase Settings sem expor segredos na resposta. Requer chave admin.',
      inputSchema: {
        appId: z.string().min(1).describe('ID numérico do aplicativo no Meta Developers'),
        appSecret: z
          .string()
          .optional()
          .describe('Chave secreta do aplicativo (opcional — usada em /debug_token)'),
        businessId: z
          .string()
          .optional()
          .describe('Business Portfolio ID da empresa na Meta (opcional)'),
      },
    },
    async ({ appId, appSecret, businessId }) => {
      const ctx = getMcpContext()
      if (!ctx.isAdmin) return err('Requer chave admin (SMARTZAP_ADMIN_KEY)')

      const cleanAppId = appId.trim()
      if (!isValidMetaId(cleanAppId)) {
        return err('appId inválido: informe apenas dígitos (5 a 30 caracteres).')
      }

      const cleanBusinessId = businessId?.trim()
      if (cleanBusinessId && !isValidMetaId(cleanBusinessId)) {
        return err('businessId inválido: informe apenas dígitos (5 a 30 caracteres).')
      }

      if (!isSupabaseConfigured()) {
        return err('Supabase não configurado. Complete o setup antes de salvar.')
      }

      await settingsDb.set('metaAppId', cleanAppId)
      const cleanSecret = appSecret?.trim()
      if (cleanSecret) {
        await settingsDb.set('metaAppSecret', cleanSecret)
      }
      if (cleanBusinessId) {
        await settingsDb.set('metaBusinessId', cleanBusinessId)
      }

      const cfg = await getMetaAppConfigPublic()
      let savedBusinessId: string | null = cleanBusinessId || null
      if (!savedBusinessId) {
        try {
          const raw = await settingsDb.get('metaBusinessId')
          savedBusinessId = String(raw || '').trim() || null
        } catch {
          savedBusinessId = null
        }
      }

      return ok({
        success: true,
        ...cfg,
        businessId: savedBusinessId,
      })
    }
  )
}
