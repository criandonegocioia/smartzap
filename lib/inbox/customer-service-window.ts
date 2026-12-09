/**
 * Janela de atendimento de 24 h (CA-11 / RN-10).
 *
 * A Meta só aceita texto livre pela Cloud API até 24 h depois da última mensagem
 * enviada PELO CLIENTE. Mensagens enviadas pelo app WhatsApp Business (echoes,
 * `payload.source = 'business_app'`) não abrem nem estendem a janela, e mensagens
 * nossas (outbound) também não. Templates não são afetados.
 *
 * Este módulo só importa o TIPO do cliente Supabase: é usado também no navegador (composer do inbox).
 */

import type { SupabaseClient } from '@supabase/supabase-js'

export const CUSTOMER_SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000
export const CUSTOMER_SERVICE_WINDOW_CLOSED_MESSAGE = 'Fora da janela de 24h, use template'

/** Formato mínimo de uma linha de `inbox_messages` usado no cálculo. */
export interface WindowMessage {
  direction: string
  created_at: string
  payload?: Record<string, unknown> | null
}

export interface CustomerServiceWindowState {
  isOpen: boolean
  /** Momento da última mensagem do cliente (ISO) ou `null` se não houver. */
  lastInboundAt: string | null
  /** Quando a janela fecha (ISO) ou `null` se não houver mensagem do cliente. */
  expiresAt: string | null
}

/** Echo do app WhatsApp Business: não conta como mensagem do cliente. */
function isBusinessAppEcho(message: WindowMessage): boolean {
  return message.payload?.source === 'business_app'
}

/** Última mensagem do cliente (inbound, sem echoes), em ms. `null` se não houver. */
export function getLastCustomerMessageTime(messages: readonly WindowMessage[]): number | null {
  let last: number | null = null
  for (const message of messages) {
    if (message.direction !== 'inbound' || isBusinessAppEcho(message)) continue
    const time = Date.parse(message.created_at)
    if (!Number.isFinite(time)) continue
    if (last === null || time > last) last = time
  }
  return last
}

/** Função pura: estado da janela de 24 h para as mensagens informadas. */
export function computeCustomerServiceWindow(
  messages: readonly WindowMessage[],
  now: number = Date.now()
): CustomerServiceWindowState {
  const last = getLastCustomerMessageTime(messages)
  if (last === null) return { isOpen: false, lastInboundAt: null, expiresAt: null }

  const expires = last + CUSTOMER_SERVICE_WINDOW_MS
  return {
    isOpen: now < expires,
    lastInboundAt: new Date(last).toISOString(),
    expiresAt: new Date(expires).toISOString(),
  }
}

/** Erro lançado quando o envio de texto livre é recusado fora da janela. */
export class CustomerServiceWindowClosedError extends Error {
  readonly code = 'CUSTOMER_SERVICE_WINDOW_CLOSED'

  constructor(message: string = CUSTOMER_SERVICE_WINDOW_CLOSED_MESSAGE) {
    super(message)
    this.name = 'CustomerServiceWindowClosedError'
  }
}

/** Cliente Supabase (só o tipo; o servidor injeta `getSupabaseAdmin()`). */
export type WindowQueryClient = Pick<SupabaseClient, 'from'>

/**
 * Consulta as últimas mensagens inbound da conversa e devolve o estado da janela.
 * Busca algumas linhas (não só 1) para pular echoes do app Business gravados como inbound.
 */
export async function getCustomerServiceWindow(
  client: WindowQueryClient,
  conversationId: string,
  now: number = Date.now()
): Promise<CustomerServiceWindowState> {
  const { data, error } = await client
    .from('inbox_messages')
    .select('direction, created_at, payload')
    .eq('conversation_id', conversationId)
    .eq('direction', 'inbound')
    .order('created_at', { ascending: false })
    .limit(20)

  if (error) throw new Error(`Falha ao consultar a janela de 24h: ${error.message}`)

  return computeCustomerServiceWindow((data || []) as WindowMessage[], now)
}
