import { NextRequest, NextResponse } from 'next/server'
import { requireSessionOrApiKey } from '@/lib/request-auth'
import { isSupabaseConfigured } from '@/lib/supabase'
import {
  CoexistenceError,
  coexistenceOnboardSchema,
  onboardCoexistence,
} from '@/lib/whatsapp/coexistence/onboard'

export const dynamic = 'force-dynamic'
export const revalidate = 0

const NO_STORE = { 'Cache-Control': 'private, no-store, no-cache, must-revalidate, max-age=0' }

/**
 * POST /api/whatsapp/coexistence/onboard
 *
 * Recebe `{ code, wabaId, phoneNumberId }` do Embedded Signup (featureType
 * `whatsapp_business_app_onboarding`), troca o código pelo token no servidor,
 * assina o app no WABA, grava as credenciais e pede a sincronização única.
 * Nunca chama `/register` (número em coexistência já está registrado).
 * O token, o código e o app secret nunca voltam na resposta.
 */
export async function POST(request: NextRequest) {
  const auth = await requireSessionOrApiKey(request)
  if (auth) return auth

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: 'Supabase não configurado. Complete o setup antes de conectar.' },
      { status: 400, headers: NO_STORE }
    )
  }

  const body = await request.json().catch(() => null)
  const parsed = coexistenceOnboardSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: 'Dados do Embedded Signup inválidos.',
        details: parsed.error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message })),
      },
      { status: 400, headers: NO_STORE }
    )
  }

  try {
    const result = await onboardCoexistence(parsed.data)
    return NextResponse.json({ success: true, ...result }, { headers: NO_STORE })
  } catch (error) {
    if (error instanceof CoexistenceError) {
      return NextResponse.json(
        { error: error.message, ...(error.metaCode !== undefined ? { metaCode: error.metaCode } : {}) },
        { status: error.status, headers: NO_STORE }
      )
    }
    console.error('[coexistence] Erro inesperado no onboarding:', error instanceof Error ? error.name : 'erro')
    return NextResponse.json(
      { error: 'Falha inesperada ao conectar a coexistência. Tente novamente.' },
      { status: 500, headers: NO_STORE }
    )
  }
}
