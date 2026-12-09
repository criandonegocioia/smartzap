'use client'

/**
 * useCoexistence — controller da seção "Conectar com o app WhatsApp Business".
 *
 * Busca o status (GET /api/whatsapp/coexistence/status), abre o Embedded Signup da Meta
 * (SDK carregado só no clique), junta o `code` do FB.login com os IDs da mensagem
 * `WA_EMBEDDED_SIGNUP` e envia tudo para POST /api/whatsapp/coexistence/onboard.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { coexistenceService } from '@/services/coexistenceService'
import { settingsService } from '@/services/settingsService'
import {
  launchCoexistenceSignup,
  loadFacebookSdk,
  parseEmbeddedSignupMessage,
  type EmbeddedSignupEvent,
} from '@/lib/whatsapp/coexistence/embedded-signup'
import type {
  CoexistenceSectionProps,
  MetaAppFormValues,
} from '@/components/features/settings/CoexistenceSection'

export const COEXISTENCE_STATUS_KEY = ['coexistenceStatus'] as const

/** Tempo máximo para a mensagem de sessão chegar depois do FB.login. */
const SESSION_EVENT_TIMEOUT_MS = 10_000
/** Enquanto o histórico chega, atualiza o status a cada 30 s. */
const SYNCING_REFETCH_MS = 30_000

export function useCoexistence() {
  const queryClient = useQueryClient()
  const [isConnecting, setIsConnecting] = useState(false)
  const [flowError, setFlowError] = useState<string | null>(null)
  const [wrongNumber, setWrongNumber] = useState(false)
  const listenerRef = useRef<((event: MessageEvent) => void) | null>(null)

  const statusQuery = useQuery({
    queryKey: COEXISTENCE_STATUS_KEY,
    queryFn: coexistenceService.getStatus,
    refetchInterval: (query) => (query.state.data?.state === 'syncing' ? SYNCING_REFETCH_MS : false),
  })

  const refreshAfterChange = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: COEXISTENCE_STATUS_KEY })
    // O onboarding grava phoneNumberId/businessAccountId/token: atualiza o card de status.
    void queryClient.invalidateQueries({ queryKey: ['allSettings'] })
  }, [queryClient])

  const onboardMutation = useMutation({
    mutationFn: coexistenceService.onboard,
    onSuccess: (result) => {
      refreshAfterChange()
      if (result.sync.ok) toast.success('Número conectado. Sincronizando histórico.')
      else toast.warning(`Número conectado, mas a sincronização falhou: ${result.sync.error}`)
    },
  })

  const syncMutation = useMutation({
    mutationFn: coexistenceService.sync,
    onSuccess: () => {
      refreshAfterChange()
      toast.success('Sincronização de contatos e histórico solicitada.')
    },
    onError: (error) => {
      refreshAfterChange()
      toast.error(error instanceof Error ? error.message : 'Falha ao pedir a sincronização.')
    },
  })

  const saveConfigMutation = useMutation({
    mutationFn: coexistenceService.saveConfigId,
    onSuccess: () => {
      // O status traz o configId: com ele, o botão "Conectar" habilita.
      void queryClient.invalidateQueries({ queryKey: COEXISTENCE_STATUS_KEY })
      toast.success('ID da configuração do Embedded Signup salvo.')
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : 'Falha ao salvar o ID da configuração.')
    },
  })

  const saveConfigId = useCallback(
    async (value: string) => {
      await saveConfigMutation.mutateAsync(value)
    },
    [saveConfigMutation]
  )

  const saveMetaAppMutation = useMutation({
    // POST /api/settings/meta-app (o mesmo do formulário "Configuração da API"). O secret não é logado.
    mutationFn: (data: MetaAppFormValues) => settingsService.saveMetaAppConfig(data),
    onSuccess: () => {
      // O status traz o appId: com ele, o botão "Conectar" habilita.
      void queryClient.invalidateQueries({ queryKey: COEXISTENCE_STATUS_KEY })
      void queryClient.invalidateQueries({ queryKey: ['allSettings'] })
      void queryClient.invalidateQueries({ queryKey: ['metaAppConfig'] })
      toast.success('App ID e Chave Secreta da Meta salvos.')
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : 'Falha ao salvar o App ID da Meta.')
    },
  })

  const saveMetaApp = useCallback(
    async (data: MetaAppFormValues) => {
      await saveMetaAppMutation.mutateAsync(data)
    },
    [saveMetaAppMutation]
  )

  const removeListener = useCallback(() => {
    if (listenerRef.current) {
      window.removeEventListener('message', listenerRef.current)
      listenerRef.current = null
    }
  }, [])

  useEffect(() => removeListener, [removeListener])

  const status = statusQuery.data
  const appId = status?.appId ?? null
  const configId = status?.configId ?? null
  const graphVersion = status?.graphVersion ?? ''

  const connect = useCallback(async () => {
    if (!appId || !configId) return
    setFlowError(null)
    setWrongNumber(false)
    setIsConnecting(true)

    removeListener()
    // A mensagem de sessão pode chegar antes ou depois do callback do FB.login.
    const sessionEvent = new Promise<EmbeddedSignupEvent>((resolve) => {
      const listener = (event: MessageEvent) => {
        const parsed = parseEmbeddedSignupMessage(event.origin, event.data)
        if (parsed) resolve(parsed)
      }
      listenerRef.current = listener
      window.addEventListener('message', listener)
    })

    try {
      const fb = await loadFacebookSdk(appId, graphVersion)
      const code = await launchCoexistenceSignup(fb, configId)
      const event = await Promise.race<EmbeddedSignupEvent | null>([
        sessionEvent,
        new Promise((resolve) => window.setTimeout(() => resolve(null), code ? SESSION_EVENT_TIMEOUT_MS : 500)),
      ])

      if (event?.kind === 'not_business_app') {
        // CA-01: nada é gravado; o admin precisa usar o app WhatsApp Business.
        setWrongNumber(true)
        return
      }
      if (event?.kind === 'error') {
        setFlowError(event.message)
        return
      }
      if (!code || event?.kind === 'cancel') {
        toast.info('Conexão cancelada.')
        return
      }
      if (!event || !event.wabaId || !event.phoneNumberId) {
        setFlowError('A Meta não devolveu os dados do número. Tente conectar de novo.')
        return
      }

      await onboardMutation.mutateAsync({ code, wabaId: event.wabaId, phoneNumberId: event.phoneNumberId })
    } catch (error) {
      setFlowError(error instanceof Error ? error.message : 'Falha ao conectar com a Meta.')
    } finally {
      removeListener()
      setIsConnecting(false)
    }
  }, [appId, configId, graphVersion, onboardMutation, removeListener])

  const cancel = useCallback(() => {
    removeListener()
    setIsConnecting(false)
  }, [removeListener])

  const sectionProps: CoexistenceSectionProps = {
    state: isConnecting || onboardMutation.isPending ? 'connecting' : (status?.state ?? 'not_connected'),
    isLoading: statusQuery.isLoading,
    loadError: statusQuery.error instanceof Error ? statusQuery.error.message : null,
    configMissing: !configId,
    configId,
    isSavingConfig: saveConfigMutation.isPending,
    onSaveConfig: saveConfigId,
    appIdMissing: !appId,
    metaAppId: appId,
    isSavingMetaApp: saveMetaAppMutation.isPending,
    onSaveMetaApp: saveMetaApp,
    canSync: Boolean(status?.canSync),
    isSyncing: syncMutation.isPending,
    onboardedAt: status?.onboardedAt ?? null,
    windowExpiresAt: status?.windowExpiresAt ?? null,
    errorMessage: flowError,
    wrongNumber,
    onConnect: () => void connect(),
    onCancel: cancel,
    onSync: () => syncMutation.mutate(),
  }

  return {
    status,
    sectionProps,
    connect,
    refetch: statusQuery.refetch,
  }
}
