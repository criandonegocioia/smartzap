# Regras de negócio — Coexistência WhatsApp (app Business + Cloud API)

> Gerado pela skill `analista-negocios` (portão G1 do `sdd-entrega`).
> Épico: o número +55 85 99450-0880 da Criando Negocio com IA passa a usar, ao mesmo tempo,
> o app WhatsApp Business no celular e a Cloud API pelo SmartZap.

**Status:** aprovado em 2026-12-08 por David ("aprovado, pode seguir para a spec e protótipo"), incluindo as recomendações de P-2 a P-6. P-1 (Tech Provider) segue em aberto e bloqueia só o teste real.

## Premissas e fontes

| Ref | Fonte | O que diz |
|---|---|---|
| META-1 | Doc da Meta "Onboarding WhatsApp Business app users" (coexistence) | só app Business, onboarding só por Embedded Signup v4+, sync em até 24h e só uma vez, 6 meses de histórico sem grupos, recusa de histórico = erro 2593109, eco não abre janela, 20 mps, PARTNER_REMOVED desconecta. **Lido na doc, não testado neste app.** |
| COD-1 | `app/api/webhook/route.ts:101-120` | a assinatura do webhook só usa `META_APP_SECRET` do env. Sem o env, aceita qualquer requisição (fail-open). |
| COD-2 | `app/api/webhook/route.ts` (grep `change.field`, sem resultado) | o webhook roteia pela forma do `value` e não pelo campo. `history`, `smb_*` e `account_update` hoje são ignorados. |
| COD-3 | `lib/inbox/inbox-webhook.ts:128-161` | a IA só responde se `mode=bot` e a automação não está pausada. |
| COD-4 | `lib/inbox/inbox-db.ts:840-880` | `switchToHumanMode` com o padrão `0` grava "expira agora" (o comentário diz "nunca expira"). Provável bug. |
| COD-5 | `supabase/migrations/00000000000000_init.sql:911` | `inbox_messages`: `direction` só `inbound/outbound`, sem coluna de remetente. `ai_response_id` marca a resposta da IA. |
| COD-6 | `lib/whatsapp-errors.ts:180` | o erro 131047 ("Fora da janela de 24h") já é traduzido. Não achei bloqueio **antes** do envio no inbox (não verificado em detalhe). |

## Regras

| ID | Regra | Fonte | Área dona |
|---|---|---|---|
| RN-01 | A coexistência só vale para número no **app WhatsApp Business**. Número no WhatsApp comum não entra. | META-1 | Produto |
| RN-02 | O número entra no SmartZap **só pelo Embedded Signup v4+** (botão "Conectar com o app WhatsApp Business"). O cadastro manual de token não liga a coexistência e não chama `/register`. | META-1 | Produto |
| RN-03 | Logo após o onboarding, o SmartZap pede à Meta a sincronização de **contatos** e de **histórico**, uma vez só, dentro de 24h. Passadas 24h, não dá mais: o sistema mostra o aviso e não tenta de novo. | META-1 | Produto |
| RN-04 | O histórico importado cobre até **6 meses**, só conversas individuais (sem grupos). Mensagens importadas entram na conversa marcadas como "histórico" e **não disparam a IA** nem automações. | META-1, COD-3 | Produto |
| RN-05 | Se o dono recusar o compartilhamento de histórico (erro **2593109**), o SmartZap mostra "histórico não compartilhado" e segue funcionando sem ele. | META-1 | Produto |
| RN-06 | Mensagem enviada pelo **celular (app Business)** chega como eco (`smb_message_echoes`). Ela aparece na conversa como mensagem de saída, marcada "enviada pelo app". | META-1, COD-5 | Atendimento |
| RN-07 | Um eco do app em uma conversa coloca a conversa em **modo humano** e a IA para de responder nela. Por quanto tempo é o ponto aberto P-2. | COD-3, COD-4 | Atendimento |
| RN-08 | Eco do app **não abre nem estende** a janela de 24h da Cloud API. A IA e as respostas livres pelo SmartZap só saem se o cliente escreveu nas últimas 24h; fora disso, só template. | META-1, COD-6 | Atendimento |
| RN-09 | Contatos sincronizados do app (`smb_app_state_sync`): `add` cria ou atualiza o contato no SmartZap, e `remove` segue o ponto aberto P-4. Nunca apaga histórico de conversa. | META-1 | Produto |
| RN-10 | Se a Meta avisar que o vínculo foi removido (`account_update` com `PARTNER_REMOVED`), o SmartZap marca o WhatsApp como **desconectado**, gera alerta no painel e para campanhas e IA desse número. | META-1 | Produto |
| RN-11 | O webhook **recusa** requisição sem assinatura válida. O segredo vem do banco (`metaAppSecret`), com o env `META_APP_SECRET` como reserva. Sem nenhum dos dois, recusa e registra o erro (fail-closed). | COD-1 | Segurança |
| RN-12 | Campanhas num número em coexistência respeitam o teto de **20 mensagens por segundo**. | META-1 | Produto |
| RN-13 | Mensagens enviadas pelo SmartZap continuam aparecendo no celular do dono (comportamento da Meta). O SmartZap não tenta "esconder" nem duplicar. | META-1 | Atendimento |

## Critérios de aceite (Dado / Quando / Então)

| ID | Regra | Dado | Quando | Então |
|---|---|---|---|---|
| CA-01 | RN-01 | o número está no WhatsApp comum (não Business) | o admin tenta o fluxo de coexistência | o Embedded Signup não oferece o número e o SmartZap mostra "Use o app WhatsApp Business"; nada é gravado em `settings` |
| CA-02 | RN-02 | o admin está em Configurações > WhatsApp | conclui o Embedded Signup com o app Business | `settings` guarda `phoneNumberId`, `businessAccountId` e o token trocado no servidor; nenhuma chamada a `/register` aparece no log; o código OAuth é trocado em até 5 min |
| CA-03 | RN-02 | o admin cadastra token manualmente (fluxo atual) | salva | o fluxo atual segue igual e o painel não mostra "coexistência ativa" |
| CA-04 | RN-03 | o onboarding acabou de terminar | o SmartZap chama `smb_app_data` (contatos e depois histórico) | os dois `request_id` ficam gravados com data e hora; a tela mostra "Sincronizando histórico" |
| CA-05 | RN-03 | já se passaram mais de 24h do onboarding sem sync | o admin abre a tela | o botão de sincronizar não aparece; o aviso diz "Prazo de 24h da Meta encerrado" |
| CA-06 | RN-04 | chega webhook `history` com 3 conversas e 40 mensagens | o SmartZap processa | as 40 mensagens entram em `inbox_messages` com `payload.source = 'history'`; nenhum registro novo de resposta da IA; nenhuma automação disparada |
| CA-07 | RN-04 | o histórico tem mensagens de grupo | a Meta envia o lote | nenhuma conversa de grupo é criada (a Meta não envia; o SmartZap ignora se vier) |
| CA-08 | RN-05 | o dono recusou o histórico no celular | chega o erro 2593109 | a tela mostra "Histórico não compartilhado pelo dono"; contatos e mensagens novas seguem funcionando |
| CA-09 | RN-06 | uma conversa aberta no inbox | o dono responde pelo celular | em até 10 s a mensagem aparece no inbox como saída com a etiqueta "enviada pelo app"; `payload.source = 'business_app'` |
| CA-10 | RN-07 | a conversa está em `mode = bot` | chega eco do app nessa conversa | a conversa vai para `mode = human`; a próxima mensagem do cliente não gera resposta da IA (sem nova linha com `ai_response_id`) |
| CA-11 | RN-08 | o cliente escreveu pela última vez há 30 h e o dono respondeu pelo app há 1 h | o atendente tenta mandar texto livre pelo SmartZap | o SmartZap avisa "Fora da janela de 24h, use template" (antes ou pelo erro 131047); nenhuma mensagem livre sai |
| CA-12 | RN-09 | o dono adiciona um contato no app | chega `smb_app_state_sync` com `action = add` | o contato existe em `contacts` com nome e telefone do evento |
| CA-13 | RN-09 | chega `action = remove` para um contato com conversa | o SmartZap processa | o tratamento segue a decisão do P-4; a conversa e as mensagens continuam lá |
| CA-14 | RN-10 | o número está conectado | chega `account_update` com `PARTNER_REMOVED` | o status do WhatsApp fica "desconectado"; aparece alerta em `account_alerts`; campanhas agendadas desse número não disparam |
| CA-15 | RN-11 | o segredo do app está no banco e não no env | chega POST sem `X-Hub-Signature-256` | a resposta é 401 (ou 403) e nada é gravado |
| CA-16 | RN-11 | o segredo está no banco | chega POST com assinatura válida | a resposta é 200 e o evento é processado |
| CA-17 | RN-11 | não há segredo no banco nem no env | chega qualquer POST | a resposta é recusa e o log registra "webhook sem segredo configurado" |
| CA-18 | RN-12 | uma campanha de 1.000 contatos num número em coexistência | dispara | em nenhum segundo saem mais de 20 mensagens (medido nos `sent_at`) |
| CA-19 | RN-13 | a IA respondeu um cliente pelo SmartZap | o dono abre o app no celular | a resposta aparece lá uma vez; o SmartZap não grava eco duplicado da própria mensagem (dedupe pelo `id` da Meta) |

## Fluxo

```mermaid
flowchart TD
  A[Admin: Conectar com app Business] --> B{Número no app Business?}
  B -- não --> B1[Aviso: use o app Business. Fim]
  B -- sim --> C[Embedded Signup v4+ / FB.login]
  C --> D[Servidor troca o código em até 5 min]
  D --> E[subscribed_apps + salvar settings]
  E --> F[smb_app_data: contatos e histórico]
  F --> G{Dono aceitou histórico?}
  G -- não, 2593109 --> G1[Aviso: histórico não compartilhado]
  G -- sim --> G2[Importa 6 meses, sem IA]
  G1 --> H[Operação normal]
  G2 --> H
  H --> I{Evento do webhook}
  I -- mensagem do cliente --> J{mode = bot e não pausado?}
  J -- sim --> J1[IA responde dentro da janela]
  J -- não --> J2[Só registra]
  I -- eco do app --> K[Grava como saída 'enviada pelo app' + modo humano]
  I -- contato add/remove --> L[Atualiza contatos]
  I -- PARTNER_REMOVED --> M[Desconecta + alerta + para campanhas]
```

## Simulações (texto ilustrativo, dados fictícios)

| Caso (fictício) | Entrada | Regra aplicada | Resultado esperado | CA |
|---|---|---|---|---|
| 1. Caso feliz | Loja Exemplo conecta pelo botão, aceita o histórico | RN-02, RN-03, RN-04 | settings salvos, 6 meses importados, IA calada no histórico | CA-02, CA-04, CA-06 |
| 2. Dono responde no celular | Cliente "Ana" pergunta preço; o dono responde pelo app | RN-06, RN-07 | resposta aparece no inbox como "enviada pelo app" e a IA não responde a próxima mensagem da Ana | CA-09, CA-10 |
| 3. Sem histórico | O dono toca "Não compartilhar" | RN-05 | aviso na tela, o resto funciona | CA-08 |
| 4. Prazo perdido | O admin volta 2 dias depois para sincronizar | RN-03 | sem botão, aviso de prazo encerrado | CA-05 |
| 5. Janela fechada | Cliente "Bruno" sumiu há 2 dias; o dono mandou "oi" pelo app ontem | RN-08 | o SmartZap só oferece template | CA-11 |
| 6. Vínculo removido | O dono desconecta o SmartZap no app | RN-10 | status desconectado, alerta, campanha do dia não sai | CA-14 |
| 7. Ataque ao webhook | POST forjado sem assinatura | RN-11 | recusado, nada gravado | CA-15 |
| 8. Fluxo antigo (não usa coexistência) | Outro cliente cadastra o token à mão | RN-02 | segue igual a hoje | CA-03 |
| 9. Campanha | 1.000 envios num número em coexistência | RN-12 | no máximo 20 por segundo | CA-18 |

## Pontos abertos

| # | Pergunta | Área | Bloqueia? |
|---|---|---|---|
| P-1 | O app Meta 1627226575279532 já é **Tech Provider** (ou Solution Partner) e tem acesso avançado a `whatsapp_business_messaging` e `whatsapp_business_management`? Sem isso, o Embedded Signup não abre. Conferir no painel da Meta ou adicionar o MCP `meta-devtools`. | Meta / David | **Sim** (bloqueia o teste real, não a escrita da spec) |
| P-2 | Depois de um eco do app, o modo humano: (a) não expira até alguém devolver ao bot, ou (b) expira em X horas? Recomendação: (a). | Atendimento | Não (padrão (a)) |
| P-3 | Importar o histórico para o inbox (a) completo ou (b) só as últimas N mensagens por conversa? Volume real desconhecido. Recomendação: (a), em lotes pela fila. | Produto | Não |
| P-4 | Contato `remove` vindo do app: (a) só marca com a tag "removido no app" ou (b) apaga o contato do SmartZap? Recomendação: (a). | Produto | Não |
| P-5 | Corrigir já o `switchToHumanMode` (padrão 0 hoje expira na hora) para "0 = nunca expira", no mesmo épico? Recomendação: sim. | Engenharia | Não |
| P-6 | Fechar o webhook (RN-11) pode recusar eventos hoje aceitos se o `metaAppSecret` do banco estiver errado. Fazer a troca junto com o épico, conferindo o segredo antes do deploy? Recomendação: sim. | Segurança | Não |
