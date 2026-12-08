# Spec — Coexistência WhatsApp (app Business + Cloud API)

- **Slug:** `coexistencia-whatsapp` · **Tamanho:** M · **Data:** 2026-12-08
- **Pedido do David (texto literal):** "a, vamos de misto via SDD" (reconfirmado em 2026-12-08: "seguimos com o misto")
- **Protótipo:** https://claude.ai/artifact/7VmffPSPrieD8m1Y1UxUpo · **Painel:** https://claude.ai/artifact/X5EMxg3jtTLNuGMCuCddb2
- **Regras:** [regras.md](regras.md) (G1 aprovado em 2026-12-08)
- **Plano:** [plan.md](plan.md) · **Backlog:** [backlog.json](backlog.json) (F2, G2 aprovado em 2026-12-08)

## Problema

O número +55 85 99450-0880 da Criando Negocio com IA está no **app WhatsApp Business** no celular
do dono. Para o SmartZap responder e disparar campanhas por esse número sem tirar o dono do app,
a Meta exige o modo coexistência. Hoje o SmartZap não tem nada disso:

| O que falta | Como foi conferido (2026-12-08) |
|---|---|
| Não há Embedded Signup (`FB.login`, `whatsapp_business_app_onboarding`) nem chamada a `smb_app_data` | `grep -rIl -E "FB\.login\|embedded.?signup\|whatsapp_business_app_onboarding\|smb_message_echoes\|smb_app_data"` em `app lib components hooks services`: nenhum arquivo |
| O webhook não lê `change.field`; `history`, `smb_message_echoes`, `smb_app_state_sync` e `account_update` são ignorados | `grep -rIn "change.field" app/api/webhook`: sem resultado |
| A assinatura do webhook é fail-open: sem `META_APP_SECRET` no env, aceita qualquer POST | `app/api/webhook/route.ts`, função `verifyMetaWebhookSignature`: `if (!appSecret) return true` |
| `switchToHumanMode` com o padrão `0` grava "expira agora" | `lib/inbox/inbox-db.ts:840-880` (COD-4 do regras.md) |

Sem número de volume ainda: o tamanho do histórico (6 meses) e o volume de ecos só aparecem
depois do onboarding real, medidos nas consultas da seção Medição.

## Objetivo

O número +55 85 99450-0880 funciona ao mesmo tempo no app Business do celular e no SmartZap
(IA, inbox e campanhas), com o histórico de 6 meses importado e as respostas do dono visíveis no inbox.

## Quem usa e o que muda

| Papel | Hoje | Depois |
|---|---|---|
| Cliente (WhatsApp) | fala com o dono pelo app; o SmartZap não vê | mesma conversa; recebe a IA quando o dono não está atendendo e campanhas por template |
| Dono no celular (app Business) | atende só pelo app | continua no app; o que ele envia aparece no inbox como "enviada pelo app" e pausa a IA naquela conversa |
| Atendente (inbox do SmartZap) | não vê o histórico nem as respostas do app | vê 6 meses de histórico marcado "histórico", vê os ecos e o aviso da janela de 24h |
| Admin (Configurações > WhatsApp) | só cadastra token à mão | botão "Conectar com o app WhatsApp Business", status da sincronização, alerta de desconexão |

## Escopo

- **Entra:**
  - Embedded Signup v4+ com `featureType: whatsapp_business_app_onboarding`, troca do código no servidor em até 5 min, `subscribed_apps` e gravação em `settings` (RN-02).
  - Pedido de sincronização de contatos e histórico (`smb_app_data`) uma vez, dentro de 24h, com o estado na tela (RN-03).
  - Roteamento do webhook por `change.field`: `messages` (como hoje), `history`, `smb_message_echoes`, `smb_app_state_sync`, `account_update` (RN-04 a RN-10).
  - Histórico importado em lotes pela fila (P-3 a), sem IA nem automação (RN-04), com aviso de recusa (erro 2593109, RN-05).
  - Eco do app: grava como saída "enviada pelo app", põe a conversa em modo humano sem prazo (P-2 a), dedupe pelo `id` da Meta (RN-06, RN-07, RN-13).
  - Aviso de janela de 24h antes do envio livre no inbox (RN-08).
  - Contatos `add`/`remove` do app; `remove` só marca a tag "removido no app" (P-4 a, RN-09).
  - `PARTNER_REMOVED`: status desconectado, alerta, campanhas e IA paradas (RN-10).
  - Webhook fail-closed com o segredo do banco (`metaAppSecret`) e o env como reserva (RN-11, P-6), com a conferência do segredo antes do deploy.
  - Correção do `switchToHumanMode`: `0` = nunca expira (P-5).
  - Teto de 20 mensagens por segundo em campanha de número em coexistência (RN-12).
- **Fora de escopo:**
  - Grupos (a Meta não sincroniza).
  - Migrar o número pelo MCP (`whatsapp_biz_add_phone_number`): tiraria o número do app. A prévia pendente desse comando não será confirmada.
  - Número no WhatsApp comum (não Business) e outros clientes do SmartZap: o fluxo manual de token continua igual (CA-03).
  - Tornar o app Meta 1627226575279532 Tech Provider e pedir acesso avançado: processo do David com a Meta (P-1). Bloqueia só o teste real.
  - Publicar o app Meta, método de pagamento e webhook no painel da Meta: passos de implantação (F5), não código.

## Critérios de aceite do épico

Os critérios detalhados (CA-01 a CA-19) estão em [regras.md](regras.md) e vão para as histórias do
`backlog.json`. O épico fecha quando:

1. Dado o admin em Configurações > WhatsApp, Quando conclui o Embedded Signup com o app Business, Então `settings` tem `phoneNumberId`, `businessAccountId` e o token, e nenhuma chamada a `/register` aparece no log (CA-02).
2. Dado o onboarding concluído, Quando o SmartZap pede a sincronização, Então os dois `request_id` ficam gravados e o histórico entra com `payload.source = 'history'` sem nenhuma resposta da IA (CA-04, CA-06).
3. Dado uma conversa em `mode = bot`, Quando o dono responde pelo celular, Então em até 10 s a mensagem aparece no inbox como "enviada pelo app" e a conversa vai para `mode = human` (CA-09, CA-10).
4. Dado o número conectado, Quando chega `PARTNER_REMOVED`, Então o status fica "desconectado", há alerta em `account_alerts` e nenhuma campanha agendada sai (CA-14).
5. Dado o segredo no banco, Quando chega POST sem assinatura válida, Então a resposta é 401/403 e nada é gravado (CA-15 a CA-17).

## Repos e interligações

Só o repo `criandonegocioia/smartzap`. Não toca os repos da Bianchi.

| Ponto | Risco |
|---|---|
| `app/api/webhook/route.ts` | o fail-closed pode recusar eventos hoje aceitos se o `metaAppSecret` do banco estiver errado (P-6); conferir antes do deploy |
| `lib/inbox/inbox-webhook.ts` e `inbox-db.ts` | a mudança no modo humano afeta todas as conversas, não só as de coexistência |
| `settings` (Supabase smartzap-v7) e cache de credenciais (Redis, 60 s) | invalidar o cache ao salvar credenciais do Embedded Signup |
| Fila QStash | importação do histórico em lotes e o teto de 20 mps nas campanhas |

## Dados e privacidade

Nenhum dado real de cliente neste arquivo nem no protótipo. Os exemplos usam nomes fictícios
(Cliente Exemplo, Ana, Bruno) e o telefone 85 90000-0000. O histórico importado fica só no banco
do SmartZap, com o mesmo acesso do inbox.

## Medição

Depois do deploy e do onboarding real:

| O que | Consulta | Esperado |
|---|---|---|
| Histórico importado | `select count(*) from inbox_messages where payload->>'source' = 'history'` | maior que 0, ou o aviso "histórico não compartilhado" na tela |
| IA calada no histórico | `select count(*) from inbox_messages where payload->>'source' = 'history' and ai_response_id is not null` | 0 |
| Ecos do app | `select count(*) from inbox_messages where payload->>'source' = 'business_app'` | cresce quando o dono responde pelo celular |
| Webhook fechado | log da Vercel em `/api/webhook` com POST sem assinatura | 401/403 |
| Teto de 20 mps | maior número de `sent_at` no mesmo segundo numa campanha | no máximo 20 |
