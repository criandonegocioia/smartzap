import { randomInt } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { getMcpContext } from '@/lib/mcp/context'
import { ok, err } from '@/lib/mcp/helpers'
import {
  formatMetaGraphError,
  isValidMetaId,
  metaGraphDelete,
  metaGraphPost,
  resolveMetaTarget,
  resolveWhatsAppMetaCredentials,
} from '@/lib/whatsapp-meta-client'

const ADMIN_REQUIRED_MSG = 'Requer chave admin (SMARTZAP_ADMIN_KEY)'

/**
 * Ferramentas MCP de escrita (restritas a admin) para onboarding/cutover de números
 * e gerenciamento completo de templates diretamente na Graph API da Meta.
 */
export function registerWhatsAppMetaWriteTools(server: McpServer) {
  // ─── sz.whatsapp.add_phone ────────────────────────────────────────────────
  server.registerTool(
    'sz.whatsapp.add_phone',
    {
      title: 'Adicionar número à WABA',
      description:
        'Adiciona um novo número à WABA na Meta e retorna o Phone Number ID gerado. Requer chave admin; usar apenas em setup/onboarding.',
      inputSchema: {
        cc: z
          .string()
          .regex(/^\d{1,4}$/)
          .describe('Código do país sem "+" (ex: 55)'),
        phoneNumber: z
          .string()
          .regex(/^\d{6,15}$/)
          .describe('Número sem DDI (apenas dígitos)'),
        verifiedName: z
          .string()
          .min(1)
          .max(120)
          .describe('Nome de exibição verificado'),
        wabaId: z
          .string()
          .optional()
          .describe('ID da WABA (opcional — usa a configurada se omitido)'),
      },
    },
    async ({ cc, phoneNumber, verifiedName, wabaId }) => {
      const ctx = getMcpContext()
      if (!ctx.isAdmin) return err(ADMIN_REQUIRED_MSG)

      const target = await resolveMetaTarget('businessAccountId', wabaId)
      if (!target.ok) return err(target.message)

      const res = await metaGraphPost(
        `${target.id}/phone_numbers`,
        {
          cc: cc.trim(),
          phone_number: phoneNumber.trim(),
          verified_name: verifiedName.trim(),
        },
        target.accessToken
      )
      if (!res.ok) return err(formatMetaGraphError(res))

      return ok(res.data)
    }
  )

  // ─── sz.whatsapp.request_code ─────────────────────────────────────────────
  server.registerTool(
    'sz.whatsapp.request_code',
    {
      title: 'Solicitar código de verificação',
      description:
        'Solicita à Meta o envio do código de verificação por SMS ou VOICE para o número. ATENÇÃO: possui rate limit rígido da Meta ("requested a code too many times") — não repetir sem necessidade. Requer chave admin.',
      inputSchema: {
        phoneNumberId: z
          .string()
          .optional()
          .describe('Phone Number ID (opcional — usa o configurado se omitido)'),
        method: z
          .enum(['SMS', 'VOICE'])
          .default('SMS')
          .describe('Método de recebimento do código'),
        language: z
          .string()
          .min(2)
          .max(10)
          .default('pt_BR')
          .describe('Idioma do SMS/chamada (ex: pt_BR)'),
      },
    },
    async ({ phoneNumberId, method, language }) => {
      const ctx = getMcpContext()
      if (!ctx.isAdmin) return err(ADMIN_REQUIRED_MSG)

      const target = await resolveMetaTarget('phoneNumberId', phoneNumberId)
      if (!target.ok) return err(target.message)

      const res = await metaGraphPost(
        `${target.id}/request_code`,
        { code_method: method, language: language.trim() },
        target.accessToken
      )
      if (!res.ok) return err(formatMetaGraphError(res))

      return ok(res.data)
    }
  )

  // ─── sz.whatsapp.verify_code ──────────────────────────────────────────────
  server.registerTool(
    'sz.whatsapp.verify_code',
    {
      title: 'Confirmar código de verificação',
      description:
        'Confirma na Meta o código recebido via SMS ou VOICE (verify_code). Requer chave admin.',
      inputSchema: {
        phoneNumberId: z
          .string()
          .optional()
          .describe('Phone Number ID (opcional — usa o configurado se omitido)'),
        code: z
          .string()
          .min(4)
          .max(10)
          .describe('Código recebido por SMS ou voz'),
      },
    },
    async ({ phoneNumberId, code }) => {
      const ctx = getMcpContext()
      if (!ctx.isAdmin) return err(ADMIN_REQUIRED_MSG)

      const cleanCode = code.trim()
      if (!/^\d{4,10}$/.test(cleanCode)) {
        return err('Código inválido: informe apenas dígitos (4 a 10 caracteres).')
      }

      const target = await resolveMetaTarget('phoneNumberId', phoneNumberId)
      if (!target.ok) return err(target.message)

      const res = await metaGraphPost(
        `${target.id}/verify_code`,
        { code: cleanCode },
        target.accessToken
      )
      if (!res.ok) return err(formatMetaGraphError(res))

      return ok(res.data)
    }
  )

  // ─── sz.whatsapp.register_phone ───────────────────────────────────────────
  server.registerTool(
    'sz.whatsapp.register_phone',
    {
      title: 'Registrar número na Cloud API',
      description:
        'Registra o número na WhatsApp Cloud API (POST /{pnid}/register) definindo o PIN de 2 etapas. Se o PIN for omitido, gera um aleatório e NUNCA o retorna na resposta (opcionalmente salva em WHATSAPP_PIN_FILE). Requer chave admin.',
      inputSchema: {
        phoneNumberId: z
          .string()
          .optional()
          .describe('Phone Number ID (opcional — usa o configurado se omitido)'),
        pin: z
          .string()
          .regex(/^\d{6}$/)
          .optional()
          .describe(
            'PIN de 2 etapas (6 dígitos). Se omitido, gera um aleatório e NUNCA o retorna na resposta.'
          ),
      },
    },
    async ({ phoneNumberId, pin }) => {
      const ctx = getMcpContext()
      if (!ctx.isAdmin) return err(ADMIN_REQUIRED_MSG)

      const target = await resolveMetaTarget('phoneNumberId', phoneNumberId)
      if (!target.ok) return err(target.message)

      const effectivePin =
        pin ?? String(randomInt(0, 1_000_000)).padStart(6, '0')

      const res = await metaGraphPost(
        `${target.id}/register`,
        { messaging_product: 'whatsapp', pin: effectivePin },
        target.accessToken
      )
      if (!res.ok) return err(formatMetaGraphError(res))

      let pinSavedTo: string | null = null
      const pinFileBase = process.env.WHATSAPP_PIN_FILE?.trim()
      if (pinFileBase) {
        const targetPath = `${pinFileBase}.${target.id}`
        try {
          await writeFile(targetPath, `${effectivePin}\n`, { mode: 0o600 })
          pinSavedTo = targetPath
        } catch {
          pinSavedTo = '(não salvo — sem permissão)'
        }
      }

      return ok({
        ok: true,
        phoneNumberId: target.id,
        pinGenerated: !pin,
        pinSavedTo,
        response: res.data,
      })
    }
  )

  // ─── sz.whatsapp.subscribe_app ────────────────────────────────────────────
  server.registerTool(
    'sz.whatsapp.subscribe_app',
    {
      title: 'Inscrever app na WABA',
      description:
        'Inscreve o aplicativo do token no webhook da WABA (POST /{wabaId}/subscribed_apps) — necessário para receber mensagens. Requer chave admin.',
      inputSchema: {
        wabaId: z
          .string()
          .optional()
          .describe('ID da WABA (opcional — usa a configurada se omitido)'),
      },
    },
    async ({ wabaId }) => {
      const ctx = getMcpContext()
      if (!ctx.isAdmin) return err(ADMIN_REQUIRED_MSG)

      const target = await resolveMetaTarget('businessAccountId', wabaId)
      if (!target.ok) return err(target.message)

      const res = await metaGraphPost(
        `${target.id}/subscribed_apps`,
        {},
        target.accessToken
      )
      if (!res.ok) return err(formatMetaGraphError(res))

      return ok(res.data)
    }
  )

  // ─── sz.whatsapp.create_template ──────────────────────────────────────────
  server.registerTool(
    'sz.whatsapp.create_template',
    {
      title: 'Criar template WhatsApp na Meta',
      description:
        'Cria e submete um novo template de mensagem para aprovação na WABA (equivalente ao whatsapp_biz_create_template). Requer chave admin.',
      inputSchema: {
        name: z
          .string()
          .regex(/^[a-z0-9_]{1,512}$/)
          .describe('Nome do template em snake_case minúsculo'),
        category: z
          .enum(['MARKETING', 'UTILITY', 'AUTHENTICATION'])
          .describe('Categoria do template na Meta'),
        language: z
          .string()
          .min(2)
          .max(15)
          .default('pt_BR')
          .describe('Código do idioma (ex: pt_BR, en_US)'),
        components: z
          .array(z.record(z.string(), z.unknown()))
          .min(1)
          .describe('Array de componentes Meta (HEADER, BODY, FOOTER, BUTTONS)'),
        parameterFormat: z
          .enum(['POSITIONAL', 'NAMED'])
          .optional()
          .describe('Formato dos parâmetros (opcional: POSITIONAL ou NAMED)'),
        wabaId: z
          .string()
          .optional()
          .describe('ID da WABA (opcional — usa a configurada se omitido)'),
      },
    },
    async ({ name, category, language, components, parameterFormat, wabaId }) => {
      const ctx = getMcpContext()
      if (!ctx.isAdmin) return err(ADMIN_REQUIRED_MSG)

      const target = await resolveMetaTarget('businessAccountId', wabaId)
      if (!target.ok) return err(target.message)

      const payload: Record<string, unknown> = {
        name: name.trim(),
        category,
        language: language.trim(),
        components,
      }
      if (parameterFormat) {
        payload.parameter_format = parameterFormat
      }

      const res = await metaGraphPost(
        `${target.id}/message_templates`,
        payload,
        target.accessToken
      )
      if (!res.ok) return err(formatMetaGraphError(res))

      return ok(res.data)
    }
  )

  // ─── sz.whatsapp.update_template ──────────────────────────────────────────
  server.registerTool(
    'sz.whatsapp.update_template',
    {
      title: 'Atualizar template WhatsApp na Meta',
      description:
        'Atualiza componentes ou categoria de um template existente na Meta pelo ID numérico (equivalente ao whatsapp_biz_update_template). Requer chave admin.',
      inputSchema: {
        templateId: z
          .string()
          .min(1)
          .describe('ID numérico do template na Meta'),
        components: z
          .array(z.record(z.string(), z.unknown()))
          .min(1)
          .optional()
          .describe('Novos componentes do template'),
        category: z
          .enum(['MARKETING', 'UTILITY', 'AUTHENTICATION'])
          .optional()
          .describe('Nova categoria do template'),
      },
    },
    async ({ templateId, components, category }) => {
      const ctx = getMcpContext()
      if (!ctx.isAdmin) return err(ADMIN_REQUIRED_MSG)

      const cleanId = templateId.trim()
      if (!isValidMetaId(cleanId)) {
        return err(
          'templateId inválido: informe o ID numérico do template na Meta (5 a 30 dígitos).'
        )
      }

      if (!components && !category) {
        return err('Informe ao menos components ou category para atualizar.')
      }

      const creds = await resolveWhatsAppMetaCredentials()
      const payload: Record<string, unknown> = {}
      if (components) payload.components = components
      if (category) payload.category = category

      const res = await metaGraphPost(cleanId, payload, creds.accessToken)
      if (!res.ok) return err(formatMetaGraphError(res))

      return ok(res.data)
    }
  )

  // ─── sz.whatsapp.delete_template ──────────────────────────────────────────
  server.registerTool(
    'sz.whatsapp.delete_template',
    {
      title: 'Excluir template WhatsApp na Meta',
      description:
        'Exclui um template na WABA pelo nome (ou apenas uma versão específica via hsmId) — equivalente ao whatsapp_biz_delete_template. Requer chave admin.',
      inputSchema: {
        name: z
          .string()
          .min(1)
          .describe('Nome exato do template a excluir na Meta'),
        hsmId: z
          .string()
          .optional()
          .describe(
            'ID específico do template (opcional — se omitido, exclui todos os idiomas com esse nome)'
          ),
        wabaId: z
          .string()
          .optional()
          .describe('ID da WABA (opcional — usa a configurada se omitido)'),
      },
    },
    async ({ name, hsmId, wabaId }) => {
      const ctx = getMcpContext()
      if (!ctx.isAdmin) return err(ADMIN_REQUIRED_MSG)

      const cleanHsmId = hsmId?.trim()
      if (cleanHsmId && !isValidMetaId(cleanHsmId)) {
        return err(
          'hsmId inválido: informe apenas dígitos (5 a 30 caracteres).'
        )
      }

      const target = await resolveMetaTarget('businessAccountId', wabaId)
      if (!target.ok) return err(target.message)

      const res = await metaGraphDelete(
        `${target.id}/message_templates`,
        {
          name: name.trim(),
          ...(cleanHsmId ? { hsm_id: cleanHsmId } : {}),
        },
        target.accessToken
      )
      if (!res.ok) return err(formatMetaGraphError(res))

      return ok(res.data)
    }
  )
}
