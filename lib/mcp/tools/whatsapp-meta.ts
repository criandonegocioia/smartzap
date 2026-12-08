import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { ok, err } from '@/lib/mcp/helpers'
import {
  formatMetaGraphError,
  getMetaGraphVersion,
  metaGraphGet,
  resolveMetaTarget,
  resolveWhatsAppMetaCredentials,
} from '@/lib/whatsapp-meta-client'

/**
 * Ferramentas MCP somente leitura para inspeção do canal WhatsApp Cloud API na Meta.
 * Inspirado no padrão mcp-bianchi-urbanismo-whatsapp: nunca envia mensagens nem expõe tokens.
 */
export function registerWhatsAppMetaTools(server: McpServer) {
  // ─── sz.whatsapp.health ───────────────────────────────────────────────────
  server.registerTool(
    'sz.whatsapp.health',
    {
      title: 'Saúde do canal WhatsApp Meta',
      description:
        'Verifica se token, Phone Number ID e WABA ID estão configurados e testa /me na Graph API (somente leitura, sem expor o token).',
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
        credentialSource: creds.source,
        graphVersion: getMetaGraphVersion(),
        me,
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
}
