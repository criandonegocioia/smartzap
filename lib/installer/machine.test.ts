import { describe, expect, it } from 'vitest';
import { installReducer } from '@/lib/installer/machine';
import type { InstallData, InstallState } from '@/lib/installer/types';

const SAMPLE_DATA: InstallData = {
  name: 'David',
  email: 'david@example.com',
  password: 'Password123!',
  vercelToken: 'vercel_tok_test_value',
  supabasePat: 'sbp_test_dummy_value',
  qstashToken: 'eyJ_old_qstash_token_value_1234567890',
  redisRestUrl: 'https://my-redis.upstash.io',
  redisRestToken: 'redis_test_dummy_value',
};

describe('installReducer GO_TO_STEP', () => {
  it('limpa qstashToken ao voltar para o passo 4 a partir da fase error, preservando os demais dados', () => {
    const errorState: InstallState = {
      phase: 'error',
      data: SAMPLE_DATA,
      returnToStep: 4,
      error: 'Erro ao validar token QStash',
      errorType: 'qstash_token',
    };

    const next = installReducer(errorState, { type: 'GO_TO_STEP', step: 4 });
    expect(next.phase).toBe('collecting');
    if (next.phase === 'collecting') {
      expect(next.step).toBe(4);
      expect(next.data.qstashToken).toBe('');
      expect(next.data.name).toBe(SAMPLE_DATA.name);
      expect(next.data.email).toBe(SAMPLE_DATA.email);
      expect(next.data.vercelToken).toBe(SAMPLE_DATA.vercelToken);
      expect(next.data.supabasePat).toBe(SAMPLE_DATA.supabasePat);
      expect(next.data.redisRestUrl).toBe(SAMPLE_DATA.redisRestUrl);
      expect(next.data.redisRestToken).toBe(SAMPLE_DATA.redisRestToken);
    }
  });

  it('preserva qstashToken ao navegar normalmente na fase collecting', () => {
    const collectingState: InstallState = {
      phase: 'collecting',
      step: 5,
      data: SAMPLE_DATA,
      direction: 1,
    };

    const next = installReducer(collectingState, { type: 'GO_TO_STEP', step: 4 });
    expect(next.phase).toBe('collecting');
    if (next.phase === 'collecting') {
      expect(next.step).toBe(4);
      expect(next.data.qstashToken).toBe(SAMPLE_DATA.qstashToken);
    }
  });
});
