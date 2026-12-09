# Changelog

Todas as mudanças relevantes deste projeto serão documentadas neste arquivo.

O formato é baseado em **[Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/)** e este projeto segue **[Semantic Versioning](https://semver.org/lang/pt-BR/)**.

## [Unreleased]

### Fixed — 2026-12-09: App ID e App Secret na seção de coexistência
- **O que muda:** em Configurações, a seção "Conectar com o app WhatsApp Business" mostra, quando falta o App ID da Meta, os campos "ID do Aplicativo (Meta App ID)" e "Chave Secreta do Aplicativo (App Secret)" (senha com botão de olho) e um botão Salvar, sem exigir os dados do número. O Salvar usa o `settingsService.saveMetaAppConfig` existente (`POST /api/settings/meta-app`, grava `metaAppId`/`metaAppSecret` com `settingsDb.set`, que invalida o cache Redis `settings:<chave>`) e invalida as queries `coexistenceStatus`, `allSettings` e `metaAppConfig`, e o botão Conectar habilita. Validação na tela: App ID só com dígitos, de 5 a 30; App Secret com 16 a 64 caracteres hexadecimais (obrigatório na primeira gravação; ao alterar, em branco mantém o atual, como a rota já faz). Com o App ID gravado, a seção mostra "App ID: <id>" com "Alterar"; o secret nunca é exibido nem logado. A dica do botão deixa de mandar ao formulário de credenciais de baixo, e a dica do ID do Embedded Signup passa a apontar para "Login do Facebook para Empresas > Configurações" (variação "Cadastro incorporado do WhatsApp", token sem expiração, "Identificação da configuração").
- **Por quê:** o botão Conectar ficava desabilitado pedindo o App ID no formulário "Configuração da API", que só salva com Phone Number ID, WABA ID e token; quem usa a coexistência só tem esses dados depois do Embedded Signup. Era um impasse.
- **Deploy pendente:** nenhum.

### Fixed — 2026-12-09: assistente inicial bloqueava a coexistência
- **O que muda:** o primeiro passo do assistente do WhatsApp ganha a opção "Já uso o app WhatsApp Business no celular", que leva a Configurações (`/settings#coexistencia`, seção "Conectar com o app WhatsApp Business", agora com `id="coexistencia"` e rolagem até ela). O modal do assistente não aparece mais em `/settings` (regra em `shouldShowWhatsAppOnboarding`, `components/features/onboarding/onboardingVisibility.ts`); nas outras páginas continua aparecendo até o onboarding ser concluído. Escolher a coexistência não marca o onboarding como completo. O modal de tutorial (menu de ajuda) não muda.
- **Por quê:** o modal cobria todas as páginas, não tinha como fechar e só oferecia "Configurar do zero", que exige Phone Number ID, WABA ID e token. Quem usa a coexistência só tem esses dados depois do Embedded Signup, que fica em Configurações; o admin ficava preso no modal.
- **Deploy pendente:** nenhum.

### Added — 2026-12-09: ID do Embedded Signup pela tela (T9 coexistência)
- **O que muda:** em Configurações > WhatsApp, a seção "Conectar com o app WhatsApp Business" ganha o campo "ID da configuração do Embedded Signup" com botão Salvar (e o texto de onde achar o ID no painel da Meta). Com o ID gravado, a tela mostra o valor e a ação "Alterar". Nova rota `POST /api/whatsapp/coexistence/config` (Zod: só dígitos, de 5 a 30; grava `metaEmbeddedSignupConfigId` com `settingsDb.set`, que invalida o cache Redis `settings:metaEmbeddedSignupConfigId`) e `DELETE` na mesma rota para limpar. Depois de salvar, o status é recarregado e o botão Conectar habilita.
- **Por quê:** a chave só era lida; gravar exigia SQL manual no Supabase (passo 7 da implantação).
- **Deploy pendente:** nenhum (sem SQL; vai no deploy normal da Vercel).

### Fix — 2026-12-08: modo humano sem prazo (T1 coexistência)
- **O que muda:** `switchToHumanMode` com 0 ou sem argumento deixa `human_mode_expires_at` nulo (nunca expira); com N minutos expira em N minutos.
- **Por quê:** o padrão 0 gravava "expira agora" e a IA voltava na hora. Necessário para a coexistência (P-5).
- **Deploy pendente:** nenhum SQL; vai no deploy normal da Vercel.
### Banco — 2026-12-08: índice único em inbox_messages.whatsapp_message_id (T3 coexistência)
- **O que muda:** migração `20261208000000_coexistence_unique_wamid.sql` cria índice único parcial em `inbox_messages(whatsapp_message_id)`.
- **Por quê:** o histórico importado e os ecos do app não podem entrar em dobro (RN-04, RN-13).
- **Deploy pendente:** SQL manual no Supabase smartzap-v7 (David): rodar a consulta de duplicatas do topo do arquivo (deve voltar 0) e depois a migração. Rollback no mesmo arquivo. O deploy da Vercel não aplica migração em banco existente; o instalador só roda `supabase/migrations/` em instalação nova (sem a tabela `settings`).
### Added — 2026-12-08: tela de coexistência em Configurações > WhatsApp (T5 coexistência)
- **O que muda:** botão "Conectar com o app WhatsApp Business" (Embedded Signup) e os 7 estados da conexão (não conectado, conectando, sincronizando, conectado, histórico recusado, prazo de 24 h encerrado, desconectado); rotas `GET /api/whatsapp/coexistence/status` e `POST /api/whatsapp/coexistence/sync`. O formulário manual de token não muda.
- **Por quê:** o admin conecta o número sem tirá-lo do celular (RN-01 a RN-05, RN-10).
- **Deploy pendente:** gravar `metaEmbeddedSignupConfigId` em `settings` (ID da configuração do Embedded Signup no painel da Meta); teste real depende do P-1 (Tech Provider).

### Added — 2026-12-08: onboarding da coexistência no servidor (T4 coexistência)
- **O que muda:** nova rota `POST /api/whatsapp/coexistence/onboard`: troca o código do Embedded Signup pelo token no servidor, assina o app no WABA, grava as credenciais em `settings` (cache Redis `settings:<chave>` invalidado pelo `settingsDb.set`) sem chamar `/register`, e pede uma vez a sincronização de contatos e histórico (`smb_app_data`), só dentro de 24 h.
- **Por quê:** a Meta só permite coexistência (app Business + Cloud API) pelo Embedded Signup (RN-02, RN-03).
- **Deploy pendente:** nenhum SQL. Depende de `metaAppId`/`metaAppSecret` em `settings` e do app Meta ser Tech Provider (P-1) para o teste real.
### Added — 2026-12-09: importação do histórico do app (T6 coexistência)
- **O que muda:** o webhook `history` enfileira lotes no QStash (`/api/whatsapp/coexistence/history-batch`); cada lote grava as mensagens com `payload.source = 'history'`, data original, sem grupos, sem duplicar e sem acionar a IA. Recusa do dono (erro 2593109) grava `coexistenceHistoryStatus = 'declined'`; o último lote grava `completed`.
- **Por quê:** o atendente vê 6 meses de conversa do app no inbox (RN-04, RN-05).
- **Deploy pendente:** depende do índice único (PR #3, SQL manual) e do QStash configurado na Vercel; o PR #4 (T2) entra antes.
### Added — 2026-12-09: desconexão, janela de 24 h e teto de 20 mps (T8 coexistência)
- **O que muda:** `account_update` com `PARTNER_REMOVED` marca o número como desconectado, cria alerta e faz campanhas e IA pararem; o inbox bloqueia texto livre fora da janela de 24 h da última mensagem do cliente ("Fora da janela de 24h, use template"); campanhas em número com coexistência ativa sobem no máximo 20 mensagens por segundo.
- **Por quê:** RN-08, RN-10 e RN-12 da coexistência.
- **Deploy pendente:** depende do PR #4 (roteador); sem SQL.
### Added — 2026-12-09: respostas do celular e contatos do app no SmartZap (T7 coexistência)
- **O que muda:** mensagens enviadas pelo app Business (`smb_message_echoes`) aparecem no inbox como saída "Enviada pelo app" (`payload.source = 'business_app'`), sem duplicar mensagens do próprio SmartZap, e põem a conversa em modo humano sem prazo. Contatos do app (`smb_app_state_sync`): `add` cria/atualiza; `remove` só marca a tag "removido no app".
- **Por quê:** o cliente não recebe resposta dupla (dono + IA) e o atendente vê o que o dono respondeu (RN-06, RN-07, RN-09, RN-13).
- **Deploy pendente:** depende dos PRs #2 (modo humano sem prazo), #3 (índice único, SQL manual) e #4 (roteador).

### Segurança — 2026-12-08: webhook fail-closed e roteador por campo (T2 coexistência)
- **O que muda:** o webhook usa o `metaAppSecret` do banco (env `META_APP_SECRET` de reserva) e recusa POST sem assinatura válida; sem segredo, recusa e registra "webhook sem segredo configurado". `WEBHOOK_SIGNATURE_MODE=open` reabre temporariamente (rollback). Eventos `history`, `smb_message_echoes`, `smb_app_state_sync` e `account_update` passam por um roteador próprio.
- **Por quê:** antes, sem o env, qualquer POST era aceito (RN-11). O roteador prepara a coexistência.
- **Deploy pendente:** conferir o `metaAppSecret` do banco com um POST assinado ANTES do deploy; se recusar eventos legítimos, `WEBHOOK_SIGNATURE_MODE=open` na Vercel.
### Documentação — 2026-12-08: spec da coexistência WhatsApp (app Business + Cloud API)
- **O que muda:** nova pasta `specs/coexistencia-whatsapp/` com spec, regras (RN-01..RN-13, CA-01..CA-19), plano, backlog (8 tasks) e painel. `specs/` deixa de ser ignorada no `.gitignore`.
- **Por quê:** o +55 85 99450-0880 da Criando Negocio com IA vai funcionar ao mesmo tempo no app WhatsApp Business e no SmartZap (épico SDD, G1 e G2 aprovados em 2026-12-08).
- **Deploy pendente:** nenhum. Só documentação; nenhum código, SQL ou configuração muda neste PR.

### Added

#### WhatsApp Flows (MiniApps Dinâmicos)
- **Editor Unificado ("Tela Viva")**: Um único editor visual que suporta todos os tipos de Flow (formulário, agendamento, dinâmico).
- **Preview editável inline**: Clique direto no preview para editar títulos, labels e botões.
- **Caminhos (ramificação)**: Configuração de rotas condicionais sem editar JSON.
- **Progressive Disclosure**: Modo avançado escondido até ser necessário.
- **Confirmação pós-Flow**: Mensagem automática de resumo após finalização.
- **Publicação na Meta**: Suporte completo a `routing_model`, `data_api_version: 3.0` e criptografia.
- **Templates dinâmicos**: Badges "Simples"/"Dinâmico" e resolução de placeholders `${data.*}`.

#### Agendamento (Google Calendar)
- **Wizard de agendamento**: UI simplificada com 4 passos + preview dinâmico.
- **CalendarPicker**: Calendário visual (v7.3 da Meta) com datas indisponíveis.
- **Webhook externo**: Envio de payload JSON para URL configurável.
- **Confirmação configurável**: Título, rodapé e campos personalizáveis.
- **Serviços editáveis**: Sincronização entre editor e endpoint.

#### Debug & Observabilidade
- **Timeline de trace**: Tabela `campaign_trace_events` para inspeção de execuções.
- **Trace View**: Painel de debug nos detalhes da campanha com auto-seleção do último run.
- **Correlação ponta-a-ponta**: `traceId` do dispatch ao webhook.

#### Segurança (Sentinel)
- Headers HTTP defensivos (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, etc.).
- Proteção de endpoints sensíveis (`/api/setup/*`) com API key obrigatória.
- Blindagem pós-instalação: rotas de setup desativadas após `SETUP_COMPLETE=true`.
- Validação de assinatura `X-Hub-Signature-256` no webhook Meta.
- Rotas `/api/contacts/**` exigem sessão ou API key.

#### UX & Acessibilidade
- **100+ micro-melhorias de acessibilidade**: ARIA labels, focus-visible, aria-live regions.
- **Tooltips** em todos os botões icon-only.
- **ConfirmationDialog** reutilizável para ações destrutivas.
- **Loading Skeletons** com animações escalonadas.
- **Hover Effects** com glow sutil em cards e tabelas.

#### DevTools
- **Painel ngrok**: Controle de túneis em dev com Agent API.
- **Auto-start ngrok**: Detecta e inicia automaticamente ao abrir Configurações.
- **QStash com ngrok**: Disparo de campanhas funciona em ambiente local.
- Script `npm run dev:with-ngrok` para iniciar Next.js + ngrok juntos.
- Script `npm run whatsapp:context` para gerar contexto compacto de docs.

### Changed
- Form builder agora suporta múltiplas etapas (telas).
- Preview Meta simula navegação real via `routing_model`.
- Clone de campanha usa rota `/api/campaigns/:id/clone`.
- Datas do Flow em formato `DD/MM/YYYY` com dia da semana.

### Fixed
- **Espaços preservados**: Editor não remove mais espaços em títulos, labels e botões.
- **Confirmação sem duplicação**: Webhook não reempilha campos do resumo.
- **Fallback de confirmação**: Busca por `flow_token`, `message_id` ou `from_phone`.
- **Publish de flows dinâmicos**: Remoção de metadados internos (`__editor_*`, `__builder_id`).
- **Chave pública Meta**: Parser corrigido para `data.data[0]`.
- **Health check criptografado**: Ping do endpoint agora retorna resposta encriptada.
- **Build errors**: 6+ erros de TypeScript corrigidos.

---

## [2.0.0] - 2025-12-13

### Added
- Base do template **SmartZap v2** com Next.js (App Router), React e Tailwind.

- Dashboard (área autenticada) com visão de métricas e status do sistema.

- **Contatos**
  - CRUD completo (rotas `/api/contacts`, `/api/contacts/[id]`).
  - Importação via CSV (`/api/contacts/import`) e estatísticas (`/api/contacts/stats`).
  - Tags, notas e **campos personalizados** (rotas `/api/custom-fields`).
  - UI de **edição rápida** de contato no contexto de campanhas (`ContactQuickEditModal`).
  - Controle de cache em rotas para reduzir retorno de dados obsoletos ("flash-back").

- **Campanhas**
  - CRUD/listagem/detalhes (`/campaigns`, `/campaigns/[id]`, `/api/campaigns`, `/api/campaigns/[id]`).
  - Detalhes com **estatísticas de mensagens** e visão de entregas/leitura/falhas.
  - Disparo em massa (`/api/campaign/dispatch`) e workflow (`/api/campaign/workflow`).
  - Reenvio e tratamento de mensagens puladas (`/api/campaigns/[id]/resend-skipped`).
  - Pré-checagem (pre-check) para contatos/variáveis antes do disparo (`/api/campaign/precheck`).

- **Templates**
  - Listagem/detalhes/criação/remoção em lote (`/api/templates`, `/api/templates/[name]`, `/api/templates/create`, `/api/templates/bulk-delete`).
  - Projetos/fábrica de templates (`/api/template-projects`, sync, itens).
  - Validação/contrato de templates do WhatsApp e utilitários de consistência.

- **IA**
  - Rotas para geração de templates com IA (`/api/ai/generate-template`, `/api/ai/generate-utility-templates`).

- **Configuração & Setup guiado**
  - Wizard e rotas de bootstrap/migração/validação de ambiente (`/setup` e `/api/setup/*`).
  - Rotas de settings para credenciais e parâmetros do app (`/api/settings/*`).
  - Gestão de contato de teste (`/api/settings/test-contact`).

- **Integrações & Operação**
  - Webhook (`/api/webhook`) e endpoints de diagnóstico (`/api/webhook/info`, `/api/health`, `/api/system`).
  - Rotas de uso/limites e alertas de conta (`/api/usage`, `/api/account/alerts`, `/api/account/limits`).
  - Integração com Vercel (info/redeploy) (`/api/vercel/*`) e config de deploy (`vercel.json`).
  - Suporte a phone numbers do WhatsApp (`/api/phone-numbers/*`).

- Banco de dados **Supabase** (Postgres) com schema/migration consolidada e índices para:
  - `campaigns`, `contacts`, `campaign_contacts`, `templates`, `settings`, `account_alerts`, `template_projects`, `template_project_items`, `custom_field_definitions`.
  - Estratégia de "snapshot" de contato por campanha (ex.: email/custom_fields no momento da campanha).

- Funções RPC no Postgres:
  - `get_dashboard_stats()` para estatísticas agregadas.
  - `increment_campaign_stat(campaign_id_input, field)` para incremento atômico de contadores.

- Realtime habilitado via `supabase_realtime` (publication) para entidades principais (campanhas, contatos, itens de campanha, alertas, campos personalizados).

- Autenticação com **multi-sessão** e gestão de tokens de sessão.

- Qualidade/DevEx
  - Lint com **ESLint** (Next.js + TypeScript).
  - Testes com **Vitest** (configuração inicial para unit/integration).
  - Scripts/utilitários diversos em `scripts/` (auditoria/checagens/migrações auxiliares) e relatórios em `test-results/`.

### Changed
- Atualização do `@upstash/workflow` para `0.3.0-rc` e ajuste de `overrides` para `jsondiffpatch`.
- Remoção de configuração de headers CORS do `next.config.ts` (centralizando políticas na borda/infra quando aplicável).
- Melhoria de cache/controle de staleness em rotas de contatos (cabeçalhos) para reduzir "flash-back" de dados.
- Ajustes na visualização de campanha para considerar status **SKIPPED**.
- Refactors de organização/legibilidade e ajustes de fluxo em rotas (ex.: atualização de contatos e campos personalizados).
- Campanhas: atualização de lógica para **anexar `campaign_id`** em updates relacionados a contatos e **filtrar updates inválidos**.

### Fixed
- Correções de tipos/valores nulos para timestamps de campanhas (ex.: `completedAt` indefinido → `null`).
- Correções no pre-check (`precheckContactForTemplate`) para diagnosticar valores faltantes com mais precisão.
- Melhorias no tratamento de erro do `contactService` em operações de leitura.
- Correção de import de rotas para o tipo correto.

### Removed
- Remoção de dependência do `@google/genai` do `package.json`.
- Remoção de alguns testes/unitários e artefatos auxiliares (mantendo a base do template mais enxuta).
- Remoção do diretório `.tmp/` (conteúdos de referência, specs e testes avançados que não fazem parte do "core" do template educacional).

---

[Unreleased]: https://github.com/thaleslaray/smartzap/compare/885be45...HEAD
[2.0.0]: https://github.com/thaleslaray/smartzap/compare/8505c0f...885be45
