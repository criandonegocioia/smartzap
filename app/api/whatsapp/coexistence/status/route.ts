import { NextRequest, NextResponse } from 'next/server'
import { requireSessionOrApiKey } from '@/lib/request-auth'
import { isSupabaseConfigured } from '@/lib/supabase'
import { settingsDb } from '@/lib/supabase-db'
import { getMetaAppId } from '@/lib/meta-app-credentials'
import { getMetaGraphVersion } from '@/lib/whatsapp-meta-client'
import { COEXISTENCE_SETTINGS_KEYS } from '@/lib/whatsapp/coexistence/onboard'
import {
  COEXISTENCE_HISTORY_STATUS_KEY,
  META_EMBEDDED_SIGNUP_CONFIG_KEY,
  computeCoexistenceStatus,
  type CoexistenceStatusPayload,
} from '@/lib/whatsapp/coexistence/status'

export const dynamic = 'force-dynamic'
export const revalidate = 0

const NO_STORE = { 'Cache-Control': 'private, no-store, no-cache, must-revalidate, max-age=0' }

async function readSetting(key: string): Promise<string> {
  return String((await settingsDb.get(key)) ?? '').trim()
}

/**
 * GET /api/whatsapp/coexistence/status
 *
 * Estado da coexistência para a tela Configurações > WhatsApp.
 * Devolve só dados públicos: App ID da Meta, ID da configuração do Embedded Signup,
 * datas e request_ids. Token, app secret e código OAuth nunca saem daqui.
 */
export async function GET(request: NextRequest) {
  const auth = await requireSessionOrApiKey(request)
  if (auth) return auth

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: 'Supabase não configurado. Complete o setup antes de conectar.' },
      { status: 400, headers: NO_STORE }
    )
  }

  try {
    const keys = COEXISTENCE_SETTINGS_KEYS
    const [status, onboardedAt, syncRequestedAt, contactsRequestId, historyRequestId, historyStatus, configId, appId] =
      await Promise.all([
        readSetting(keys.status),
        readSetting(keys.onboardedAt),
        readSetting(keys.syncRequestedAt),
        readSetting(keys.contactsSyncRequestId),
        readSetting(keys.historySyncRequestId),
        readSetting(COEXISTENCE_HISTORY_STATUS_KEY),
        readSetting(META_EMBEDDED_SIGNUP_CONFIG_KEY),
        getMetaAppId(),
      ])

    const payload: CoexistenceStatusPayload = {
      ...computeCoexistenceStatus({
        status,
        onboardedAt,
        syncRequestedAt,
        contactsRequestId,
        historyRequestId,
        historyStatus,
      }),
      appId: appId || null,
      configId: configId || null,
      graphVersion: getMetaGraphVersion(),
    }

    return NextResponse.json(payload, { headers: NO_STORE })
  } catch (error) {
    console.error('[coexistence] Falha ao ler o status:', error instanceof Error ? error.name : 'erro')
    return NextResponse.json(
      { error: 'Não foi possível ler o status da coexistência.' },
      { status: 500, headers: NO_STORE }
    )
  }
}
