'use client'

import React from 'react'
import { Check, Clock, Loader2, RefreshCw, Smartphone } from 'lucide-react'
import { SectionHeader } from '@/components/ui/section-header'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import type { CoexistenceState } from '@/lib/whatsapp/coexistence/status'

/** Estados da tela: os do servidor mais "conectando" (janela da Meta aberta). */
export type CoexistenceViewState = CoexistenceState | 'connecting'

export interface CoexistenceSectionProps {
  state: CoexistenceViewState
  isLoading?: boolean
  loadError?: string | null
  /** Sem `metaEmbeddedSignupConfigId` em settings: botão desabilitado. */
  configMissing: boolean
  /** Sem `metaAppId` em settings: botão desabilitado. */
  appIdMissing?: boolean
  canSync: boolean
  isSyncing?: boolean
  onboardedAt?: string | null
  windowExpiresAt?: string | null
  /** Erro do Embedded Signup ou do onboarding (mensagem pt-BR). */
  errorMessage?: string | null
  /** CA-01: o fluxo terminou com número fora do app WhatsApp Business. */
  wrongNumber?: boolean
  onConnect: () => void
  onCancel?: () => void
  onSync: () => void
}

function formatDateTime(iso?: string | null): string | null {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return date.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

const CHECKLIST = [
  { ok: true, text: 'O número está no app WhatsApp Business (não no WhatsApp comum).' },
  { ok: true, text: 'O celular com o app está à mão: a Meta mostra um QR code para confirmar.' },
  { ok: true, text: 'O app está atualizado e foi usado nos últimos 7 dias.' },
  { ok: false, text: 'O histórico (até 6 meses, sem grupos) só pode ser compartilhado uma vez, em até 24 h.' },
]

const CONNECT_STEPS = [
  'Entre com a conta do Facebook do dono do negócio.',
  'Escolha “Conectar o app WhatsApp Business existente”.',
  'No celular, leia o QR code e aceite compartilhar contatos e histórico.',
]

function ActiveBadge() {
  return (
    <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-900 text-emerald-50">
      Coexistência ativa
    </span>
  )
}

function OperatingNote() {
  return (
    <p className="text-sm text-[var(--ds-text-secondary)]">
      Mensagens novas, a IA e as campanhas funcionam normalmente.
    </p>
  )
}

export function CoexistenceSection({
  state,
  isLoading,
  loadError,
  configMissing,
  appIdMissing,
  canSync,
  isSyncing,
  onboardedAt,
  windowExpiresAt,
  errorMessage,
  wrongNumber,
  onConnect,
  onCancel,
  onSync,
}: CoexistenceSectionProps) {
  const connectDisabled = Boolean(isLoading || configMissing || appIdMissing)
  const deadline = formatDateTime(windowExpiresAt)
  const onboardedLabel = formatDateTime(onboardedAt)

  const connectButton = (label: string) => (
    <div className="flex flex-col gap-2">
      <div>
        <Button type="button" onClick={onConnect} disabled={connectDisabled}>
          <Smartphone className="h-4 w-4" aria-hidden="true" />
          {label}
        </Button>
      </div>
      {configMissing && !isLoading && (
        <p className="text-xs text-[var(--ds-text-muted)]">
          Configure o ID de configuração do Embedded Signup no painel da Meta
        </p>
      )}
      {!configMissing && appIdMissing && !isLoading && (
        <p className="text-xs text-[var(--ds-text-muted)]">
          Preencha o App ID da Meta (Meta App) no formulário de credenciais abaixo.
        </p>
      )}
    </div>
  )

  const syncBlock = canSync ? (
    <div className="flex flex-col gap-3">
      <Alert variant="warning">
        <AlertTitle>O histórico ainda não foi sincronizado</AlertTitle>
        <AlertDescription>
          A Meta permite pedir contatos e histórico uma única vez{deadline ? `, até ${deadline}` : ' em até 24 h'}.
        </AlertDescription>
      </Alert>
      <div>
        <Button type="button" onClick={onSync} disabled={isSyncing}>
          {isSyncing ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          )}
          Sincronizar agora
        </Button>
      </div>
    </div>
  ) : null

  let body: React.ReactNode
  switch (state) {
    case 'connecting':
      body = (
        <div className="flex flex-col gap-5">
          <div className="flex items-center gap-3">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-400" aria-hidden="true" />
            <div className="flex flex-col gap-1">
              <h3 className="text-base font-semibold text-[var(--ds-text-primary)]">Conectando na janela da Meta</h3>
              <p className="text-sm text-[var(--ds-text-secondary)]">
                Siga os passos na janela que abriu. Não feche esta página.
              </p>
            </div>
          </div>
          <ol className="flex flex-col gap-3">
            {CONNECT_STEPS.map((step, index) => (
              <li key={step} className="flex items-center gap-3 text-sm text-[var(--ds-text-primary)]">
                <span className="w-6 h-6 rounded-full bg-emerald-900 text-emerald-50 flex items-center justify-center text-xs font-semibold">
                  {index + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
          {onCancel && (
            <div>
              <Button type="button" variant="outline" onClick={onCancel}>
                Cancelar
              </Button>
            </div>
          )}
        </div>
      )
      break

    case 'syncing':
      body = (
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Loader2 className="h-5 w-5 animate-spin text-emerald-400" aria-hidden="true" />
              <h3 className="text-base font-semibold text-[var(--ds-text-primary)]">Sincronizando histórico</h3>
            </div>
            <ActiveBadge />
          </div>
          <p className="text-sm text-[var(--ds-text-secondary)]">
            O número já está conectado. As conversas antigas chegam aos poucos e aparecem no Inbox com a etiqueta
            “Histórico”.
          </p>
          <p className="text-sm text-[var(--ds-text-secondary)] rounded-lg border border-[var(--ds-border-default)] px-3 py-2">
            A Meta envia o histórico uma vez só, em até 24 h. Conversas de grupo não vêm.
          </p>
        </div>
      )
      break

    case 'connected':
      body = (
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <h3 className="text-base font-semibold text-[var(--ds-text-primary)]">
                Conectado em modo misto (app + SmartZap)
              </h3>
              {onboardedLabel && (
                <span className="text-xs text-[var(--ds-text-muted)]">Conectado em {onboardedLabel}</span>
              )}
            </div>
            <ActiveBadge />
          </div>
          {canSync ? (
            syncBlock
          ) : (
            <div className="flex items-center gap-2 text-sm text-[var(--ds-text-primary)]">
              <Check className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              <span>Histórico importado</span>
            </div>
          )}
          <OperatingNote />
        </div>
      )
      break

    case 'history_declined':
      body = (
        <div className="flex flex-col gap-4">
          <div className="flex justify-end">
            <ActiveBadge />
          </div>
          <Alert variant="warning">
            <AlertTitle>Histórico não compartilhado pelo dono</AlertTitle>
            <AlertDescription>
              O número está conectado e funcionando. As conversas antigas ficam só no celular. A Meta não permite pedir
              de novo.
              <span className="block mt-1 text-xs opacity-80">Código da Meta: 2593109</span>
            </AlertDescription>
          </Alert>
          <OperatingNote />
        </div>
      )
      break

    case 'window_expired':
      body = (
        <div className="flex flex-col gap-4">
          <div className="flex justify-end">
            <ActiveBadge />
          </div>
          <Alert variant="warning" hideIcon>
            <div className="flex gap-3">
              <Clock className="h-5 w-5 flex-shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <AlertTitle>Prazo de 24h da Meta encerrado</AlertTitle>
                <AlertDescription>
                  O histórico não foi sincronizado dentro do prazo. As conversas antigas ficam só no celular.
                </AlertDescription>
              </div>
            </div>
          </Alert>
          <OperatingNote />
        </div>
      )
      break

    case 'disconnected':
      body = (
        <div className="flex flex-col gap-4">
          <Alert variant="error">
            <AlertTitle>Número desconectado pelo app WhatsApp Business</AlertTitle>
            <AlertDescription>
              O dono removeu o SmartZap pelo celular. As campanhas foram pausadas e a IA parou de responder. O número
              segue funcionando normalmente no app.
            </AlertDescription>
          </Alert>
          {connectButton('Reconectar com o app WhatsApp Business')}
        </div>
      )
      break

    case 'not_connected':
    default:
      body = (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold text-[var(--ds-text-primary)]">Antes de começar</span>
            <ul className="flex flex-col gap-2">
              {CHECKLIST.map((item) => (
                <li key={item.text} className="flex gap-2 items-start text-sm text-[var(--ds-text-secondary)]">
                  <span className={item.ok ? 'text-emerald-400' : 'text-amber-400'} aria-hidden="true">
                    {item.ok ? '✓' : '!'}
                  </span>
                  <span>{item.text}</span>
                </li>
              ))}
            </ul>
          </div>
          {wrongNumber && (
            <Alert variant="error">
              <AlertTitle>Use o app WhatsApp Business</AlertTitle>
              <AlertDescription>
                Este número não está no app WhatsApp Business. A conexão mista só funciona com o app WhatsApp Business.
                Migre o número no celular e tente de novo.
              </AlertDescription>
            </Alert>
          )}
          {connectButton(wrongNumber ? 'Tentar de novo' : 'Conectar com o app WhatsApp Business')}
        </div>
      )
  }

  return (
    <section className="glass-panel rounded-2xl p-8" data-testid="coexistence-section" data-state={state}>
      <SectionHeader
        title="Conectar com o app WhatsApp Business"
        description="Use o mesmo número no app WhatsApp Business e no SmartZap ao mesmo tempo. O número continua funcionando no celular."
        color={state === 'disconnected' ? 'error' : 'brand'}
        icon={Smartphone}
        className="mb-6"
      />

      {loadError && (
        <Alert variant="error" className="mb-4">
          <AlertDescription>Não foi possível carregar o status da coexistência: {loadError}</AlertDescription>
        </Alert>
      )}

      {errorMessage && state !== 'connecting' && (
        <Alert variant="error" className="mb-4">
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      )}

      {body}
    </section>
  )
}
