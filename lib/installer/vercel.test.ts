import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveCurrentVercelProject } from '@/lib/installer/vercel';

describe('resolveCurrentVercelProject', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...originalEnv };
    delete process.env.VERCEL_PROJECT_ID;
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.unstubAllGlobals();
  });

  it('seleciona smartzap-v2 por VERCEL_PROJECT_ID mesmo quando smartzap aparece primeiro', async () => {
    process.env.VERCEL_PROJECT_ID = 'prj_v2';

    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('/v2/teams')) {
        return new Response(
          JSON.stringify({ teams: [{ id: 'team_ai', name: 'Criando Negocios com AI' }] }),
          { status: 200 }
        );
      }
      if (url.includes('teamId=team_ai')) {
        return new Response(
          JSON.stringify({
            projects: [
              { id: 'prj_old', name: 'smartzap', accountId: 'team_ai', ownerId: 'user_1' },
              { id: 'prj_v2', name: 'smartzap-v2', accountId: 'team_ai', ownerId: 'user_1' },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ projects: [] }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const resolved = await resolveCurrentVercelProject({
      token: 'vercel_tok_123',
      domain: 'localhost:3000',
    });

    expect(resolved).toEqual({
      projectId: 'prj_v2',
      projectName: 'smartzap-v2',
      teamId: 'team_ai',
      framework: null,
      nodeVersion: null,
      totalProjects: 2,
    });
  });

  it('seleciona smartzap-v2 pelo domínio em team quando VERCEL_PROJECT_ID não está definido', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('/v2/teams')) {
        return new Response(
          JSON.stringify({ teams: [{ id: 'team_ai', name: 'Criando Negocios com AI' }] }),
          { status: 200 }
        );
      }
      if (url.includes('teamId=team_ai')) {
        return new Response(
          JSON.stringify({
            projects: [
              {
                id: 'prj_old',
                name: 'smartzap',
                targets: { production: { alias: ['smartzap-two.vercel.app'] } },
              },
              {
                id: 'prj_v2',
                name: 'smartzap-v2',
                framework: 'nextjs',
                nodeVersion: '24.x',
                targets: { production: { alias: ['smartzap-v2.vercel.app'] } },
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ projects: [] }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const resolved = await resolveCurrentVercelProject({
      token: 'vercel_tok_123',
      domain: 'smartzap-v2.vercel.app:443',
    });

    expect(resolved).toEqual({
      projectId: 'prj_v2',
      projectName: 'smartzap-v2',
      teamId: 'team_ai',
      framework: 'nextjs',
      nodeVersion: '24.x',
      totalProjects: 2,
    });
  });

  it('faz fallback para projeto contendo smartzap no localhost sem VERCEL_PROJECT_ID', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('/v2/teams')) {
        return new Response(JSON.stringify({ teams: [] }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          projects: [
            { id: 'prj_other', name: 'site' },
            { id: 'prj_sz', name: 'smartzap' },
          ],
        }),
        { status: 200 }
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const resolved = await resolveCurrentVercelProject({
      token: 'vercel_tok_123',
      domain: 'localhost:3000',
    });

    expect(resolved.projectId).toBe('prj_sz');
    expect(resolved.projectName).toBe('smartzap');
    expect(resolved.teamId).toBeUndefined();
  });

  it('propaga teamId corretamente quando o projeto vem da lista pessoal com accountId != ownerId', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('/v2/teams')) {
        return new Response(JSON.stringify({ teams: [] }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          projects: [
            {
              id: 'prj_team',
              name: 'smartzap-v2',
              accountId: 'team_xyz',
              ownerId: 'user_1',
            },
          ],
        }),
        { status: 200 }
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const resolved = await resolveCurrentVercelProject({
      token: 'vercel_tok_123',
      domain: 'smartzap-v2.vercel.app',
    });

    expect(resolved.teamId).toBe('team_xyz');
  });
});
