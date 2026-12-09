# Plano de implantação — Coexistência WhatsApp: app Business + Cloud API no SmartZap

Atualizado em: 2026-12-09
Status geral: 3 de 10 passos feitos

## Portões

| Portão | Nome | Quem | Status | Obs |
|---|---|---|---|---|
| G1 | Regra de negócio aprovada | David | aprovado | "aprovado, pode seguir para a spec e protótipo" em 2026-12-08; RN-01..RN-13, P-2..P-6 com as recomendações. |
| G2 | Spec e protótipo aprovados | David | aprovado | "aprovado, pode seguir com o plano e backlog" em 2026-12-08. |
| G3 | Merge, deploy e SQL | David | pendente | Merge dos 8 PRs, migração do índice único, conferência do metaAppSecret, configuração na Meta (P-1). |

## Pull requests

- smartzap#5 — T4 (Mergeado)
- smartzap#11 — T5 (Mergeado)
- smartzap#4 — T2 (Mergeado)
- smartzap#3 — T3 (Mergeado)
- smartzap#9 — T6 (Mergeado)
- smartzap#2 — T1 (Mergeado)
- smartzap#8 — T7 (Mergeado)
- smartzap#10 — T8 (Mergeado)

## Resumo dos passos

| Ordem | Passo | Responsável | Tipo | Teste | Resultado | Status |
|---|---|---|---|---|---|---|
| 1 | Mergear os PRs do épico (#2, #3, #4, #5, #8, #9, #10, #11; #6 foi reenviado no #11) | David | merge | Os 8 branches das tasks estão contidos no main e não há PR aberto | ✅ ok | feito |
| 2 | Índice único em inbox_messages.whatsapp_message_id no smartzap-v7 (migração T3) | David | sql | pg_indexes tem uq_inbox_messages_whatsapp_msg_id e a consulta de duplicatas volta 0 | ✅ ok | feito |
| 3 | Deploy de produção na Vercel (automático no merge) | David | deploy | Deployment READY com o hash do último merge; webhook sem assinatura recusado (fail-closed) | ✅ ok | feito |
| 4 | Gravar o App Secret do app Meta 1627226575279532 (Configurações > Meta App, rota POST /api/settings/meta-app grava metaAppSecret) | David | config | Hoje settings NÃO tem metaAppSecret (consulta 09/12): todo POST da Meta volta 401. Depois de gravar: POST assinado com o segredo → 200; sem assinatura → 401 | ⏳ pendente | pendente |
| 5 | Variáveis da Vercel para a fila do histórico: QSTASH_TOKEN, QSTASH_CURRENT_SIGNING_KEY, QSTASH_NEXT_SIGNING_KEY e SMARTZAP_API_KEY (enviada no Authorization para passar pelo proxy.ts) | David | config | Sem as 4 o histórico é processado na hora, sem fila (history.ts:96-101), com risco de estourar o tempo da função em histórico grande. Com elas: lote publicado aparece no painel do QStash com 200 em /api/whatsapp/coexistence/history-batch | ⏳ pendente | pendente |
| 6 | Meta: confirmar Tech Provider / acesso avançado (P-1) e criar a configuração do Embedded Signup v4 com whatsapp_business_app_onboarding | David | config | App com acesso avançado a whatsapp_business_messaging e whatsapp_business_management; Configuration ID em mãos | ⏳ pendente | pendente |
| 7 | Gravar o ID da configuração do Embedded Signup pela tela Configurações > WhatsApp (campo da seção Conectar com o app WhatsApp Business; grava metaEmbeddedSignupConfigId em settings) | David | config | Depois de Salvar: a tela mostra o ID com a ação 'Alterar' e o botão 'Conectar com o app WhatsApp Business' habilita sem recarregar; GET /api/whatsapp/coexistence/status traz o config id | ⏳ pendente | pendente |
| 8 | Webhook do app: URL https://smartzap-v2.vercel.app/api/webhook + verify token, assinar messages, history, smb_message_echoes, smb_app_state_sync e account_update; publicar o app | David | config | Verificação do webhook (GET hub.challenge) ok e os 5 campos aparecem como assinados; app em modo Live | ⏳ pendente | pendente |
| 9 | Onboarding real do +55 85 99450-0880 pelo botão e teste de aceite (CA-01 a CA-19) | David | teste | Estado 'Conectado'; histórico em inbox_messages com created_at original; mensagem enviada pelo app aparece com 'Enviada pelo app'; IA não responde em conversa assumida; campanha limitada a 20 mps | ⏳ pendente | pendente |
| 10 | Marcar No ar e comunicar | David | comunicacao | Painel mostra o épico No ar | ⏳ pendente | pendente |

## 1. Mergear os PRs do épico (#2, #3, #4, #5, #8, #9, #10, #11; #6 foi reenviado no #11)

- **Responsável:** David
- **Depende de:** nada
- **Status:** feito

**Comando**

```bash
for b in <8 branches>; do git merge-base --is-ancestor origin/$b origin/main; done
```

**Teste realizado**

- Descrição: Os 8 branches das tasks estão contidos no main e não há PR aberto
- Resultado: ✅ ok
- Data: 2026-12-09

```
8/8 NO_MAIN; main=2088f9f; gh pr list --state open = 0
```

**Rollback:** git revert do merge correspondente (PR novo)

## 2. Índice único em inbox_messages.whatsapp_message_id no smartzap-v7 (migração T3)

- **Responsável:** David
- **Depende de:** 1
- **Status:** feito

**Comando**

```bash
supabase/migrations/20261208000000_coexistence_unique_wamid.sql (rodado à mão no SQL Editor)
```

**Teste realizado**

- Descrição: pg_indexes tem uq_inbox_messages_whatsapp_msg_id e a consulta de duplicatas volta 0
- Resultado: ✅ ok
- Data: 2026-12-09

```
indice=1, duplicatas=0 (execute_sql 08:05 UTC)
```

**Rollback:** drop index if exists uq_inbox_messages_whatsapp_msg_id;

## 3. Deploy de produção na Vercel (automático no merge)

- **Responsável:** David
- **Depende de:** 1, 2
- **Status:** feito

**Comando**

```bash
Vercel smartzap-v2 → deployment de produção do commit 2088f9f
```

**Teste realizado**

- Descrição: Deployment READY com o hash do último merge; webhook sem assinatura recusado (fail-closed)
- Resultado: ✅ ok
- Data: 2026-12-09

```
dpl_EiDYWwn9DTLnuxHaaHRjvjNaSbj3 READY sha 2088f9f; POST /api/webhook sem assinatura → 401 {"status":"unauthorized"}
```

**Rollback:** Promover o deployment anterior na Vercel; ou WEBHOOK_SIGNATURE_MODE=open (volta ao modo sem assinatura)

## 4. Gravar o App Secret do app Meta 1627226575279532 (Configurações > Meta App, rota POST /api/settings/meta-app grava metaAppSecret)

- **Responsável:** David
- **Depende de:** 3
- **Status:** pendente

**Comando**

```bash
Tela Configurações > Meta App: App ID 1627226575279532 + App Secret (painel Meta > Configurações do app > Básico). Conferir depois: select key from settings where key='metaAppSecret' and length(value)>0;
```

**Teste realizado**

- Descrição: Hoje settings NÃO tem metaAppSecret (consulta 09/12): todo POST da Meta volta 401. Depois de gravar: POST assinado com o segredo → 200; sem assinatura → 401
- Resultado: ⏳ pendente
- Data: —

```
09/12: settings sem chave meta*/whatsapp* (só whatsapp_flow_*). META_APP_SECRET na Vercel: não verificado (MCP Vercel 403)
```

**Rollback:** WEBHOOK_SIGNATURE_MODE=open na Vercel por até 24 h

## 5. Variáveis da Vercel para a fila do histórico: QSTASH_TOKEN, QSTASH_CURRENT_SIGNING_KEY, QSTASH_NEXT_SIGNING_KEY e SMARTZAP_API_KEY (enviada no Authorization para passar pelo proxy.ts)

- **Responsável:** David
- **Depende de:** 3
- **Status:** pendente

**Comando**

```bash
Vercel > smartzap-v2 > Settings > Environment Variables (Production) — chaves do painel Upstash QStash; redeploy depois de salvar
```

**Teste realizado**

- Descrição: Sem as 4 o histórico é processado na hora, sem fila (history.ts:96-101), com risco de estourar o tempo da função em histórico grande. Com elas: lote publicado aparece no painel do QStash com 200 em /api/whatsapp/coexistence/history-batch
- Resultado: ⏳ pendente
- Data: —

```
não verificado: MCP Vercel sem acesso às env (403)
```

**Rollback:** Remover as variáveis: o código volta ao processamento na hora

## 6. Meta: confirmar Tech Provider / acesso avançado (P-1) e criar a configuração do Embedded Signup v4 com whatsapp_business_app_onboarding

- **Responsável:** David
- **Depende de:** 4
- **Status:** pendente

**Comando**

```bash
developers.facebook.com > app 1627226575279532 > WhatsApp > Embedded Signup > Configurações: anotar o Configuration ID
```

**Teste realizado**

- Descrição: App com acesso avançado a whatsapp_business_messaging e whatsapp_business_management; Configuration ID em mãos
- Resultado: ⏳ pendente
- Data: —

## 7. Gravar o ID da configuração do Embedded Signup pela tela Configurações > WhatsApp (campo da seção Conectar com o app WhatsApp Business; grava metaEmbeddedSignupConfigId em settings)

- **Responsável:** David
- **Depende de:** 6
- **Status:** pendente

**Comando**

```bash
Configurações > WhatsApp > campo 'ID da configuração do Embedded Signup' > colar o Configuration ID do passo 6 > Salvar (rota POST /api/whatsapp/coexistence/config; só dígitos, 5 a 30; o settingsDb.set invalida o cache Redis settings:metaEmbeddedSignupConfigId). Para trocar: botão 'Alterar'. Exige o deploy do PR deste campo (T9).
```

**Teste realizado**

- Descrição: Depois de Salvar: a tela mostra o ID com a ação 'Alterar' e o botão 'Conectar com o app WhatsApp Business' habilita sem recarregar; GET /api/whatsapp/coexistence/status traz o config id
- Resultado: ⏳ pendente
- Data: —

**Rollback:** DELETE /api/whatsapp/coexistence/config (sessão ou API key) limpa a chave; ou 'Alterar' na tela para gravar outro ID

## 8. Webhook do app: URL https://smartzap-v2.vercel.app/api/webhook + verify token, assinar messages, history, smb_message_echoes, smb_app_state_sync e account_update; publicar o app

- **Responsável:** David
- **Depende de:** 4, 7
- **Status:** pendente

**Comando**

```bash
Painel Meta > app > WhatsApp > Configuração > Webhook (verificar e assinar campos) > Publicar
```

**Teste realizado**

- Descrição: Verificação do webhook (GET hub.challenge) ok e os 5 campos aparecem como assinados; app em modo Live
- Resultado: ⏳ pendente
- Data: —

## 9. Onboarding real do +55 85 99450-0880 pelo botão e teste de aceite (CA-01 a CA-19)

- **Responsável:** David
- **Depende de:** 5, 8
- **Status:** pendente

**Comando**

```bash
Configurações > WhatsApp > Conectar com o app WhatsApp Business (no celular: aceitar e compartilhar histórico)
```

**Teste realizado**

- Descrição: Estado 'Conectado'; histórico em inbox_messages com created_at original; mensagem enviada pelo app aparece com 'Enviada pelo app'; IA não responde em conversa assumida; campanha limitada a 20 mps
- Resultado: ⏳ pendente
- Data: —

**Rollback:** No app WhatsApp Business: Configurações > Conta > Plataforma de negócios > desconectar (gera PARTNER_REMOVED; SmartZap mostra 'Desconectado')

## 10. Marcar No ar e comunicar

- **Responsável:** David
- **Depende de:** 9
- **Status:** pendente

**Comando**

```bash
backlog.py pr ... --status 'No ar' (T1–T8) + painel republicado
```

**Teste realizado**

- Descrição: Painel mostra o épico No ar
- Resultado: ⏳ pendente
- Data: —

## Pendências

- [ ] 4. Gravar o App Secret do app Meta 1627226575279532 (Configurações > Meta App, rota POST /api/settings/meta-app grava metaAppSecret) (David)
- [ ] 5. Variáveis da Vercel para a fila do histórico: QSTASH_TOKEN, QSTASH_CURRENT_SIGNING_KEY, QSTASH_NEXT_SIGNING_KEY e SMARTZAP_API_KEY (enviada no Authorization para passar pelo proxy.ts) (David)
- [ ] 6. Meta: confirmar Tech Provider / acesso avançado (P-1) e criar a configuração do Embedded Signup v4 com whatsapp_business_app_onboarding (David)
- [ ] 7. Gravar o ID da configuração do Embedded Signup pela tela Configurações > WhatsApp (campo da seção Conectar com o app WhatsApp Business; grava metaEmbeddedSignupConfigId em settings) (David)
- [ ] 8. Webhook do app: URL https://smartzap-v2.vercel.app/api/webhook + verify token, assinar messages, history, smb_message_echoes, smb_app_state_sync e account_update; publicar o app (David)
- [ ] 9. Onboarding real do +55 85 99450-0880 pelo botão e teste de aceite (CA-01 a CA-19) (David)
- [ ] 10. Marcar No ar e comunicar (David)
