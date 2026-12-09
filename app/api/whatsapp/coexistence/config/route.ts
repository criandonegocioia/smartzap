import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireSessionOrApiKey } from '@/lib/request-auth'
import { isSupabaseConfigured } from '@/lib/supabase'
import { settingsDb } from '@/lib/supabase-db'
import {
  EMBEDDED_SIGNUP_CONFIG_ID_PATTERN,
  META_EMBEDDED_SIGNUP_CONFIG_KEY,
} from '@/lib/whatsapp/coexistence/status'

export const dynamic = 'force-dynamic'
export const revalidate = 0

const NO_STORE = { 'Cache-Control': 'private, no-store, no-cache, must-revalidate, max-age=0' }

/** Corpo do POST: `{ configId }` com 5 a 30 dígitos (espaços nas pontas são ignorados). */
const coexistenceConfigSchema = z.object({
  configId: z
    .string()
    .trim()
    .regex(EMBEDDED_SIGNUP_CONFIG_ID_PATTERN, 'O ID da configuração deve ter só números, de 5 a 30 dígitos.'),
})

/**
 * POST /api/whatsapp/coexistence/config
 *
 * Grava o ID da configuração do Embedded Signup (`metaEmbeddedSignupConfigId`) em `settings`.
 * O `settingsDb.set` invalida o cache Redis `settings:metaEmbeddedSignupConfigId`.
 * O ID é público (vai para o navegador no FB.login); não é segredo.
 */
export async function POST(request: NextRequest) {
  const auth = await requireSessionOrApiKey(request)
  if (auth) return auth

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: 'Supabase não configurado. Complete o setup antes de salvar.' },
      { status: 400, headers: NO_STORE }
    )
  }

  const body = await request.json().catch(() => null)
  const parsed = coexistenceConfigSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? 'ID da configuração inválido.',
        details: parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
      },
      { status: 400, headers: NO_STORE }
    )
  }

  try {
    await settingsDb.set(META_EMBEDDED_SIGNUP_CONFIG_KEY, parsed.data.configId)
    return NextResponse.json({ success: true, configId: parsed.data.configId }, { headers: NO_STORE })
  } catch (error) {
    console.error('[coexistence] Falha ao gravar o ID da configuração:', error instanceof Error ? error.name : 'erro')
    return NextResponse.json(
      { error: 'Não foi possível salvar o ID da configuração.' },
      { status: 500, headers: NO_STORE }
    )
  }
}

/**
 * DELETE /api/whatsapp/coexistence/config
 *
 * Limpa o ID da configuração (grava vazio, como as demais chaves de settings).
 * Sem ele, o botão "Conectar com o app WhatsApp Business" volta a ficar desabilitado.
 */
export async function DELETE(request: NextRequest) {
  const auth = await requireSessionOrApiKey(request)
  if (auth) return auth

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: 'Supabase não configurado. Complete o setup antes de remover.' },
      { status: 400, headers: NO_STORE }
    )
  }

  try {
    await settingsDb.set(META_EMBEDDED_SIGNUP_CONFIG_KEY, '')
    return NextResponse.json({ success: true, configId: null }, { headers: NO_STORE })
  } catch (error) {
    console.error('[coexistence] Falha ao limpar o ID da configuração:', error instanceof Error ? error.name : 'erro')
    return NextResponse.json(
      { error: 'Não foi possível remover o ID da configuração.' },
      { status: 500, headers: NO_STORE }
    )
  }
}
