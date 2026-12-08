import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { ok, err } from '@/lib/mcp/helpers'
import {
  formatMetaGraphError,
  getMetaGraphVersion,
  isValidMetaId,
  metaGraphGet,
  resolveMetaTarget,
  resolveWhatsAppMetaCredentials,
} from '@/lib/whatsapp-meta-client'

const SYSTEM_USER_TOKEN_DOCS_URL =
  'https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started#step-5-create-a-system-user-and-generate-a-permanent-access-token'

function withBusinessQuery(baseUrl: string, businessId: string | null): string {
  if (!businessId) return baseUrl
  const sep = baseUrl.includes('?') ? '&' : '?'
  return `${baseUrl}${sep}business_id=${encodeURIComponent(businessId)}`
}

/**
 * Ferramentas MCP somente leitura e descoberta/setup para o canal WhatsApp Cloud API na Meta.
 * Cobre descoberta de negócios/contas/números, inspeção de templates/webhooks e links de setup.
 */
export function registerWhatsAppMetaTools(server: McpServer) {
  // ─── sz.whatsapp.health ───────────────────────────────────────────────────
  server.registerTool(
    'sz.whatsapp.health',
    {
      title: 'Saúde do canal WhatsApp Meta',
      description:
        'Verifica se token, Phone Number ID, WABA ID e Business Portfolio ID estão configurados e testa /me na Graph API (somente leitura, sem expor o token).',
      inputSchema: {},
    },
    async () => {
      const creds = await resolveWhatsAppMetaCredentials()
      let me: unknown = 'sem_token'

      if (creds.accessToken) {
        const meRes = await metaGraphGet(
          'me',
          { fields: 'id' },
          creds.accessToken
        )
        me = meRes.ok
          ? meRes.data
          : { error: meRes.message, status: meRes.status }
      }

      return ok({
        configured: Boolean(
          creds.accessToken && creds.phoneNumberId && creds.businessAccountId
        ),
        hasToken: Boolean(creds.accessToken),
        phoneNumberId: creds.phoneNumberId || null,
        businessAccountId: creds.businessAccountId || null,
        businessPortfolioId: creds.businessPortfolioId || null,
        credentialSource: creds.source,
        graphVersion: getMetaGraphVersion(),
        me,
      })
    }
  )

  // ─── sz.whatsapp.businesses ───────────────────────────────────────────────
  server.registerTool(
    'sz.whatsapp.businesses',
    {
      title: 'Listar negócios Meta (Business Portfolios)',
      description:
        'Lista os Business Portfolios da Meta acessíveis pelo token atual (equivalente ao whatsapp_biz_businesses).',
      inputSchema: {
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .default(50)
          .describe('Máximo de negócios a retornar'),
      },
    },
    async ({ limit }) => {
      const creds = await resolveWhatsAppMetaCredentials()
      const res = await metaGraphGet(
        'me/businesses',
        { fields: 'id,name,verification_status,link', limit },
        creds.accessToken
      )
      if (!res.ok) return err(formatMetaGraphError(res))

      return ok(res.data)
    }
  )

  // ─── sz.whatsapp.accounts ─────────────────────────────────────────────────
  server.registerTool(
    'sz.whatsapp.accounts',
    {
      title: 'Listar contas WhatsApp (WABAs) do negócio',
      description:
        'Lista as WhatsApp Business Accounts (WABAs) de um Business Portfolio (equivalente ao whatsapp_biz_accounts).',
      inputSchema: {
        businessId: z
          .string()
          .optional()
          .describe(
            'Business Portfolio ID (opcional — usa metaBusinessId ou WHATSAPP_BUSINESS_PORTFOLIO_ID se omitido)'
          ),
        includeClientAccounts: z
          .boolean()
          .default(false)
          .describe(
            'Quando true, consulta também client_whatsapp_business_accounts compartilhadas'
          ),
      },
    },
    async ({ businessId, includeClientAccounts }) => {
      const creds = await resolveWhatsAppMetaCredentials()
      const bizId = businessId?.trim() || creds.businessPortfolioId

      if (!bizId) {
        return err(
          'Business Portfolio ID não configurado (configure via sz.settings.set_meta_app, defina WHATSAPP_BUSINESS_PORTFOLIO_ID ou informe businessId).'
        )
      }
      if (!isValidMetaId(bizId)) {
        return err(
          'Business Portfolio ID inválido: informe apenas dígitos (5 a 30 caracteres).'
        )
      }

      const fields =
        'id,name,currency,timezone_id,message_template_namespace,account_review_status,business_verification_status'

      const ownedRes = await metaGraphGet(
        `${bizId}/owned_whatsapp_business_accounts`,
        { fields, limit: 50 },
        creds.accessToken
      )
      if (!ownedRes.ok) return err(formatMetaGraphError(ownedRes))

      if (!includeClientAccounts) {
        return ok({
          businessId: bizId,
          owned: ownedRes.data,
        })
      }

      const clientRes = await metaGraphGet(
        `${bizId}/client_whatsapp_business_accounts`,
        { fields, limit: 50 },
        creds.accessToken
      )

      return ok({
        businessId: bizId,
        owned: ownedRes.data,
        client: clientRes.ok
          ? clientRes.data
          : { error: formatMetaGraphError(clientRes) },
      })
    }
  )

  // ─── sz.whatsapp.phone_status ─────────────────────────────────────────────
  server.registerTool(
    'sz.whatsapp.phone_status',
    {
      title: 'Status do número WhatsApp na Meta',
      description:
        'Consulta na Graph API o estado real do número (display_phone_number, verified_name, code_verification_status, quality_rating, platform_type, status, name_status).',
      inputSchema: {
        phoneNumberId: z
          .string()
          .optional()
          .describe('Phone Number ID (opcional — usa o configurado se omitido)'),
      },
    },
    async ({ phoneNumberId }) => {
      const target = await resolveMetaTarget('phoneNumberId', phoneNumberId)
      if (!target.ok) return err(target.message)

      const res = await metaGraphGet(
        target.id,
        {
          fields:
            'display_phone_number,verified_name,code_verification_status,quality_rating,platform_type,status,name_status',
        },
        target.accessToken
      )
      if (!res.ok) return err(formatMetaGraphError(res))

      return ok(res.data)
    }
  )

  // ─── sz.whatsapp.list_phones ──────────────────────────────────────────────
  server.registerTool(
    'sz.whatsapp.list_phones',
    {
      title: 'Listar números da WABA na Meta',
      description:
        'Lista os números vinculados à WABA diretamente na Graph API para descobrir Phone Number IDs e status de verificação.',
      inputSchema: {
        wabaId: z
          .string()
          .optional()
          .describe('ID da WABA (opcional — usa a configurada se omitido)'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .default(50)
          .describe('Máximo de números a retornar'),
      },
    },
    async ({ wabaId, limit }) => {
      const target = await resolveMetaTarget('businessAccountId', wabaId)
      if (!target.ok) return err(target.message)

      const res = await metaGraphGet(
        `${target.id}/phone_numbers`,
        {
          fields:
            'id,display_phone_number,verified_name,code_verification_status,status,platform_type,quality_rating',
          limit,
        },
        target.accessToken
      )
      if (!res.ok) return err(formatMetaGraphError(res))

      return ok(res.data)
    }
  )

  // ─── sz.whatsapp.meta_templates ───────────────────────────────────────────
  server.registerTool(
    'sz.whatsapp.meta_templates',
    {
      title: 'Templates ao vivo na Meta',
      description:
        'Consulta templates diretamente na Graph API da Meta (status de aprovação, qualidade e motivo de rejeição), sem depender do cache local.',
      inputSchema: {
        wabaId: z
          .string()
          .optional()
          .describe('ID da WABA (opcional — usa a configurada se omitido)'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .default(50)
          .describe('Máximo de templates a retornar'),
        status: z
          .enum(['APPROVED', 'PENDING', 'REJECTED', 'PAUSED'])
          .optional()
          .describe('Filtrar por status de aprovação'),
      },
    },
    async ({ wabaId, limit, status }) => {
      const target = await resolveMetaTarget('businessAccountId', wabaId)
      if (!target.ok) return err(target.message)

      const res = await metaGraphGet<{
        data?: Array<Record<string, unknown>>
        paging?: unknown
      }>(
        `${target.id}/message_templates`,
        {
          fields: 'name,status,category,language,quality_score,rejected_reason',
          limit,
        },
        target.accessToken
      )
      if (!res.ok) return err(formatMetaGraphError(res))

      const templates = Array.isArray(res.data.data) ? res.data.data : []
      const filtered = status
        ? templates.filter((t) => t.status === status)
        : templates

      return ok({
        ...res.data,
        data: filtered,
        count: filtered.length,
      })
    }
  )

  // ─── sz.whatsapp.get_meta_template ────────────────────────────────────────
  server.registerTool(
    'sz.whatsapp.get_meta_template',
    {
      title: 'Inspecionar template ao vivo na Meta',
      description:
        'Retorna estrutura completa (componentes, parâmetros, qualidade e motivo de rejeição) de um template pelo nome diretamente na Meta (equivalente ao whatsapp_biz_get_template).',
      inputSchema: {
        name: z.string().min(1).describe('Nome exato do template na Meta'),
        wabaId: z
          .string()
          .optional()
          .describe('ID da WABA (opcional — usa a configurada se omitido)'),
      },
    },
    async ({ name, wabaId }) => {
      const target = await resolveMetaTarget('businessAccountId', wabaId)
      if (!target.ok) return err(target.message)

      const res = await metaGraphGet(
        `${target.id}/message_templates`,
        {
          name: name.trim(),
          fields:
            'id,name,status,category,language,parameter_format,components,quality_score,rejected_reason,last_updated_time',
        },
        target.accessToken
      )
      if (!res.ok) return err(formatMetaGraphError(res))

      return ok(res.data)
    }
  )

  // ─── sz.whatsapp.subscribed_apps ──────────────────────────────────────────
  server.registerTool(
    'sz.whatsapp.subscribed_apps',
    {
      title: 'Apps inscritos na WABA',
      description:
        'Lista os aplicativos da Meta inscritos no webhook da WABA e seus campos/overrides configurados.',
      inputSchema: {
        wabaId: z
          .string()
          .optional()
          .describe('ID da WABA (opcional — usa a configurada se omitido)'),
      },
    },
    async ({ wabaId }) => {
      const target = await resolveMetaTarget('businessAccountId', wabaId)
      if (!target.ok) return err(target.message)

      const res = await metaGraphGet(
        `${target.id}/subscribed_apps`,
        { fields: 'id,name,subscribed_fields,override_callback_uri' },
        target.accessToken
      )
      if (!res.ok) return err(formatMetaGraphError(res))

      return ok(res.data)
    }
  )

  // ─── sz.whatsapp.payment_setup ────────────────────────────────────────────
  server.registerTool(
    'sz.whatsapp.payment_setup',
    {
      title: 'Status de cobrança e link de pagamento da WABA',
      description:
        'Consulta dados da WABA e fornece os links diretos do Meta Business Suite para configurar método de pagamento (equivalente ao whatsapp_biz_configure_payments).',
      inputSchema: {
        wabaId: z
          .string()
          .optional()
          .describe('ID da WABA (opcional — usa a configurada se omitido)'),
        businessId: z
          .string()
          .optional()
          .describe('Business Portfolio ID (opcional)'),
      },
    },
    async ({ wabaId, businessId }) => {
      const creds = await resolveWhatsAppMetaCredentials()
      const waba = wabaId?.trim() || creds.businessAccountId || null
      const bizId = businessId?.trim() || creds.businessPortfolioId || null

      if (waba && !isValidMetaId(waba)) {
        return err('WABA ID inválido: informe apenas dígitos (5 a 30 caracteres).')
      }
      if (bizId && !isValidMetaId(bizId)) {
        return err(
          'Business Portfolio ID inválido: informe apenas dígitos (5 a 30 caracteres).'
        )
      }

      let accountStatus: unknown = null
      if (waba && creds.accessToken) {
        const res = await metaGraphGet(
          waba,
          {
            fields:
              'id,name,currency,account_review_status,business_verification_status,ownership_type,on_behalf_of_business_info',
          },
          creds.accessToken
        )
        accountStatus = res.ok
          ? res.data
          : { error: formatMetaGraphError(res) }
      }

      const billingUrl = withBusinessQuery(
        'https://business.facebook.com/billing_hub/accounts',
        bizId
      )
      const wabaSettingsUrl = waba
        ? withBusinessQuery(
            `https://business.facebook.com/settings/whatsapp-business-accounts/${waba}`,
            bizId
          )
        : withBusinessQuery(
            'https://business.facebook.com/settings/whatsapp-business-accounts',
            bizId
          )

      return ok({
        wabaId: waba,
        businessId: bizId,
        accountStatus,
        billingUrl,
        wabaSettingsUrl,
        instructions: [
          'Acesse billingUrl ou wabaSettingsUrl com uma conta administradora do Business Portfolio.',
          'Em Configurações de pagamento da WABA, adicione ou vincule um cartão/linha de crédito ativa.',
          'Sem método de pagamento válido, envios de templates faturáveis podem falhar com erro #200 ou 131042.',
        ],
      })
    }
  )

  // ─── sz.whatsapp.business_verification ────────────────────────────────────
  server.registerTool(
    'sz.whatsapp.business_verification',
    {
      title: 'Status de verificação da empresa na Meta',
      description:
        'Consulta o status de verificação empresarial e retorna o link da Central de Segurança do Meta Business (equivalente ao whatsapp_biz_verify_business).',
      inputSchema: {
        businessId: z
          .string()
          .optional()
          .describe('Business Portfolio ID (opcional)'),
        wabaId: z
          .string()
          .optional()
          .describe('ID da WABA (usado como fallback caso businessId não esteja disponível)'),
      },
    },
    async ({ businessId, wabaId }) => {
      const creds = await resolveWhatsAppMetaCredentials()
      const bizId = businessId?.trim() || creds.businessPortfolioId || null
      const waba = wabaId?.trim() || creds.businessAccountId || null

      if (bizId && !isValidMetaId(bizId)) {
        return err(
          'Business Portfolio ID inválido: informe apenas dígitos (5 a 30 caracteres).'
        )
      }
      if (waba && !isValidMetaId(waba)) {
        return err('WABA ID inválido: informe apenas dígitos (5 a 30 caracteres).')
      }

      let status: unknown = null
      if (bizId && creds.accessToken) {
        const bizRes = await metaGraphGet(
          bizId,
          { fields: 'id,name,verification_status' },
          creds.accessToken
        )
        if (bizRes.ok) {
          status = bizRes.data
        } else if (waba) {
          const wabaRes = await metaGraphGet(
            waba,
            { fields: 'id,name,business_verification_status,account_review_status' },
            creds.accessToken
          )
          status = wabaRes.ok
            ? { fallbackFromWaba: true, ...wabaRes.data }
            : { error: formatMetaGraphError(bizRes) }
        } else {
          status = { error: formatMetaGraphError(bizRes) }
        }
      } else if (waba && creds.accessToken) {
        const wabaRes = await metaGraphGet(
          waba,
          { fields: 'id,name,business_verification_status,account_review_status' },
          creds.accessToken
        )
        status = wabaRes.ok
          ? { fallbackFromWaba: true, ...wabaRes.data }
          : { error: formatMetaGraphError(wabaRes) }
      }

      const securityCenterUrl = withBusinessQuery(
        'https://business.facebook.com/settings/security',
        bizId
      )

      return ok({
        businessId: bizId,
        wabaId: waba,
        status,
        securityCenterUrl,
        instructions: [
          'Abra securityCenterUrl com perfil administrador do Business Portfolio.',
          'Se a verificação empresarial estiver pendente, envie os documentos da empresa (CNPJ/contrato social e comprovante de endereço).',
          'A verificação aumenta o limite diário de conversas e libera o selo/nome de exibição completo.',
        ],
      })
    }
  )

  // ─── sz.whatsapp.system_user_token_link ───────────────────────────────────
  server.registerTool(
    'sz.whatsapp.system_user_token_link',
    {
      title: 'Link para gerar System User Token permanente',
      description:
        'Retorna o deep link da página System Users no Meta Business Suite, permissões obrigatórias e documentação oficial (equivalente ao whatsapp_biz_system_user_token).',
      inputSchema: {
        businessId: z
          .string()
          .optional()
          .describe('Business Portfolio ID (opcional)'),
      },
    },
    async ({ businessId }) => {
      const creds = await resolveWhatsAppMetaCredentials()
      const bizId = businessId?.trim() || creds.businessPortfolioId || null

      if (bizId && !isValidMetaId(bizId)) {
        return err(
          'Business Portfolio ID inválido: informe apenas dígitos (5 a 30 caracteres).'
        )
      }

      const systemUsersUrl = withBusinessQuery(
        'https://business.facebook.com/settings/system-users',
        bizId
      )

      return ok({
        businessId: bizId,
        systemUsersUrl,
        requiredScopes: [
          'whatsapp_business_messaging',
          'whatsapp_business_management',
          'business_management',
        ],
        docsUrl: SYSTEM_USER_TOKEN_DOCS_URL,
        steps: [
          'Acesse systemUsersUrl e crie ou selecione um Usuário do Sistema (Admin ou Employee).',
          'Clique em Atribuir ativos → Apps e selecione o seu app com controle total; depois atribua também a WABA.',
          'Clique em Gerar novo token, escolha o app, selecione expiração Permanente (Never) e marque os escopos listados em requiredScopes.',
          'Salve o token gerado no SmartZap via sz.settings.set_whatsapp (nunca compartilhe ou versione no Git).',
        ],
      })
    }
  )
}
