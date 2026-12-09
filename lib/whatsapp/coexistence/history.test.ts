import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// ---------------------------------------------------------------------------
// Supabase falso (só as cadeias usadas pelo lote do histórico)
// ---------------------------------------------------------------------------
type Row = Record<string, unknown>
const db = vi.hoisted(() => ({
  inbox_messages: [] as Row[],
  inbox_conversations: [] as Row[],
  contacts: [] as Row[],
  /** simula o índice único do PR #3 em whatsapp_message_id */
  uniqueIndex: false,
  /** simula corrida: a checagem prévia não enxerga ids já gravados */
  hideFromSelect: false,
}))

function makeQuery(table: keyof typeof db & string) {
  let op: 'select' | 'insert' | 'update' = 'select'
  let payload: unknown = null
  const filters: Array<(r: Row) => boolean> = []
  const rows = () => db[table] as Row[]

  const run = () => {
    if (op === 'insert') {
      const list = (Array.isArray(payload) ? payload : [payload]) as Row[]
      if (table === 'inbox_messages' && db.uniqueIndex) {
        const ids = new Set(rows().map((r) => r.whatsapp_message_id))
        const seen = new Set<unknown>()
        for (const r of list) {
          if (ids.has(r.whatsapp_message_id) || seen.has(r.whatsapp_message_id)) {
            return { data: null, error: { code: '23505', message: 'duplicate key value' } }
          }
          seen.add(r.whatsapp_message_id)
        }
      }
      rows().push(...list.map((r) => ({ ...r })))
      return { data: null, error: null }
    }
    const matched = rows().filter((r) => filters.every((f) => f(r)))
    if (op === 'update') {
      matched.forEach((r) => Object.assign(r, payload as Row))
      return { data: null, error: null }
    }
    if (table === 'inbox_messages' && db.hideFromSelect) return { data: [], error: null }
    return { data: matched, error: null }
  }

  const q = {
    select: () => q,
    insert: (p: unknown) => ((op = 'insert'), (payload = p), q),
    update: (p: unknown) => ((op = 'update'), (payload = p), q),
    eq: (col: string, v: unknown) => (filters.push((r) => r[col] === v), q),
    in: (col: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[col])), q),
    maybeSingle: async () => {
      const res = run()
      return { data: Array.isArray(res.data) ? (res.data[0] ?? null) : res.data, error: res.error }
    },
    then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
      Promise.resolve(run()).then(resolve, reject),
  }
  return q
}

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdmin: () => ({ from: (t: string) => makeQuery(t as never) }),
}))

vi.mock('@/lib/inbox/inbox-db', () => ({
  getOrCreateConversation: vi.fn(async (phone: string, contactId?: string) => {
    let conv = db.inbox_conversations.find((c) => c.phone === phone)
    if (!conv) {
      conv = { id: `conv-${phone}`, phone, contact_id: contactId ?? null, total_messages: 0, last_message_at: null }
      db.inbox_conversations.push(conv)
    }
    return conv
  }),
}))

const settings = vi.hoisted(() => new Map<string, string>())
vi.mock('@/lib/supabase-db', () => ({
  settingsDb: {
    get: vi.fn(async (k: string) => settings.get(k) ?? null),
    set: vi.fn(async (k: string, v: string) => void settings.set(k, v)),
  },
}))

const publishJSON = vi.hoisted(() => vi.fn(async () => ({ messageId: 'msg' })))
vi.mock('@upstash/qstash', () => ({
  Client: vi.fn(function Client() {
    return { publishJSON }
  }),
}))

// Caminho da IA: nunca deve ser chamado pelo histórico.
const handleInboundMessage = vi.hoisted(() => vi.fn())
vi.mock('@/lib/inbox/inbox-webhook', () => ({ handleInboundMessage }))

import { handleHistory } from './history'
import { processHistoryBatch, mapHistoryContent, type HistoryBatch } from './history-batch'

// ---------------------------------------------------------------------------
// Fixtures no formato da doc da Meta (webhook `history`)
// ---------------------------------------------------------------------------
const BUSINESS = '15550783881'
const BASE_TS = 1735689600 // 2025-01-01T00:00:00Z

function msg(id: string, from: string, opts: Partial<Record<string, unknown>> = {}) {
  return {
    from,
    id,
    timestamp: String(BASE_TS + Number(id.replace(/\D/g, '') || 0)),
    type: 'text',
    text: { body: `mensagem ${id}` },
    history_context: { status: 'read' },
    ...opts,
  }
}

function historyChange(threads: unknown[], metadata = { phase: 0, chunk_order: 1, progress: 55 }) {
  return {
    field: 'history',
    value: {
      messaging_product: 'whatsapp',
      metadata: { display_phone_number: BUSINESS, phone_number_id: '106540352242922' },
      history: [{ metadata, threads }],
    },
  }
}

function thread(waId: string, count: number, offset: number) {
  return {
    id: waId,
    context: { wa_id: waId },
    messages: Array.from({ length: count }, (_, i) => {
      const n = offset + i
      return msg(`wamid.${n}`, i % 2 === 0 ? waId : BUSINESS)
    }),
  }
}

describe('handleHistory (T6 coexistência)', () => {
  beforeEach(() => {
    db.inbox_messages.length = 0
    db.inbox_conversations.length = 0
    db.contacts.length = 0
    db.uniqueIndex = false
    db.hideFromSelect = false
    settings.clear()
    vi.clearAllMocks()
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (const k of ['QSTASH_TOKEN', 'QSTASH_CURRENT_SIGNING_KEY', 'SMARTZAP_API_KEY', 'NEXT_PUBLIC_APP_URL']) {
      vi.stubEnv(k, '')
    }
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('CA-06: 3 conversas, 40 mensagens → 40 linhas com source history, sem IA', async () => {
    const change = historyChange([
      thread('5511900000001', 15, 1),
      thread('5511900000002', 15, 101),
      thread('5511900000003', 10, 201),
    ])

    await handleHistory(change)

    expect(db.inbox_messages).toHaveLength(40)
    expect(db.inbox_messages.every((r) => (r.payload as Row).source === 'history')).toBe(true)
    expect(new Set(db.inbox_messages.map((r) => r.conversation_id)).size).toBe(3)
    expect(handleInboundMessage).not.toHaveBeenCalled()
    expect(publishJSON).not.toHaveBeenCalled()

    const first = db.inbox_messages.find((r) => r.whatsapp_message_id === 'wamid.1')!
    expect(first.direction).toBe('inbound')
    expect(first.created_at).toBe(new Date((BASE_TS + 1) * 1000).toISOString())
    expect(first.content).toBe('mensagem wamid.1')
    expect(first.delivery_status).toBe('read')
    const second = db.inbox_messages.find((r) => r.whatsapp_message_id === 'wamid.2')!
    expect(second.direction).toBe('outbound')
    expect((second.payload as Row).raw_id).toBe('wamid.2')
    expect((second.payload as Row).original_type).toBe('text')

    // histórico não conta como não lido; last_message_at = mensagem mais recente original
    const conv = db.inbox_conversations.find((c) => c.phone === '+5511900000003')!
    expect(conv.total_messages).toBe(10)
    expect(conv.unread_count).toBeUndefined()
    expect(conv.last_message_at).toBe(new Date((BASE_TS + 210) * 1000).toISOString())
    expect(settings.get('coexistenceHistoryStatus')).toBe('in_progress')
  })

  it('CA-06 com QStash: enfileira lotes de até 50 e não grava na hora', async () => {
    vi.stubEnv('QSTASH_TOKEN', 'tok')
    vi.stubEnv('QSTASH_CURRENT_SIGNING_KEY', 'sig')
    vi.stubEnv('SMARTZAP_API_KEY', 'key')
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.example.com')
    const change = historyChange([thread('5511900000001', 60, 1), thread('5511900000002', 10, 101)])

    await handleHistory(change)

    expect(publishJSON).toHaveBeenCalledTimes(2)
    const calls = publishJSON.mock.calls as unknown as Array<[{ url: string; body: HistoryBatch }]>
    expect(calls[0][0].url).toBe('https://app.example.com/api/whatsapp/coexistence/history-batch')
    expect(calls[0][0].body.items).toHaveLength(50)
    expect(calls[1][0].body.items).toHaveLength(20)
    expect(db.inbox_messages).toHaveLength(0)

    // o corpo publicado é processável pela rota de lote
    for (const [arg] of calls) await processHistoryBatch(arg.body)
    expect(db.inbox_messages).toHaveLength(70)
  })

  it('CA-07: conversa em grupo é ignorada', async () => {
    const group = { id: '120363000000000000@g.us', context: { group_id: '120363000000000000' }, messages: [msg('wamid.900', '5511900000009')] }
    await handleHistory(historyChange([group, thread('5511900000001', 2, 1)]))

    expect(db.inbox_messages).toHaveLength(2)
    expect(db.inbox_messages.some((r) => r.whatsapp_message_id === 'wamid.900')).toBe(false)
  })

  it('CA-08: erro 2593109 grava coexistenceHistoryStatus = declined', async () => {
    await handleHistory({
      field: 'history',
      value: {
        messaging_product: 'whatsapp',
        metadata: { display_phone_number: BUSINESS, phone_number_id: '1' },
        history: [
          {
            errors: [
              {
                code: 2593109,
                title: 'History sync is turned off by the business from the WhatsApp Business App',
                message: 'History sync is turned off by the business from the WhatsApp Business App',
                error_data: { details: 'History sharing is turned off by the business' },
              },
            ],
          },
        ],
      },
    })

    expect(settings.get('coexistenceHistoryStatus')).toBe('declined')
    expect(db.inbox_messages).toHaveLength(0)
  })

  it('duplicada é ignorada (sem índice único: checagem prévia)', async () => {
    db.inbox_messages.push({ whatsapp_message_id: 'wamid.1', conversation_id: 'x' })
    await handleHistory(historyChange([thread('5511900000001', 3, 1)]))

    expect(db.inbox_messages.filter((r) => r.whatsapp_message_id === 'wamid.1')).toHaveLength(1)
    expect(db.inbox_messages).toHaveLength(3)
  })

  it('duplicada é ignorada (com índice único: captura 23505 na corrida)', async () => {
    db.uniqueIndex = true
    db.hideFromSelect = true
    db.inbox_messages.push({ whatsapp_message_id: 'wamid.2', conversation_id: 'x' })
    const result = await processHistoryBatch({
      businessPhone: BUSINESS,
      phoneNumberId: '1',
      items: [1, 2, 3].map((n) => ({ threadId: 't', contactPhone: '5511900000001', message: msg(`wamid.${n}`, '5511900000001') })),
    })

    expect(result).toEqual({ inserted: 2, duplicates: 1, skipped: 0 })
    expect(db.inbox_messages).toHaveLength(3)
  })

  it('tipo fora do CHECK vira text com descrição pt-BR e tipo original no payload', async () => {
    const t = {
      id: '5511900000001',
      context: { wa_id: '5511900000001' },
      messages: [
        msg('wamid.1', '5511900000001', { type: 'sticker', text: undefined, sticker: { id: 'x' } }),
        msg('wamid.2', '5511900000001', { type: 'reaction', text: undefined, reaction: { emoji: '👍', message_id: 'wamid.1' } }),
        msg('wamid.3', BUSINESS, { type: 'image', text: undefined, image: { caption: 'catálogo' } }),
        msg('wamid.4', '5511900000001', { type: 'media_placeholder', text: undefined }),
      ],
    }
    await handleHistory(historyChange([t]))

    const byId = (id: string) => db.inbox_messages.find((r) => r.whatsapp_message_id === id)!
    expect(byId('wamid.1')).toMatchObject({ message_type: 'text', content: '[figurinha]' })
    expect((byId('wamid.1').payload as Row).original_type).toBe('sticker')
    expect(byId('wamid.2')).toMatchObject({ message_type: 'text', content: '[reação: 👍]' })
    expect(byId('wamid.3')).toMatchObject({ message_type: 'image', content: 'catálogo', direction: 'outbound' })
    expect(byId('wamid.4')).toMatchObject({ message_type: 'text', content: '[mídia]' })
    expect(mapHistoryContent({ type: 'location', location: {} })).toMatchObject({ messageType: 'text', content: '[localização]' })
    expect(mapHistoryContent({ type: 'contacts' })).toMatchObject({ messageType: 'text', content: '[contato]' })
  })

  it('último chunk (progress 100) grava completed', async () => {
    await handleHistory(historyChange([thread('5511900000001', 2, 1)], { phase: 2, chunk_order: 3, progress: 100 }))

    expect(db.inbox_messages).toHaveLength(2)
    expect(settings.get('coexistenceHistoryStatus')).toBe('completed')
  })

  it('chunk intermediário depois de completed não volta para in_progress', async () => {
    settings.set('coexistenceHistoryStatus', 'completed')
    await handleHistory(historyChange([thread('5511900000001', 1, 1)]))
    expect(settings.get('coexistenceHistoryStatus')).toBe('completed')
  })
})
