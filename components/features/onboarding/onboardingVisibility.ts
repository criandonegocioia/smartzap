/**
 * Regras de visibilidade do assistente inicial do WhatsApp (OnboardingModal).
 *
 * Funções puras para o DashboardShell e o WelcomeStep, testáveis sem renderizar o shell.
 */

/** Página de Configurações (onde fica a seção de coexistência). */
export const SETTINGS_PATH = '/settings';

/** Âncora da seção "Conectar com o app WhatsApp Business" (CoexistenceSection). */
export const COEXISTENCE_SECTION_ID = 'coexistencia';

/** Destino do caminho "Já uso o app WhatsApp Business no celular". */
export const COEXISTENCE_SETTINGS_HREF = `${SETTINGS_PATH}#${COEXISTENCE_SECTION_ID}`;

/** Verdadeiro na página de Configurações (`/settings`, com ou sem barra final). */
export function isSettingsPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return normalized === SETTINGS_PATH;
}

export interface WhatsAppOnboardingVisibilityInput {
  pathname: string | null | undefined;
  needsSetup: boolean;
  isLoading: boolean;
  completed: boolean;
}

/**
 * O modal do assistente aparece quando a infra está OK, o status do banco já carregou
 * e o onboarding não está completo. Na página de Configurações ele não aparece: é lá
 * que o admin conecta pela coexistência (Embedded Signup), sem Phone Number ID/token.
 */
export function shouldShowWhatsAppOnboarding({
  pathname,
  needsSetup,
  isLoading,
  completed,
}: WhatsAppOnboardingVisibilityInput): boolean {
  if (needsSetup || isLoading || completed) return false;
  return !isSettingsPath(pathname);
}
