import React from 'react'
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WelcomeStep } from './WelcomeStep'

afterEach(() => cleanup())

function renderStep() {
  const onSelectPath = vi.fn()
  const onSelectCoexistence = vi.fn()
  render(<WelcomeStep onSelectPath={onSelectPath} onSelectCoexistence={onSelectCoexistence} />)
  return { onSelectPath, onSelectCoexistence }
}

describe('WelcomeStep', () => {
  it('mostra as duas opções: configurar do zero e coexistência', () => {
    renderStep()
    expect(screen.getByRole('button', { name: /Configurar do zero/ })).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /Já uso o app WhatsApp Business no celular/ })
    ).toBeInTheDocument()
    expect(screen.getByText(/o número continua no celular/)).toBeInTheDocument()
  })

  it('"Configurar do zero" segue o caminho guiado', () => {
    const { onSelectPath, onSelectCoexistence } = renderStep()
    fireEvent.click(screen.getByRole('button', { name: /Configurar do zero/ }))
    expect(onSelectPath).toHaveBeenCalledWith('guided')
    expect(onSelectCoexistence).not.toHaveBeenCalled()
  })

  it('a opção de coexistência chama onSelectCoexistence e não inicia o caminho guiado', () => {
    const { onSelectPath, onSelectCoexistence } = renderStep()
    fireEvent.click(screen.getByRole('button', { name: /Já uso o app WhatsApp Business no celular/ }))
    expect(onSelectCoexistence).toHaveBeenCalledTimes(1)
    expect(onSelectPath).not.toHaveBeenCalled()
  })
})
