## Why

Hoje o FaculDoug só avisa dentro do próprio app: o sino em `/app/notificacoes` lê `GET /api/notifications` a cada 60 s, e só com a aba aberta. Quem não abre o app perde o prazo de amanhã, a tarefa nova, a nota que saiu e a mensagem direta no Chat. O servidor já sincroniza cada aluno em segundo plano, sem navegador aberto (Moodle e GURI a cada 30 min, Google a cada 5 min), e já grava o que é novo com deduplicação. Falta o canal que leva o aviso até o aparelho do aluno com o app fechado. O operador escolheu Web Push padrão (service worker e VAPID, sem serviço pago) e aprovou sete tipos de aviso e os protótipos de cada um em `docs/designs/inbox/push-*.html`.

## What Changes

- **Canal Web Push sem dependência nova:** o core ganha a criptografia `aes128gcm` (RFC 8291) e o cabeçalho VAPID (RFC 8292) sobre WebCrypto. O servidor envia direto aos serviços de push dos navegadores (Google, Mozilla, Apple e Microsoft), só para endpoints dessa lista.
- **Chave VAPID fora do repositório:** um arquivo PEM gerado na VPS com `openssl`, entregue ao app por `LoadCredential` (`FACULDOUG_VAPID_KEY_FILE`). Sem a chave, o push fica desligado e a página diz isso.
- **Inscrições por aparelho:** tabela nova no registro, uma linha por endpoint, ligada ao aluno com exclusão em cascata. Um endpoint pertence a um aluno só. Inscrição recusada com 404 ou 410 é apagada. "Sair" apaga a inscrição do aparelho, e "Sair de todos os aparelhos" apaga todas.
- **Os sete tipos de aviso aprovados**, com títulos, corpos, ações, tags e destinos dos protótipos aprovados:
  1. prazo de tarefa do Moodle, 24 h e 2 h antes, só se não entregue;
  2. tarefa ou avaliação nova;
  3. nota nova (Moodle ou GURI), nunca com o valor;
  4. livro do Pergamum vence amanhã, sem o título do livro;
  5. mensagem direta nova no Chat, com remetente e corpo neutro, sem aviso com o app aberto e visível;
  6. resumo da manhã às 7 h;
  7. conexão parada.
- **Biblioteca (aviso 4):** uma conta do Meu Pergamum por aluno. O login do app também entra no Pergamum com a mesma matrícula e senha, e só o refresh token (rotativo) vai para o cofre. Os empréstimos sincronizam em segundo plano, um por vez por aluno. "Renovar" só a pedido do aluno, na página, com confirmação; testes automatizados nunca renovam de verdade.
- **Detecção sem duplicar:** a sincronização grava eventos de push (`push_events`) na mesma transação em que detecta a novidade, com chave de deduplicação. Os avisos por horário usam marcas (`push_marks`). Um despachante por aluno agrupa o que está pendente num aviso por tipo.
- **Página nova "Avisos no celular"** em `/app/push`, no menu logo abaixo de Configurações: ativar ou desativar neste aparelho, aparelhos inscritos, um interruptor por tipo, trecho da mensagem do Chat (desligado por padrão), horário de silêncio e "Enviar teste". Ela explica o caso do iPhone fora da Tela de Início, do navegador sem suporte, da permissão negada e do servidor sem chave. O visual está em `docs/designs/inbox/notificacoes.html`, aprovado junto com esta change.
- **Service worker mínimo** em `/sw.js`: mostra o aviso e trata o toque. Não intercepta requisições e não guarda nada em cache. A CSP da página passa a aceitar worker da própria origem.
- **Selo do Android:** `badge-96.png`, monocromático, com as três formas da logo.
- **Destinos que faltavam:** `/app/calendario?dia=AAAA-MM-DD` abre o dia, e `/app/configuracoes#google` rola até a Conta Google.

## Non-Goals

- Renovação automática ou direto pela notificação: o aviso só abre a página com a confirmação.
- WhatsApp, e-mail ou SMS como canal.
- Aviso de e-mail novo, convite da Agenda, falta, frequência em risco, popup do Moodle e mensagem de grupo do Chat.
- Funcionamento offline, cache de páginas, instalação forçada do PWA ou qualquer handler `fetch` no service worker.
- Login em segundo plano no Moodle ou no GURI. Sem senha guardada, sessão expirada só volta com o aluno entrando de novo.
- Reenvio de aviso que o serviço de push recusou por falha passageira.
- Escrever no Moodle, no GURI, no Gmail ou no Chat reais. "Marcar como lida" só grava o estado local da conversa no app.

## Evidence And Scope

| Evidence | Status | Implication |
|---|---|---|
| `apps/web/src/lib/queries.ts:113-114`, `NotificationToaster.tsx:7-30`: aviso ao vivo é polling de 60 s | VERIFIED | Sem push, nada chega com o app fechado. |
| Busca por `serviceWorker`, `PushManager`, `vapid` e `web-push` em `apps/` e `packages/`: nenhum resultado | VERIFIED | Tudo é novo. Não há dependência de push no lockfile. |
| `apps/server/src/public-headers.ts:37` (`worker-src 'none'`), fixado em `public-headers.test.ts:48,54` e em `openspec/changes/harden-public-surface/specs/public-surface/spec.md:36` | VERIFIED | A CSP muda para `worker-src 'self'`. É drift registrado contra a spec da harden (design §4.3). |
| `apps/server/src/students.ts:126-136` e `context.ts:240`: todos os alunos com termos atuais são abertos na subida, e o sync roda enquanto houver sessão salva | VERIFIED | O despachante roda sem navegador aberto. |
| `apps/server/src/context.ts:124` e `docs/arquitetura.md` §6: sessão recusada pausa a fonte, os cookies são anulados e não há login em segundo plano | VERIFIED | Os avisos do Moodle e do GURI param quando a sessão cai. O aviso 7 avisa o aluno (design §3). |
| `packages/core/src/db/repositories/notifications.ts:21-28`: `insertNotification` faz `ON CONFLICT(dedupe_key) DO NOTHING` | VERIFIED | O padrão de deduplicação é reaproveitado em `push_events` e `push_marks`. |
| `packages/core/src/sync/moodle-sync.ts:247-264`: atividade nova só gera aviso com `contents_synced_at` já preenchido | VERIFIED | O primeiro sync de uma cadeira não gera enxurrada. |
| `packages/core/src/sync/moodle-sync.ts:324-340`: o status anterior da tarefa está à mão quando a nota é lida | VERIFIED | A nota nova do Moodle compara `grade` anterior e atual. |
| `packages/core/src/sync/guri-sync.ts:225-227` e `repositories/academic.ts:96-104`: o Histórico substitui `academic_attempts` sem diff | VERIFIED | É preciso comparar as notas antes de substituir (design §6.3). |
| `packages/core/src/pergamum/client.ts:1,144,163,170`: só busca pública, "sem login nem credencial" | VERIFIED | O empréstimo pede um cliente novo do Meu Pergamum (design §16). |
| Sondagem de 2026-12-16: `POST /api/login` com matrícula e senha da Unipampa devolve access JWT de 7200 s e refresh opaco que roda a cada uso; `titulos-pendentes` responde 200 | VERIFIED (login real do operador) | O servidor checa empréstimos em segundo plano sem guardar a senha (design §16.1). |
| `packages/core/src/google/chat.ts:251-259`: mensagens novas por espaço, sem a primeira busca e sem as do próprio aluno | VERIFIED | O DM nasce no mesmo ponto, só para `DIRECT_MESSAGE`. |
| `packages/core/src/sync/engine.ts:98-106` e `google/sync.ts:107-112`: pausa por credencial e `reconnect_required` | VERIFIED | Base do aviso 7. Não existe contador de falhas seguidas; ele é calculado de `sync_runs`. |
| `apps/server/src/config.ts:64`: Google a cada 5 min | VERIFIED | Mensagem direta chega em até cerca de 5 min. |
| `docs/guia-de-configuracao.md:287` (`ufw default allow outgoing`) e `deploy/vps/faculdoug.service` sem `IPAddressDeny` | VERIFIED | A VPS alcança os serviços de push pela porta 443. |
| WebKit (webkit.org/blog/13878): Web Push no iOS só no app da Tela de Início, iOS 16.4 ou mais novo, permissão pedida em gesto do usuário | VERIFIED (fonte externa) | A página explica o caminho no iPhone. |
| MDN browser-compat-data: Safari não suporta `actions`, `badge`, `requireInteraction` nem `renotify` | VERIFIED (fonte externa) | No iPhone, o toque leva ao destino e as ações não aparecem. |
| RFC 8030: `TTL` obrigatório, `Topic` com até 32 caracteres, 404 e 410 para inscrição morta, corpo até 4096 bytes nunca recebe 413 | VERIFIED (fonte externa) | Define os cabeçalhos e a limpeza (design §5). |

## Impact

- Capability nova: `push-notifications`.
- Código afetado:
  - core: módulo `push/` (criptografia, VAPID, textos, planejamento), migração M14, repositório de push, ganchos em `moodle-sync.ts`, `guri-sync.ts` e `google/chat.ts`, e o helper de aulas do dia exportado de `queries/calendar.ts`;
  - server: chave VAPID em `config.ts`, migração R2 do registro, `push/` (envio, inscrições, despachante, presença), rotas `/api/push/*`, ganchos em `context.ts`, `google/account.ts`, `routes/session.ts`, CSP em `public-headers.ts` e o cabeçalho próprio de `/sw.js`;
  - web: `public/sw.js`, `public/badge-96.png`, página `/app/push`, menu (`AppShell.tsx`, `nav.ts`, `screen.ts`), `router.tsx`, `lib/api.ts`, `lib/queries.ts`, `?dia=` no calendário e `#google` em Configurações;
  - Pergamum: cliente `pergamum/account.ts` no core, cofre `pergamum-token`, `PergamumLoans` e `pergamumLock` no servidor, rotas `/api/library/*`, página de empréstimos (`LibraryPage`) e mock do Meu Pergamum;
  - mock: serviço de push fictício em `mock-unipampa`;
  - docs: `docs/arquitetura.md`, `docs/guia-de-configuracao.md`, `docs/brand/README.md`, `openspec/project.md`.
- Banco: migração M14 na base de cada aluno (3 tabelas: `push_events`, `push_marks` e `library_loans`) e R2 no registro (1 tabela). Não há dado a migrar.
- Operação: o operador gera a chave VAPID na VPS, acrescenta `LoadCredential` à unidade e reinicia o app (design §13). Sem esse passo, o deploy automático sobe o código com o push desligado.
- Dependências: nenhuma nova.
