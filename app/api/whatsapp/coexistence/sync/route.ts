import { NextRequest, NextResponse } from 'next/server'
import { requireSessionOrApiKey } from '@/lib/request-auth'
import { isSupabaseConfigured } from '@/lib/supabase'
import { CoexistenceError, requestCoexistenceSync } from '@/lib/whatsapp/coexistence/onboard'

export const dynamic = 'force-dynamic'
export const revalidate = 0

const NO_STORE = { 'Cache-Control': 'private, no-store, no-cache, must-revalidate, max-age=0' }

/**
 * POST /api/whatsapp/coexistence/sync
 *
 * Botão "Sincronizar agora": pede de novo à Meta a sincronização única de contatos
 * e histórico quando ela falhou no onboarding. Só vale dentro de 24 h do onboarding
 * (as regras ficam em `requestCoexistenceSync`).
 */
export async function POST(request: NextRequest) {
  const auth = await requireSessionOrApiKey(request)
  if (auth) return auth

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: 'Supabase não configurado. Complete o setup antes de sincronizar.' },
      { status: 400, headers: NO_STORE }
    )
  }

  try {
    const result = await requestCoexistenceSync()
    return NextResponse.json({ success: true, ...result }, { headers: NO_STORE })
  } catch (error) {
    if (error instanceof CoexistenceError) {
      return NextResponse.json(
        { error: error.message, ...(error.metaCode !== undefined ? { metaCode: error.metaCode } : {}) },
        { status: error.status, headers: NO_STORE }
      )
    }
    console.error('[coexistence] Erro inesperado na sincronização:', error instanceof Error ? error.name : 'erro')
    return NextResponse.json(
      { error: 'Falha inesperada ao pedir a sincronização. Tente novamente.' },
      { status: 500, headers: NO_STORE }
    )
  }
}
