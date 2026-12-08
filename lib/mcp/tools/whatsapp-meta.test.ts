import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

const mockGetWhatsAppCredentials = vi.fn()

vi.mock('@/lib/whatsapp-credentials', () => ({
  getWhatsAppCredentials: () => mockGetWhatsAppCredentials(),
}))

import { mcpContextStorage } from '@/lib/mcp/context'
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

describe('MCP tools sz.whatsapp.*', () => {
  const originalEnv = { ...process.env }
  const SECRET_TOKEN = 'EAAB_SUPER_SECRET_TOKEN_DO_NOT_LEAK'
  const PHONE_ID = '1203030589565473'
  const WABA_ID = '2287341885336163'

  beforeEach(() => {
    vi.clearAllMocks()
    process.env = { ...originalEnv }
    delete process.env.WHATSAPP_TOKEN
    delete process.env.WHATSAPP_PHONE_NUMBER_ID
    delete process.env.WHATSAPP_WABA_ID
    delete process.env.WHATSAPP_PIN_FILE
    delete process.env.WHATSAPP_GRAPH_VERSION

    mockGetWhatsAppCredentials.mockResolvedValue({
      accessToken: SECRET_TOKEN,
      phoneNumberId: PHONE_ID,
      businessAccountId: WABA_ID,
    })
  })

  afterEach(() => {
    process.env = originalEnv
    vi.unstubAllGlobals()
  })

  describe('tools de leitura (permitidas sem admin)', () => {
    it('sz.whatsapp.health retorna status e /me sem vazar o token', async () => {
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
        credentialSource: 'database',
        graphVersion: 'v24.0',
        me: { id: '999000' },
      })
    })

    it('sz.whatsapp.phone_status consulta o PNID configurado', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            display_phone_number: '+55 85 9629-0404',
            verified_name: 'Bianchi Urbanismo',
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

    it('sz.whatsapp.subscribed_apps lista apps inscritos na WABA', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            data: [
              {
                id: '4544068262545798',
                name: 'SmartZap App',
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
      expect(res.data.data[0].id).toBe('4544068262545798')
      expect(fetchMock.mock.calls[0][0]).toContain(
        `/${WABA_ID}/subscribed_apps?`
      )
    })
  })

  describe('tools de escrita (bloqueadas sem admin, liberadas com admin)', () => {
    it('recusa todas as 5 tools de escrita quando isAdmin=false sem chamar fetch', async () => {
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
      ]

      for (const [toolName, args] of cases) {
        const res = await callTool(toolName, args, false)
        expect(res.isError, `${toolName} deveria falhar sem admin`).toBe(true)
        expect(res.data.error).toContain('SMARTZAP_ADMIN_KEY')
      }

      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('executa add_phone, request_code, verify_code e subscribe_app quando isAdmin=true', async () => {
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
      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
        cc: '55',
        phone_number: '85996290404',
        verified_name: 'SmartZap',
      })

      const reqCodeRes = await callTool(
        'sz.whatsapp.request_code',
        { method: 'VOICE', language: 'pt_BR' },
        true
      )
      expect(reqCodeRes.isError).toBe(false)
      expect(fetchMock.mock.calls[1][0]).toContain(`/${PHONE_ID}/request_code`)
      expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
        code_method: 'VOICE',
        language: 'pt_BR',
      })

      const verifyRes = await callTool(
        'sz.whatsapp.verify_code',
        { code: '654321' },
        true
      )
      expect(verifyRes.isError).toBe(false)
      expect(fetchMock.mock.calls[2][0]).toContain(`/${PHONE_ID}/verify_code`)
      expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({
        code: '654321',
      })

      const subRes = await callTool('sz.whatsapp.subscribe_app', {}, true)
      expect(subRes.isError).toBe(false)
      expect(fetchMock.mock.calls[3][0]).toContain(
        `/${WABA_ID}/subscribed_apps`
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
