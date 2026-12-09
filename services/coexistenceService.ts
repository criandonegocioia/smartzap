import { api } from '@/lib/api'
import type { CoexistenceStatusPayload } from '@/lib/whatsapp/coexistence/status'

export type { CoexistenceStatusPayload } from '@/lib/whatsapp/coexistence/status'

export type CoexistenceOnboardInput = {
  code: string
  wabaId: string
  phoneNumberId: string
}

export type CoexistenceOnboardResponse = {
  success: true
  phoneNumberId: string
  wabaId: string
  onboardedAt: string
  sync:
    | { ok: true; contactsRequestId: string; historyRequestId: string; requestedAt: string }
    | { ok: false; error: string }
}

export type CoexistenceSyncResponse = {
  success: true
  contactsRequestId: string
  historyRequestId: string
  requestedAt: string
}

export type CoexistenceConfigResponse = {
  success: true
  configId: string | null
}

/** Cliente das rotas de coexistência (WhatsApp Business app + Cloud API). */
export const coexistenceService = {
  getStatus: () => api.get<CoexistenceStatusPayload>('/api/whatsapp/coexistence/status', { cache: 'no-store' }),

  onboard: (input: CoexistenceOnboardInput) =>
    api.post<CoexistenceOnboardResponse>('/api/whatsapp/coexistence/onboard', input),

  sync: () => api.post<CoexistenceSyncResponse>('/api/whatsapp/coexistence/sync'),

  /** Grava o ID da configuração do Embedded Signup (`metaEmbeddedSignupConfigId`). */
  saveConfigId: (configId: string) =>
    api.post<CoexistenceConfigResponse>('/api/whatsapp/coexistence/config', { configId }),

  /** Limpa o ID da configuração do Embedded Signup. */
  clearConfigId: () => api.del('/api/whatsapp/coexistence/config'),
}
