import React from 'react'
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CoexistenceSection, type CoexistenceSectionProps } from './CoexistenceSection'

function renderSection(overrides: Partial<CoexistenceSectionProps> = {}) {
  const props: CoexistenceSectionProps = {
    state: 'not_connected',
    configMissing: false,
    appIdMissing: false,
    canSync: false,
    onConnect: vi.fn(),
    onCancel: vi.fn(),
    onSync: vi.fn(),
    ...overrides,
  }
  render(<CoexistenceSection {...props} />)
  return props
}

afterEach(() => cleanup())

describe('CoexistenceSection', () => {
  it('(a) não conectado: mostra o botão e chama onConnect', () => {
    const props = renderSection()
    const button = screen.getByRole('button', { name: /Conectar com o app WhatsApp Business/ })
    expect(button).toBeEnabled()
    fireEvent.click(button)
    expect(props.onConnect).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: /Sincronizar agora/ })).toBeNull()
  })

  it('(a) sem ID de configuração do Embedded Signup: botão desabilitado com dica', () => {
    renderSection({ configMissing: true })
    expect(screen.getByRole('button', { name: /Conectar com o app WhatsApp Business/ })).toBeDisabled()
    expect(
      screen.getByText('Configure o ID de configuração do Embedded Signup no painel da Meta')
    ).toBeInTheDocument()
  })

  it('(a) CA-01: número fora do app Business mostra "Use o app WhatsApp Business"', () => {
    renderSection({ wrongNumber: true })
    expect(screen.getByText('Use o app WhatsApp Business')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Tentar de novo/ })).toBeInTheDocument()
  })

  it('(b) conectando: spinner, passos e cancelar', () => {
    const props = renderSection({ state: 'connecting' })
    expect(screen.getByText('Conectando na janela da Meta')).toBeInTheDocument()
    expect(screen.getByTestId('coexistence-section')).toHaveAttribute('data-state', 'connecting')
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(props.onCancel).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: /Conectar com o app/ })).toBeNull()
  })

  it('(c) sincronizando histórico (CA-04)', () => {
    renderSection({ state: 'syncing' })
    expect(screen.getByText('Sincronizando histórico')).toBeInTheDocument()
    expect(screen.getByText('Coexistência ativa')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Sincronizar agora/ })).toBeNull()
  })

  it('(d) conectado com histórico importado: sem botão de sync', () => {
    renderSection({ state: 'connected', canSync: false })
    expect(screen.getByText('Histórico importado')).toBeInTheDocument()
    expect(screen.getByText('Coexistência ativa')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Sincronizar agora/ })).toBeNull()
  })

  it('(d) conectado com canSync: mostra "Sincronizar agora" e chama onSync', () => {
    const props = renderSection({ state: 'connected', canSync: true, windowExpiresAt: '2026-12-09T12:00:00.000Z' })
    const button = screen.getByRole('button', { name: /Sincronizar agora/ })
    fireEvent.click(button)
    expect(props.onSync).toHaveBeenCalledTimes(1)
  })

  it('(e) histórico recusado pelo dono (CA-08)', () => {
    renderSection({ state: 'history_declined' })
    expect(screen.getByText('Histórico não compartilhado pelo dono')).toBeInTheDocument()
    expect(screen.getByText('Código da Meta: 2593109')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Sincronizar agora/ })).toBeNull()
  })

  it('(f) prazo de 24 h encerrado: sem botão de sync (CA-05)', () => {
    renderSection({ state: 'window_expired', canSync: false })
    expect(screen.getByText('Prazo de 24h da Meta encerrado')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Sincronizar agora/ })).toBeNull()
  })

  it('(g) desconectado: alerta vermelho e botão de reconectar', () => {
    const props = renderSection({ state: 'disconnected' })
    const title = screen.getByText('Número desconectado pelo app WhatsApp Business')
    expect(title.closest('[role="alert"]')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Reconectar com o app WhatsApp Business/ }))
    expect(props.onConnect).toHaveBeenCalledTimes(1)
  })

  it('mostra erro do fluxo quando houver', () => {
    renderSection({ errorMessage: 'A Meta não devolveu os dados do número. Tente conectar de novo.' })
    expect(screen.getByText('A Meta não devolveu os dados do número. Tente conectar de novo.')).toBeInTheDocument()
  })

  describe('ID da configuração do Embedded Signup (T9)', () => {
    const fieldLabel = 'ID da configuração do Embedded Signup'

    it('sem config: mostra o campo, o botão Salvar e onde achar o ID', () => {
      renderSection({ configMissing: true, configId: null, onSaveConfig: vi.fn() })
      expect(screen.getByLabelText(fieldLabel)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /Salvar/ })).toBeInTheDocument()
      expect(screen.getByText(/WhatsApp > Embedded Signup > Configurações/)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /Conectar com o app WhatsApp Business/ })).toBeDisabled()
    })

    it('salvar chama onSaveConfig com o ID sem espaços', async () => {
      const onSaveConfig = vi.fn().mockResolvedValue(undefined)
      renderSection({ configMissing: true, configId: null, onSaveConfig })
      fireEvent.change(screen.getByLabelText(fieldLabel), { target: { value: ' 1234567890123 ' } })
      fireEvent.click(screen.getByRole('button', { name: /Salvar/ }))
      await waitFor(() => expect(onSaveConfig).toHaveBeenCalledWith('1234567890123'))
    })

    it('ID inválido: não chama onSaveConfig e mostra o erro', () => {
      const onSaveConfig = vi.fn()
      renderSection({ configMissing: true, configId: null, onSaveConfig })
      fireEvent.change(screen.getByLabelText(fieldLabel), { target: { value: 'abc12' } })
      fireEvent.click(screen.getByRole('button', { name: /Salvar/ }))
      expect(onSaveConfig).not.toHaveBeenCalled()
      expect(screen.getByText('Use só números, de 5 a 30 dígitos.')).toBeInTheDocument()
    })

    it('com config: mostra o ID e "Alterar" abre o campo preenchido', () => {
      renderSection({ configMissing: false, configId: '987654321', onSaveConfig: vi.fn() })
      expect(screen.getByText('987654321')).toBeInTheDocument()
      expect(screen.queryByLabelText(fieldLabel)).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: /Alterar/ }))
      expect(screen.getByLabelText(fieldLabel)).toHaveValue('987654321')
      fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
      expect(screen.queryByLabelText(fieldLabel)).toBeNull()
    })

    it('sem onSaveConfig o campo não aparece', () => {
      renderSection({ configMissing: true })
      expect(screen.queryByLabelText(fieldLabel)).toBeNull()
    })
  })
})
