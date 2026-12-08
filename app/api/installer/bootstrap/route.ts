import { NextRequest, NextResponse } from 'next/server';
import { resolveCurrentVercelProject } from '@/lib/installer/vercel';

/**
 * POST /api/installer/bootstrap
 *
 * Valida token Vercel e descobre o projeto atual (conta pessoal ou teams)
 * por VERCEL_PROJECT_ID / domínio da requisição.
 * Usado no step 2 do wizard de instalação.
 */
export async function POST(req: NextRequest) {
  try {
    const { token, domain } = await req.json();

    if (!token || typeof token !== 'string') {
      return NextResponse.json(
        { error: 'Token é obrigatório' },
        { status: 400 }
      );
    }

    const requestDomain =
      (typeof domain === 'string' && domain.trim()) ||
      req.headers.get('x-forwarded-host') ||
      req.headers.get('host') ||
      undefined;

    try {
      const resolved = await resolveCurrentVercelProject({
        token,
        domain: requestDomain,
      });

      return NextResponse.json({
        success: true,
        project: {
          id: resolved.projectId,
          name: resolved.projectName,
          teamId: resolved.teamId ?? null,
          framework: resolved.framework ?? null,
          nodeVersion: resolved.nodeVersion ?? null,
        },
        totalProjects: resolved.totalProjects,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Erro ao validar token';

      if (message.includes('Nenhum projeto encontrado')) {
        return NextResponse.json({
          success: true,
          project: null,
          totalProjects: 0,
          message: 'Token válido, mas nenhum projeto encontrado',
        });
      }

      const isAuthError =
        /inválido|expired|expirado|permissão|authorized|escopo/i.test(message);

      return NextResponse.json(
        { error: message },
        { status: isAuthError ? 401 : 400 }
      );
    }
  } catch (error) {
    console.error('[installer/bootstrap] Erro:', error);
    return NextResponse.json(
      { error: 'Erro interno ao validar token' },
      { status: 500 }
    );
  }
}
