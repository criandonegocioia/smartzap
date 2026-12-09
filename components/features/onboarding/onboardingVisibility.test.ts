import { describe, expect, it } from 'vitest'
import {
  COEXISTENCE_SETTINGS_HREF,
  isSettingsPath,
  shouldShowWhatsAppOnboarding,
} from './onboardingVisibility'

const base = { pathname: '/', needsSetup: false, isLoading: false, completed: false }

describe('shouldShowWhatsAppOnboarding', () => {
  it('mostra quando a infra está OK, o status carregou e o onboarding não está completo', () => {
    expect(shouldShowWhatsAppOnboarding(base)).toBe(true)
    expect(shouldShowWhatsAppOnboarding({ ...base, pathname: '/campaigns' })).toBe(true)
  })

  it('não aparece em /settings (onde fica a coexistência)', () => {
    expect(shouldShowWhatsAppOnboarding({ ...base, pathname: '/settings' })).toBe(false)
    expect(shouldShowWhatsAppOnboarding({ ...base, pathname: '/settings/' })).toBe(false)
  })

  it('continua aparecendo nas subpáginas de Configurações e em rotas parecidas', () => {
    expect(shouldShowWhatsAppOnboarding({ ...base, pathname: '/settings/ai' })).toBe(true)
    expect(shouldShowWhatsAppOnboarding({ ...base, pathname: '/settingsx' })).toBe(true)
  })

  it('não aparece quando falta setup, está carregando ou já está completo', () => {
    expect(shouldShowWhatsAppOnboarding({ ...base, needsSetup: true })).toBe(false)
    expect(shouldShowWhatsAppOnboarding({ ...base, isLoading: true })).toBe(false)
    expect(shouldShowWhatsAppOnboarding({ ...base, completed: true })).toBe(false)
  })

  it('pathname nulo (antes de hidratar) segue a regra padrão', () => {
    expect(shouldShowWhatsAppOnboarding({ ...base, pathname: null })).toBe(true)
  })
})

describe('isSettingsPath / COEXISTENCE_SETTINGS_HREF', () => {
  it('o destino da coexistência é a página de Configurações com a âncora da seção', () => {
    expect(COEXISTENCE_SETTINGS_HREF).toBe('/settings#coexistencia')
    expect(isSettingsPath(COEXISTENCE_SETTINGS_HREF.split('#')[0])).toBe(true)
  })
})
