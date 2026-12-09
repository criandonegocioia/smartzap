'use client'

import React, { useEffect, useId, useState } from 'react'
import { Check, Clock, Eye, EyeOff, Loader2, Pencil, RefreshCw, Save, Smartphone } from 'lucide-react'
import { SectionHeader } from '@/components/ui/section-header'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  EMBEDDED_SIGNUP_CONFIG_ID_PATTERN,
  META_APP_ID_PATTERN,
  META_APP_SECRET_PATTERN,
  type CoexistenceState,
} from '@/lib/whatsapp/coexistence/status'
import { COEXISTENCE_SECTION_ID } from '@/components/features/onboarding/onboardingVisibility'

/** Estados da tela: os do servidor mais "conectando" (janela da Meta aberta). */
export type CoexistenceViewState = CoexistenceState | 'connecting'

export interface CoexistenceSectionProps {
  state: CoexistenceViewState
  isLoading?: boolean
  loadError?: string | null
  /** Sem `metaEmbeddedSignupConfigId` em settings: botão desabilitado. */
  configMissing: boolean
  /** ID da configuração do Embedded Signup gravado em settings (público). */
  configId?: string | null
  isSavingConfig?: boolean
  /** Grava o ID da configuração. Sem esta prop, o campo não aparece. Rejeita em caso de erro. */
  onSaveConfig?: (configId: string) => Promise<void> | void
  /** Sem `metaAppId` em settings: botão desabilitado. */
  appIdMissing?: boolean
  /** App ID da Meta gravado em settings (público; o secret nunca chega à tela). */
  metaAppId?: string | null
  isSavingMetaApp?: boolean
  /** Grava App ID e App Secret da Meta. Sem esta prop, os campos não aparecem. Rejeita em caso de erro. */
  onSaveMetaApp?: (data: MetaAppFormValues) => Promise<void> | void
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

interface ConfigIdFieldProps {
  configId?: string | null
  isSaving?: boolean
  onSave: (configId: string) => Promise<void> | void
}

/** Campo do ID da configuração do Embedded Signup: grava sem SQL e mostra o valor atual. */
function ConfigIdField({ configId, isSaving, onSave }: ConfigIdFieldProps) {
  const inputId = useId()
  const [isEditing, setIsEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)

  const startEditing = () => {
    setDraft(configId ?? '')
    setValidationError(null)
    setIsEditing(true)
  }

  const cancelEditing = () => {
    setValidationError(null)
    setIsEditing(false)
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const value = draft.trim()
    if (!EMBEDDED_SIGNUP_CONFIG_ID_PATTERN.test(value)) {
      setValidationError('Use só números, de 5 a 30 dígitos.')
      return
    }
    setValidationError(null)
    try {
      await onSave(value)
      setIsEditing(false)
    } catch {
      // O controller já mostra o erro (toast); o campo continua aberto para corrigir.
    }
  }

  if (configId && !isEditing) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm" data-testid="coexistence-config-id">
        <div className="flex flex-col gap-1">
          <span className="text-xs text-[var(--ds-text-muted)]">ID da configuração do Embedded Signup</span>
          <span className="font-mono text-[var(--ds-text-primary)]">{configId}</span>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={startEditing}>
          <Pencil className="h-4 w-4" aria-hidden="true" />
          Alterar
        </Button>
      </div>
    )
  }

  return (
    <form className="flex flex-col gap-2" onSubmit={handleSubmit} noValidate>
      <Label htmlFor={inputId}>ID da configuração do Embedded Signup</Label>
      <div className="flex flex-wrap gap-2">
        <Input
          id={inputId}
          inputMode="numeric"
          autoComplete="off"
          placeholder="Ex.: 1234567890123456"
          className="max-w-xs"
          value={draft}
          aria-invalid={validationError ? true : undefined}
          onChange={(event) => setDraft(event.target.value)}
          disabled={isSaving}
        />
        <Button type="submit" disabled={isSaving || !draft.trim()}>
          {isSaving ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Save className="h-4 w-4" aria-hidden="true" />
          )}
          Salvar
        </Button>
        {configId && (
          <Button type="button" variant="outline" onClick={cancelEditing} disabled={isSaving}>
            Cancelar
          </Button>
        )}
      </div>
      {validationError && (
        <p className="text-xs text-red-400" role="alert">
          {validationError}
        </p>
      )}
      <p className="text-xs text-[var(--ds-text-muted)]">
        Onde achar: painel da Meta &gt; seu app &gt; Login do Facebook para Empresas &gt; Configurações (crie uma com
        a variação &apos;Cadastro incorporado do WhatsApp&apos; e token sem expiração) e copie a Identificação da
        configuração.
      </p>
    </form>
  )
}

export interface MetaAppFormValues {
  appId: string
  /** Vazio só ao alterar um App ID já gravado: a rota mantém o secret atual. */
  appSecret: string
}

interface MetaAppFieldProps {
  appId?: string | null
  isSaving?: boolean
  onSave: (data: MetaAppFormValues) => Promise<void> | void
}

/**
 * App ID e App Secret da Meta direto na seção: quem usa a coexistência ainda não tem
 * Phone Number ID, WABA ID e token (vêm do Embedded Signup), então não dá para usar o
 * formulário "Configuração da API". O secret nunca é exibido nem logado.
 */
function MetaAppField({ appId, isSaving, onSave }: MetaAppFieldProps) {
  const appIdInputId = useId()
  const secretInputId = useId()
  const [isEditing, setIsEditing] = useState(false)
  const [appIdDraft, setAppIdDraft] = useState('')
  const [secretDraft, setSecretDraft] = useState('')
  const [showSecret, setShowSecret] = useState(false)
  const [validationError, setValidationError] = useState<string | null>(null)

  const startEditing = () => {
    setAppIdDraft(appId ?? '')
    setSecretDraft('')
    setShowSecret(false)
    setValidationError(null)
    setIsEditing(true)
  }

  const cancelEditing = () => {
    setSecretDraft('')
    setValidationError(null)
    setIsEditing(false)
  }

  // Ao alterar um App ID já gravado, o secret em branco mantém o atual (a rota só grava se vier preenchido).
  const secretRequired = !appId

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextAppId = appIdDraft.trim()
    const nextSecret = secretDraft.trim()
    if (!META_APP_ID_PATTERN.test(nextAppId)) {
      setValidationError('App ID: use só números, de 5 a 30 dígitos.')
      return
    }
    if (secretRequired && !nextSecret) {
      setValidationError('Informe a Chave Secreta do Aplicativo (App Secret).')
      return
    }
    if (nextSecret && !META_APP_SECRET_PATTERN.test(nextSecret)) {
      setValidationError('Chave Secreta: use de 16 a 64 caracteres hexadecimais (0-9 e a-f).')
      return
    }
    setValidationError(null)
    try {
      await onSave({ appId: nextAppId, appSecret: nextSecret })
      setSecretDraft('')
      setShowSecret(false)
      setIsEditing(false)
    } catch {
      // O controller já mostra o erro (toast); os campos continuam abertos para corrigir.
    }
  }

  if (appId && !isEditing) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm" data-testid="coexistence-meta-app">
        <div className="flex flex-col gap-1">
          <span className="text-xs text-[var(--ds-text-muted)]">Aplicativo da Meta</span>
          <span className="font-mono text-[var(--ds-text-primary)]">App ID: {appId}</span>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={startEditing}>
          <Pencil className="h-4 w-4" aria-hidden="true" />
          Alterar
        </Button>
      </div>
    )
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={handleSubmit} noValidate data-testid="coexistence-meta-app-form">
      <div className="flex flex-col gap-2">
        <Label htmlFor={appIdInputId}>ID do Aplicativo (Meta App ID)</Label>
        <Input
          id={appIdInputId}
          inputMode="numeric"
          autoComplete="off"
          placeholder="Ex.: 1234567890123456"
          className="max-w-xs"
          value={appIdDraft}
          aria-invalid={validationError?.startsWith('App ID') ? true : undefined}
          onChange={(event) => setAppIdDraft(event.target.value)}
          disabled={isSaving}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={secretInputId}>Chave Secreta do Aplicativo (App Secret)</Label>
        <div className="flex max-w-xs gap-2">
          <Input
            id={secretInputId}
            type={showSecret ? 'text' : 'password'}
            autoComplete="off"
            spellCheck={false}
            placeholder={secretRequired ? '' : 'Em branco mantém a chave atual'}
            value={secretDraft}
            aria-invalid={validationError && !validationError.startsWith('App ID') ? true : undefined}
            onChange={(event) => setSecretDraft(event.target.value)}
            disabled={isSaving}
          />
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => setShowSecret((value) => !value)}
            aria-label={showSecret ? 'Ocultar chave secreta' : 'Mostrar chave secreta'}
            aria-pressed={showSecret}
            disabled={isSaving}
          >
            {showSecret ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={isSaving || !appIdDraft.trim()}>
          {isSaving ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Save className="h-4 w-4" aria-hidden="true" />
          )}
          Salvar
        </Button>
        {appId && (
          <Button type="button" variant="outline" onClick={cancelEditing} disabled={isSaving}>
            Cancelar
          </Button>
        )}
      </div>
      {validationError && (
        <p className="text-xs text-red-400" role="alert">
          {validationError}
        </p>
      )}
      <p className="text-xs text-[var(--ds-text-muted)]">
        Onde achar: painel da Meta (developers.facebook.com) &gt; seu app &gt; Configurações do app &gt; Básico. Copie o
        ID do Aplicativo e a Chave Secreta do Aplicativo (clique em Mostrar). Não precisa dos dados do número: eles vêm
        da conexão com o app WhatsApp Business.
      </p>
    </form>
  )
}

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
  configId,
  isSavingConfig,
  onSaveConfig,
  appIdMissing,
  metaAppId,
  isSavingMetaApp,
  onSaveMetaApp,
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
  // Vindo do assistente inicial (/settings#coexistencia): a seção monta depois do
  // carregamento das configurações, então o hash sozinho não rola até ela.
  useEffect(() => {
    if (typeof window === 'undefined') return
    if (window.location.hash !== `#${COEXISTENCE_SECTION_ID}`) return
    document.getElementById(COEXISTENCE_SECTION_ID)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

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
          {onSaveMetaApp
            ? 'Preencha o ID do Aplicativo e a Chave Secreta da Meta nesta seção e clique em Salvar.'
            : 'Falta o ID do Aplicativo da Meta (Meta App ID).'}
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

  // Os campos somem enquanto a janela da Meta está aberta e enquanto o status carrega.
  const showSetupFields = state !== 'connecting' && !isLoading
  const configBlock =
    onSaveConfig && showSetupFields ? (
      <ConfigIdField configId={configId} isSaving={isSavingConfig} onSave={onSaveConfig} />
    ) : null
  const metaAppBlock =
    onSaveMetaApp && showSetupFields ? (
      <MetaAppField appId={metaAppId} isSaving={isSavingMetaApp} onSave={onSaveMetaApp} />
    ) : null
  const metaAppPending = !metaAppId

  return (
    <section
      id={COEXISTENCE_SECTION_ID}
      className="glass-panel rounded-2xl p-8 scroll-mt-6"
      data-testid="coexistence-section"
      data-state={state}
    >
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

      {/* O que falta configurar vem antes do botão; o que já está gravado fica no rodapé com "Alterar". */}
      {metaAppBlock && metaAppPending && <div className="mb-6">{metaAppBlock}</div>}
      {configBlock && configMissing && <div className="mb-6">{configBlock}</div>}

      {body}

      {((metaAppBlock && !metaAppPending) || (configBlock && !configMissing)) && (
        <div className="mt-6 pt-4 border-t border-[var(--ds-border-default)] flex flex-col gap-4">
          {metaAppBlock && !metaAppPending && metaAppBlock}
          {configBlock && !configMissing && configBlock}
        </div>
      )}
    </section>
  )
}
