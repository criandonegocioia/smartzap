/** Resposta de sucesso padronizada para ferramentas MCP */
export function ok(data: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
  }
}

/** Resposta de erro padronizada para ferramentas MCP */
export function err(message: string) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify({ error: message }) }],
    isError: true as const,
  }
}

/** URL base pública do SmartZap para chamadas internas entre MCP tools e API routes */
export function getMcpBaseUrl(): string {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim()
  if (appUrl) return appUrl.replace(/\/+$/, '')

  const prodUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim()
  if (prodUrl) return `https://${prodUrl}`

  const vercelUrl = process.env.VERCEL_URL?.trim()
  if (vercelUrl) return `https://${vercelUrl}`

  return 'http://localhost:3000'
}

/**
 * Chave interna usada por MCP tools ao chamar endpoints REST do SmartZap.
 * Faz fallback entre SMARTZAP_ADMIN_KEY e SMARTZAP_API_KEY para funcionar
 * em instalações criadas pelo wizard (que criam apenas SMARTZAP_API_KEY).
 */
export function getInternalApiKey(preferAdmin = false): string {
  if (preferAdmin) {
    return process.env.SMARTZAP_ADMIN_KEY || process.env.SMARTZAP_API_KEY || ''
  }
  return process.env.SMARTZAP_API_KEY || process.env.SMARTZAP_ADMIN_KEY || ''
}
