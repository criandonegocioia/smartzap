import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Mock do client admin do Supabase: from().update().eq() → { error: null }
const mockEq = vi.fn()
const mockUpdate = vi.fn()
const mockFrom = vi.fn()

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdmin: () => ({ from: mockFrom }),
}))

import { switchToHumanMode } from './inbox-db'

const NOW = new Date('2026-12-08T12:00:00.000Z').getTime()

describe('switchToHumanMode', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    mockEq.mockReset().mockResolvedValue({ error: null })
    mockUpdate.mockReset().mockReturnValue({ eq: mockEq })
    mockFrom.mockReset().mockReturnValue({ update: mockUpdate })
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('0 → human_mode_expires_at nulo (nunca expira)', async () => {
    await switchToHumanMode('conv-1', 0)

    expect(mockFrom).toHaveBeenCalledWith('inbox_conversations')
    expect(mockUpdate).toHaveBeenCalledWith({ mode: 'human', human_mode_expires_at: null })
    expect(mockEq).toHaveBeenCalledWith('id', 'conv-1')
  })

  it('sem argumento → human_mode_expires_at nulo (padrão nunca expira)', async () => {
    await switchToHumanMode('conv-2')

    expect(mockUpdate).toHaveBeenCalledWith({ mode: 'human', human_mode_expires_at: null })
  })

  it('30 minutos → expira em agora + 30min', async () => {
    await switchToHumanMode('conv-3', 30 * 60 * 1000)

    const payload = mockUpdate.mock.calls[0][0]
    expect(payload.mode).toBe('human')
    expect(payload.human_mode_expires_at).toBe(new Date(NOW + 30 * 60 * 1000).toISOString())
  })

  it('propaga erro do Supabase', async () => {
    mockEq.mockResolvedValue({ error: { message: 'boom' } })

    await expect(switchToHumanMode('conv-4')).rejects.toThrow('Failed to switch to human mode: boom')
  })
})
