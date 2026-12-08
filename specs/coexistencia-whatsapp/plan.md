# Plano — Coexistência WhatsApp (app Business + Cloud API)

Feito a partir de [spec.md](spec.md) e [regras.md](regras.md) (G1 e G2 aprovados em 2026-12-08).
Uma task = 1 PR no repo `criandonegocioia/smartzap`, com meta, verificação e teto no [backlog.json](backlog.json).

## Abordagem

Tudo fica no SmartZap. Não precisa de tabela nova: o estado da coexistência vai na `settings`, e as
mensagens importadas e os ecos usam a coluna `inbox_messages.payload` (`source = 'history' | 'business_app'`).
A única mudança de banco é um índice único em `inbox_messages.whatsapp_message_id`, para o histórico e os
ecos não entrarem em dobro. O webhook ganha um roteador por `change.field`: `messages` e `statuses`
continuam no caminho de hoje, e cada campo novo vai para um handler próprio em `lib/whatsapp/coexistence/`.
O onboarding é um botão em Configurações > WhatsApp que abre o Embedded Signup v4+ e manda o código para
uma rota nova, que troca o código pelo token no servidor.

## Pontos do código (conferidos com grep em 2026-12-08)

| Ponto | Onde | Uso no épico |
|---|---|---|
| Assinatura do webhook | `app/api/webhook/route.ts:101` (`verifyMetaWebhookSignature`), 401 em `:536-537` | T2: ler `metaAppSecret` do banco, fail-closed |
| Laço dos eventos | `app/api/webhook/route.ts:590` (`for (const change of changes)`), mensagens em `:942` | T2: roteador por `change.field` |
| Modo humano | `lib/inbox/inbox-db.ts:861` (`switchToHumanMode`) | T1: `0` = nunca expira |
| Conversa por telefone | `lib/inbox/inbox-db.ts:243` (`getOrCreateConversation`) | T6, T7 |
| Cache das configurações | `lib/supabase-db.ts:1773` (`settings:<chave>`, 60 s), apagado no `settingsDb.set` em `:1831-1832` | T4: gravar pelo `settingsDb.set` (já invalida o Redis) |
| Limitador da campanha | `app/api/campaign/workflow/route.ts:1193` (`createRateLimiter(state.targetMps)`) | T8: teto de 20 mps |
| Alertas | `app/api/webhook/route.ts:822` (`account_alerts` upsert) | T8: alerta de desconexão |
| Índice das mensagens | `supabase/migrations/00000000000000_init.sql:1502` (índice comum, não único) | T3 |

## Alternativas descartadas

| Alternativa | Por que não |
|---|---|
| Migrar o número pelo MCP da Meta (`whatsapp_biz_add_phone_number`) | Tira o número do app do celular. O David escolheu o modo misto. |
| Tabelas novas para histórico e ecos | `inbox_messages.payload` (jsonb) já guarda a origem. Menos SQL em produção. |
| Importar o histórico síncrono dentro do webhook | Um lote grande estoura o tempo da função na Vercel. Vai pela fila QStash em lotes (P-3 a). |
| Bloquear a janela de 24 h só pelo erro 131047 | O atendente só descobre depois de tentar. O aviso vem antes, calculado pela última mensagem recebida. |

## Impacto cruzado

| Repo | Arquivos / módulos | O que pode quebrar | Como verificar |
|---|---|---|---|
| smartzap | `app/api/webhook/route.ts` | fail-closed recusa eventos se o `metaAppSecret` do banco estiver errado (P-6) | teste da rota com assinatura válida e inválida; conferir o segredo antes do deploy (passo de implantação) |
| smartzap | `lib/inbox/inbox-db.ts`, `inbox-webhook.ts` | a correção do modo humano vale para todas as conversas | teste de `switchToHumanMode` com 0 e com N minutos |
| smartzap | `app/api/campaign/workflow/route.ts` | o teto de 20 mps pode deixar campanha mais lenta | teste do limitador com número em coexistência e sem |
| smartzap | Configurações > WhatsApp | o fluxo manual de token precisa seguir igual (CA-03) | teste do formulário atual |

Redis/Upstash: a T4 grava credenciais pelo `settingsDb.set`, que já apaga `settings:<chave>` no Redis do
SmartZap (`supabase-db.ts:1831-1832`). A T6 usa a fila QStash (Upstash) para os lotes do histórico, com
dedupe pelo índice único da T3. Não há Redis local de VPS neste projeto (só Vercel + Upstash).

## Ordem das tasks

1. T1 — Corrigir `switchToHumanMode`: 0 = nunca expira (depende de: nada)
2. T2 — Webhook fail-closed e roteador por `change.field` (depende de: nada)
3. T3 — Migração: índice único em `inbox_messages.whatsapp_message_id` (depende de: nada)
4. T4 — Embedded Signup no servidor: troca do código, `subscribed_apps`, `settings`, pedido de sync (depende de: nada)
5. T5 — Tela Configurações > WhatsApp com os 7 estados do protótipo (depende de: T4)
6. T6 — Importação do histórico em lotes e erro 2593109 (depende de: T2, T3)
7. T7 — Ecos do app, modo humano e contatos sincronizados (depende de: T1, T2, T3)
8. T8 — `PARTNER_REMOVED`, aviso de janela de 24 h e teto de 20 mps (depende de: T2)

T1, T2, T3 e T4 podem andar em paralelo (WIP máximo 3).

## Riscos

| Risco | Prob. | Impacto | Mitigação |
|---|---|---|---|
| App 1627226575279532 não é Tech Provider (P-1) | alta | o Embedded Signup não abre; não dá teste real | código e testes seguem com payloads de exemplo da doc; o teste real fica no passo de implantação, depois do David resolver com a Meta |
| `metaAppSecret` do banco errado ao ligar o fail-closed | média | webhook passa a recusar eventos | passo de implantação confere o segredo com um POST assinado antes do deploy; rollback = env `WEBHOOK_SIGNATURE_MODE=open` por 24 h |
| Duplicatas já existentes em `whatsapp_message_id` | baixa | a migração do índice único falha | consulta de duplicatas antes do SQL (passo de implantação) |
| Tipos de mensagem do histórico fora do CHECK (`sticker`, `reaction`, `location`) | média | insert recusado | mapear para `text` com o conteúdo descrito e o tipo original no `payload` |
| Formato real dos payloads `history` e `smb_*` diferente da doc | média | handler ignora o evento | handlers guardam o payload bruto no log e não quebram o webhook; ajustar após o primeiro onboarding |

## Implantação prevista

1. Merge dos 8 PRs (David).
2. SQL: conferir duplicatas e aplicar a migração do índice único no smartzap-v7 (David).
3. Conferir o `metaAppSecret` do banco com um POST assinado (David), depois deploy na Vercel (automático no merge).
4. Meta: Tech Provider/acesso avançado (P-1), configurar o webhook do app com os campos `history`,
   `smb_message_echoes`, `smb_app_state_sync` e `account_update`, publicar o app (David).
5. Onboarding real do +55 85 99450-0880 pelo botão (David no celular) e teste de aceite CA-02 a CA-19.
6. Comunicação: nenhuma externa; só o David opera.

Cada passo tem rollback no `implantacao[]` do backlog (F5).

## Sprints

Épico M (8 tasks): sem sprints.
