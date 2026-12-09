import { describe, it, expect } from 'vitest'
import { COEXISTENCE_MAX_MPS, resolveCampaignTargetMps } from './throughput'

describe('resolveCampaignTargetMps (CA-18)', () => {
  it('coexistência conectada: limita a 20 mps', () => {
    expect(COEXISTENCE_MAX_MPS).toBe(20)
    expect(resolveCampaignTargetMps(80, 'connected')).toBe(20)
    expect(resolveCampaignTargetMps(1000, 'connected')).toBe(20)
  })

  it('coexistência conectada: mantém alvo menor que 20', () => {
    expect(resolveCampaignTargetMps(5, 'connected')).toBe(5)
  })

  it('coexistência conectada sem alvo (turbo desligado): cria teto de 20', () => {
    expect(resolveCampaignTargetMps(null, 'connected')).toBe(20)
    expect(resolveCampaignTargetMps(undefined, 'connected')).toBe(20)
  })

  it('sem coexistência ou desconectado: taxa inalterada', () => {
    expect(resolveCampaignTargetMps(80, null)).toBe(80)
    expect(resolveCampaignTargetMps(80, 'disconnected')).toBe(80)
    expect(resolveCampaignTargetMps(null, null)).toBeNull()
    expect(resolveCampaignTargetMps(undefined, undefined)).toBeNull()
  })
})
