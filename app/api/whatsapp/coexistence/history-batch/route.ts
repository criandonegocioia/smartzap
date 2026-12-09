/**
 * POST /api/whatsapp/coexistence/history-batch
 *
 * Processa UM lote do histórico da coexistência publicado no QStash por
 * `lib/whatsapp/coexistence/history.ts`. Fail-closed: só aceita requisição com
 * assinatura válida do QStash (`upstash-signature`, chaves QSTASH_*_SIGNING_KEY).
 * O proxy (`proxy.ts`) já exige a API key no `Authorization`, enviada na publicação.
 *
 * Idempotente: a gravação ignora mensagens já existentes, então o retry do QStash é seguro.
 */

import { NextResponse } from 'next/server'
import { Receiver } from '@upstash/qstash'
import { processHistoryBatch, type HistoryBatch } from '@/lib/whatsapp/coexistence/history-batch'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(request: Request) {
  const currentSigningKey = process.env.QSTASH_CURRENT_SIGNING_KEY?.trim()
  const nextSigningKey = process.env.QSTASH_NEXT_SIGNING_KEY?.trim() || currentSigningKey
  if (!currentSigningKey) {
    console.error('[Coexistência] history-batch sem QSTASH_CURRENT_SIGNING_KEY; recusado')
    return NextResponse.json({ error: 'Assinatura do QStash não configurada' }, { status: 401 })
  }

  const signature = request.headers.get('upstash-signature')
  const body = await request.text()
  if (!signature) {
    return NextResponse.json({ error: 'Assinatura ausente' }, { status: 401 })
  }

  try {
    const receiver = new Receiver({ currentSigningKey, nextSigningKey: nextSigningKey as string })
    const valid = await receiver.verify({ signature, body })
    if (!valid) return NextResponse.json({ error: 'Assinatura inválida' }, { status: 401 })
  } catch {
    return NextResponse.json({ error: 'Assinatura inválida' }, { status: 401 })
  }

  let batch: HistoryBatch
  try {
    batch = JSON.parse(body) as HistoryBatch
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 })
  }
  if (!batch || !Array.isArray(batch.items)) {
    return NextResponse.json({ error: 'Lote sem itens' }, { status: 400 })
  }

  try {
    const result = await processHistoryBatch(batch)
    return NextResponse.json({ ok: true, ...result })
  } catch (error) {
    // 500 → o QStash refaz o lote (seguro: duplicadas são ignoradas).
    console.error('[Coexistência] falha ao processar lote do histórico:', error)
    return NextResponse.json({ error: 'Falha ao processar lote' }, { status: 500 })
  }
}
