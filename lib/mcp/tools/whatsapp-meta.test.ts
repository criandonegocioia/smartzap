import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

const mockGetWhatsAppCredentials = vi.fn()
const mockSettingsGet = vi.fn()
const mockSettingsSet = vi.fn()
const mockGetMetaAppConfigPublic = vi.fn()
const mockIsSupabaseConfigured = vi.fn()

vi.mock('@/lib/whatsapp-credentials', () => ({
  getWhatsAppCredentials: () => mockGetWhatsAppCredentials(),
}))

vi.mock('@/lib/supabase-db', () => ({
  settingsDb: {
    get: (key: string) => mockSettingsGet(key),
    set: (key: string, value: string) => mockSettingsSet(key, value),
  },
}))

vi.mock('@/lib/meta-app-credentials', () => ({
  getMetaAppConfigPublic: () => mockGetMetaAppConfigPublic(),
}))

vi.mock('@/lib/supabase', () => ({
  isSupabaseConfigured: () => mockIsSupabaseConfigured(),
}))

import { mcpContextStorage } from '@/lib/mcp/context'
import { registerSettingsTools } from '@/lib/mcp/tools/settings'
import { registerWhatsAppMetaTools } from '@/lib/mcp/tools/whatsapp-meta'
import { registerWhatsAppMetaWriteTools } from '@/lib/mcp/tools/whatsapp-meta-write'

type ToolConfig = {
  title?: string
  description?: string
  inputSchema: Record<string, z.ZodTypeAny>
}

type ToolHandler = (args: Record<string, unknown>) => Promise<{
  content: Array<{ type: string; text: string }>
  isError?: boolean
}>

function createToolHarness() {
  const tools = new Map<string, { config: ToolConfig; handler: ToolHandler }>()
  const mockServer = {
    registerTool(name: string, config: ToolConfig, handler: ToolHandler) {
      tools.set(name, { config, handler })
    },
  } as unknown as McpServer

  registerWhatsAppMetaTools(mockServer)
  registerWhatsAppMetaWriteTools(mockServer)
  registerSettingsTools(mockServer)

  async function callTool(
    name: string,
    args: Record<string, unknown> = {},
    isAdmin = false
  ) {
    const entry = tools.get(name)
    if (!entry) throw new Error(`Tool não registrada: ${name}`)
    const parsedArgs = z.object(entry.config.inputSchema).parse(args)
    const result = await mcpContextStorage.run({ isAdmin }, () =>
      entry.handler(parsedArgs)
    )
    const text = result.content[0]?.text ?? '{}'
    return {
      isError: Boolean(result.isError),
      rawText: text,
      data: JSON.parse(text),
    }
  }

  return { tools, callTool }
}

describe('MCP tools sz.whatsapp.* e sz.settings.*_meta_app', () => {
  const originalEnv = { ...process.env }
  const SECRET_TOKEN = 'dummy_meta_secret_token_for_tests'
  const PHONE_ID = '1203030589565473'
  const WABA_ID = '2287341885336163'
  const BUSINESS_ID = '1606952063902454'
  const APP_ID = '1627226575279532'

  beforeEach(() => {
    vi.clearAllMocks()
    process.env = { ...originalEnv }
    delete process.env.WHATSAPP_TOKEN
    delete process.env.WHATSAPP_PHONE_NUMBER_ID
    delete process.env.WHATSAPP_WABA_ID
    delete process.env.WHATSAPP_BUSINESS_PORTFOLIO_ID
    delete process.env.WHATSAPP_PIN_FILE
    delete process.env.WHATSAPP_GRAPH_VERSION

    mockGetWhatsAppCredentials.mockResolvedValue({
      accessToken: SECRET_TOKEN,
      phoneNumberId: PHONE_ID,
      businessAccountId: WABA_ID,
    })
    mockSettingsGet.mockImplementation(async (key: string) =>
      key === 'metaBusinessId' ? BUSINESS_ID : null
    )
    mockSettingsSet.mockResolvedValue(undefined)
    mockIsSupabaseConfigured.mockReturnValue(true)
    mockGetMetaAppConfigPublic.mockResolvedValue({
      appId: APP_ID,
      hasAppSecret: true,
      isConfigured: true,
    })
  })

  afterEach(() => {
    process.env = originalEnv
    vi.unstubAllGlobals()
  })

  describe('tools de leitura e descoberta (permitidas sem admin)', () => {
    it('sz.whatsapp.health retorna status, businessPortfolioId e /me sem vazar o token', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ id: '999000' }), { status: 200 })
      )
      vi.stubGlobal('fetch', fetchMock)

      const { callTool } = createToolHarness()
      const res = await callTool('sz.whatsapp.health', {}, false)

      expect(res.isError).toBe(false)
      expect(res.rawText).not.toContain(SECRET_TOKEN)
      expect(res.data).toEqual({
        configured: true,
        hasToken: true,
        phoneNumberId: PHONE_ID,
        businessAccountId: WABA_ID,
        businessPortfolioId: BUSINESS_ID,
        credentialSource: 'database',
        graphVersion: 'v24.0',
        me: { id: '999000' },
      })
    })

    it('sz.whatsapp.businesses lista Business Portfolios via /me/businesses', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            data: [{ id: BUSINESS_ID, name: 'Criando Negócio com IA' }],
          }),
          { status: 200 }
        )
      )
      vi.stubGlobal('fetch', fetchMock)

      const { callTool } = createToolHarness()
      const res = await callTool('sz.whatsapp.businesses', {}, false)

      expect(res.isError).toBe(false)
      expect(res.data.data[0].id).toBe(BUSINESS_ID)
      expect(fetchMock.mock.calls[0][0]).toContain('/me/businesses?')
    })

    it('sz.whatsapp.accounts lista owned (e opcionalmente client) WABAs do negócio', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ data: [{ id: WABA_ID, name: 'WABA Principal' }] }),
            { status: 200 }
          )
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ data: [] }), { status: 200 })
        )
      vi.stubGlobal('fetch', fetchMock)

      const { callTool } = createToolHarness()
      const res = await callTool(
        'sz.whatsapp.accounts',
        { includeClientAccounts: true },
        false
      )

      expect(res.isError).toBe(false)
      expect(res.data.businessId).toBe(BUSINESS_ID)
      expect(res.data.owned.data[0].id).toBe(WABA_ID)
      expect(res.data.client.data).toEqual([])
      expect(fetchMock.mock.calls[0][0]).toContain(
        `/${BUSINESS_ID}/owned_whatsapp_business_accounts?`
      )
      expect(fetchMock.mock.calls[1][0]).toContain(
        `/${BUSINESS_ID}/client_whatsapp_business_accounts?`
      )
    })

    it('sz.whatsapp.phone_status consulta o PNID configurado', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            display_phone_number: '+55 85 9629-0404',
            verified_name: 'Criando Negócio com IA',
            status: 'CONNECTED',
            quality_rating: 'GREEN',
          }),
          { status: 200 }
        )
      )
      vi.stubGlobal('fetch', fetchMock)

      const { callTool } = createToolHarness()
      const res = await callTool('sz.whatsapp.phone_status', {}, false)

      expect(res.isError).toBe(false)
      expect(res.data.status).toBe('CONNECTED')
      expect(fetchMock.mock.calls[0][0]).toContain(`/${PHONE_ID}?`)
    })

    it('sz.whatsapp.list_phones lista números da WABA', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            data: [{ id: PHONE_ID, display_phone_number: '+55 85 9629-0404' }],
          }),
          { status: 200 }
        )
      )
      vi.stubGlobal('fetch', fetchMock)

      const { callTool } = createToolHarness()
      const res = await callTool('sz.whatsapp.list_phones', {}, false)

      expect(res.isError).toBe(false)
      expect(res.data.data).toHaveLength(1)
      expect(fetchMock.mock.calls[0][0]).toContain(
        `/${WABA_ID}/phone_numbers?`
      )
    })

    it('sz.whatsapp.meta_templates retorna todos e filtra por status quando informado', async () => {
      const metaTemplates = [
        { name: 'tpl_a', status: 'APPROVED', category: 'UTILITY' },
        { name: 'tpl_b', status: 'PENDING', category: 'UTILITY' },
        { name: 'tpl_c', status: 'REJECTED', category: 'MARKETING' },
      ]
      const fetchMock = vi.fn().mockImplementation(
        async () =>
          new Response(JSON.stringify({ data: metaTemplates }), { status: 200 })
      )
      vi.stubGlobal('fetch', fetchMock)

      const { callTool } = createToolHarness()

      const allRes = await callTool('sz.whatsapp.meta_templates', {}, false)
      expect(allRes.isError).toBe(false)
      expect(allRes.data.count).toBe(3)

      const approvedRes = await callTool(
        'sz.whatsapp.meta_templates',
        { status: 'APPROVED' },
        false
      )
      expect(approvedRes.isError).toBe(false)
      expect(approvedRes.data.count).toBe(1)
      expect(approvedRes.data.data[0].name).toBe('tpl_a')
    })

    it('sz.whatsapp.get_meta_template consulta um template pelo nome na Meta', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            data: [{ id: '44556677', name: 'order_update', status: 'APPROVED' }],
          }),
          { status: 200 }
        )
      )
      vi.stubGlobal('fetch', fetchMock)

      const { callTool } = createToolHarness()
      const res = await callTool(
        'sz.whatsapp.get_meta_template',
        { name: 'order_update' },
        false
      )

      expect(res.isError).toBe(false)
      expect(res.data.data[0].name).toBe('order_update')
      expect(fetchMock.mock.calls[0][0]).toContain(
        `/${WABA_ID}/message_templates?`
      )
      expect(fetchMock.mock.calls[0][0]).toContain('name=order_update')
    })

    it('sz.whatsapp.subscribed_apps lista apps inscritos na WABA', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            data: [
              {
                id: APP_ID,
                name: 'Criando Negocio com IA',
                subscribed_fields: ['messages'],
              },
            ],
          }),
          { status: 200 }
        )
      )
      vi.stubGlobal('fetch', fetchMock)

      const { callTool } = createToolHarness()
      const res = await callTool('sz.whatsapp.subscribed_apps', {}, false)

      expect(res.isError).toBe(false)
      expect(res.data.data[0].id).toBe(APP_ID)
      expect(fetchMock.mock.calls[0][0]).toContain(
        `/${WABA_ID}/subscribed_apps?`
      )
    })

    it('sz.whatsapp.payment_setup, business_verification e system_user_token_link retornam status e links', async () => {
      const fetchMock = vi.fn().mockImplementation(
        async () =>
          new Response(
            JSON.stringify({
              id: WABA_ID,
              name: 'Criando Negocio com IA',
              verification_status: 'verified',
              account_review_status: 'APPROVED',
            }),
            { status: 200 }
          )
      )
      vi.stubGlobal('fetch', fetchMock)

      const { callTool } = createToolHarness()

      const payRes = await callTool('sz.whatsapp.payment_setup', {}, false)
      expect(payRes.isError).toBe(false)
      expect(payRes.data.billingUrl).toContain(
        `https://business.facebook.com/billing_hub/accounts?business_id=${BUSINESS_ID}`
      )
      expect(payRes.data.wabaSettingsUrl).toContain(WABA_ID)

      const verRes = await callTool(
        'sz.whatsapp.business_verification',
        {},
        false
      )
      expect(verRes.isError).toBe(false)
      expect(verRes.data.securityCenterUrl).toBe(
        `https://business.facebook.com/settings/security?business_id=${BUSINESS_ID}`
      )

      const suRes = await callTool(
        'sz.whatsapp.system_user_token_link',
        {},
        false
      )
      expect(suRes.isError).toBe(false)
      expect(suRes.data.systemUsersUrl).toBe(
        `https://business.facebook.com/settings/system-users?business_id=${BUSINESS_ID}`
      )
      expect(suRes.data.requiredScopes).toContain('whatsapp_business_management')
    })

    it('sz.settings.get_meta_app retorna App ID e Business ID sem expor secret', async () => {
      const { callTool } = createToolHarness()
      const res = await callTool('sz.settings.get_meta_app', {}, false)

      expect(res.isError).toBe(false)
      expect(res.data).toEqual({
        appId: APP_ID,
        hasAppSecret: true,
        isConfigured: true,
        businessId: BUSINESS_ID,
      })
    })
  })

  describe('tools de escrita (bloqueadas sem admin, liberadas com admin)', () => {
    it('recusa todas as 9 tools de escrita quando isAdmin=false sem chamar fetch', async () => {
      const fetchMock = vi.fn()
      vi.stubGlobal('fetch', fetchMock)
      const { callTool } = createToolHarness()

      const cases: Array<[string, Record<string, unknown>]> = [
        [
          'sz.whatsapp.add_phone',
          { cc: '55', phoneNumber: '85996290404', verifiedName: 'SmartZap' },
        ],
        ['sz.whatsapp.request_code', { method: 'SMS', language: 'pt_BR' }],
        ['sz.whatsapp.verify_code', { code: '123456' }],
        ['sz.whatsapp.register_phone', {}],
        ['sz.whatsapp.subscribe_app', {}],
        [
          'sz.whatsapp.create_template',
          {
            name: 'boas_vindas',
            category: 'UTILITY',
            components: [{ type: 'BODY', text: 'Olá {{1}}' }],
          },
        ],
        [
          'sz.whatsapp.update_template',
          {
            templateId: '9988776655',
            components: [{ type: 'BODY', text: 'Atualizado' }],
          },
        ],
        ['sz.whatsapp.delete_template', { name: 'boas_vindas' }],
        [
          'sz.settings.set_meta_app',
          { appId: APP_ID, businessId: BUSINESS_ID },
        ],
      ]

      for (const [toolName, args] of cases) {
        const res = await callTool(toolName, args, false)
        expect(res.isError, `${toolName} deveria falhar sem admin`).toBe(true)
        expect(res.data.error).toContain('SMARTZAP_ADMIN_KEY')
      }

      expect(fetchMock).not.toHaveBeenCalled()
      expect(mockSettingsSet).not.toHaveBeenCalled()
    })

    it('executa onboarding de número, lifecycle de template e set_meta_app quando isAdmin=true', async () => {
      const fetchMock = vi.fn().mockImplementation(
        async () =>
          new Response(JSON.stringify({ success: true, id: '555666777888' }), {
            status: 200,
          })
      )
      vi.stubGlobal('fetch', fetchMock)
      const { callTool } = createToolHarness()

      const addRes = await callTool(
        'sz.whatsapp.add_phone',
        { cc: '55', phoneNumber: '85996290404', verifiedName: 'SmartZap' },
        true
      )
      expect(addRes.isError).toBe(false)
      expect(fetchMock.mock.calls[0][0]).toContain(`/${WABA_ID}/phone_numbers`)

      const reqCodeRes = await callTool(
        'sz.whatsapp.request_code',
        { method: 'VOICE', language: 'pt_BR' },
        true
      )
      expect(reqCodeRes.isError).toBe(false)
      expect(fetchMock.mock.calls[1][0]).toContain(`/${PHONE_ID}/request_code`)

      const verifyRes = await callTool(
        'sz.whatsapp.verify_code',
        { code: '654321' },
        true
      )
      expect(verifyRes.isError).toBe(false)
      expect(fetchMock.mock.calls[2][0]).toContain(`/${PHONE_ID}/verify_code`)

      const subRes = await callTool('sz.whatsapp.subscribe_app', {}, true)
      expect(subRes.isError).toBe(false)
      expect(fetchMock.mock.calls[3][0]).toContain(
        `/${WABA_ID}/subscribed_apps`
      )

      const createTplRes = await callTool(
        'sz.whatsapp.create_template',
        {
          name: 'aviso_pagamento',
          category: 'UTILITY',
          language: 'pt_BR',
          parameterFormat: 'POSITIONAL',
          components: [{ type: 'BODY', text: 'Olá {{1}}' }],
        },
        true
      )
      expect(createTplRes.isError).toBe(false)
      expect(fetchMock.mock.calls[4][0]).toContain(
        `/${WABA_ID}/message_templates`
      )
      expect(JSON.parse(fetchMock.mock.calls[4][1].body)).toMatchObject({
        name: 'aviso_pagamento',
        category: 'UTILITY',
        parameter_format: 'POSITIONAL',
      })

      const updateTplRes = await callTool(
        'sz.whatsapp.update_template',
        {
          templateId: '9988776655',
          category: 'MARKETING',
        },
        true
      )
      expect(updateTplRes.isError).toBe(false)
      expect(fetchMock.mock.calls[5][0]).toContain('/9988776655')
      expect(JSON.parse(fetchMock.mock.calls[5][1].body)).toEqual({
        category: 'MARKETING',
      })

      const deleteTplRes = await callTool(
        'sz.whatsapp.delete_template',
        { name: 'aviso_pagamento', hsmId: '9988776655' },
        true
      )
      expect(deleteTplRes.isError).toBe(false)
      expect(fetchMock.mock.calls[6][0]).toContain(
        `/${WABA_ID}/message_templates?name=aviso_pagamento&hsm_id=9988776655`
      )
      expect(fetchMock.mock.calls[6][1].method).toBe('DELETE')

      const metaAppRes = await callTool(
        'sz.settings.set_meta_app',
        {
          appId: APP_ID,
          appSecret: 'dummy_app_secret',
          businessId: BUSINESS_ID,
        },
        true
      )
      expect(metaAppRes.isError).toBe(false)
      expect(metaAppRes.rawText).not.toContain('dummy_app_secret')
      expect(mockSettingsSet).toHaveBeenCalledWith('metaAppId', APP_ID)
      expect(mockSettingsSet).toHaveBeenCalledWith(
        'metaAppSecret',
        'dummy_app_secret'
      )
      expect(mockSettingsSet).toHaveBeenCalledWith(
        'metaBusinessId',
        BUSINESS_ID
      )
    })

    it('sz.whatsapp.register_phone gera PIN de 6 dígitos, nunca o retorna e salva em WHATSAPP_PIN_FILE', async () => {
      const tempDir = await mkdtemp(join(tmpdir(), 'smartzap-pin-test-'))
      const pinBase = join(tempDir, 'wa_pin')
      process.env.WHATSAPP_PIN_FILE = pinBase

      let sentPin = ''
      const fetchMock = vi.fn().mockImplementation(async (_url, init) => {
        const parsedBody = JSON.parse(init.body)
        sentPin = parsedBody.pin
        return new Response(JSON.stringify({ success: true }), { status: 200 })
      })
      vi.stubGlobal('fetch', fetchMock)

      try {
        const { callTool } = createToolHarness()
        const res = await callTool('sz.whatsapp.register_phone', {}, true)

        expect(res.isError).toBe(false)
        expect(sentPin).toMatch(/^\d{6}$/)
        expect(res.rawText).not.toContain(sentPin)
        expect(res.rawText).not.toContain(SECRET_TOKEN)
        expect(res.data).toEqual({
          ok: true,
          phoneNumberId: PHONE_ID,
          pinGenerated: true,
          pinSavedTo: `${pinBase}.${PHONE_ID}`,
          response: { success: true },
        })

        const savedContent = await readFile(`${pinBase}.${PHONE_ID}`, 'utf8')
        expect(savedContent.trim()).toBe(sentPin)
      } finally {
        await rm(tempDir, { recursive: true, force: true })
      }
    })
  })
})
