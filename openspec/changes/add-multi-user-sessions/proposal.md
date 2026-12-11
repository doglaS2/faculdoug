## Why

A fase S (change `add-session-only-auth`, release #60) tirou a senha do disco. Hoje o faculdoug guarda só os cookies de sessão da Unipampa e pausa a fonte quando a sessão expira. O servidor, porém, ainda atende um aluno só: um banco, um par de clientes, uma conta Google. "Sair e apagar dados" apaga a instância inteira (`apps/server/src/context.ts:262-311`) e uma matrícula diferente apaga os dados da anterior (`apps/server/src/routes/session.ts:82-83`).

O professor responsável aceita hospedar o faculdoug na VM do campus para vários alunos, sem senha guardada. Antes disso, a arquitetura multiusuário precisa ser homologada na VPS atual com o operador e quatro alunos convidados. Esta change entrega esse faculdoug multiusuário. Ela mantém por aluno tudo o que existe hoje: GURI, Moodle com entrega de trabalho, Google com e-mail, Chat e Agenda, RU, biblioteca e anotações.

## What Changes

- **Multiusuário.** Cada aluno tem uma conta no app, identificada pela matrícula, num registro global (`registry.db`). Cada conta tem banco SQLite próprio e cofre próprio, com chave derivada por HKDF de uma chave mestra única. O cookie `faculdoug_session` vale 30 dias desde o último uso. As rotas de aluno rodam num app Hono por aluno, montado sobre o contexto daquele aluno.
- **Termos de uso** aceitos antes de qualquer dado ser guardado. Uma conta sem uso por 180 dias é excluída automaticamente.
- **Limite de tentativas de login**: 5 falhas por matrícula em 15 minutos e 20 por IP, reservadas antes de contatar o Moodle e o GURI.
- **"Sair"** encerra as sessões daquele navegador e mantém os dados. **"Sair e apagar dados"** apaga só a conta daquele aluno.
- **Conta de administrador** separada, criada por linha de comando, com senha e TOTP. Ela vê só a lista de alunos (matrícula, cadastro, último acesso), pode excluir alunos, vê o estado e os avisos do servidor e configura o cliente Google. Nenhuma rota do admin abre dados de aluno.
- **Google com um cliente OAuth Web único** configurado pelo administrador. O aluno só clica em "Conectar Google" e volta pela rota `/api/google/callback`. Saem o listener loopback e o "colar endereço". **BREAKING** para a conta Google atual, que precisa ser conectada de novo.
- **Dados públicos compartilhados**: o cardápio do RU é buscado uma vez para todos, e o cache da biblioteca é um só.
- **Só servidor**: saem o chaveiro do sistema (`@napi-rs/keyring`), os modos `keyring` e `memory` e a instalação local para usuário final. **BREAKING** para instalação local.
- **Sem backup de dados de aluno** feito pelo app: o backup diário e as unidades dele saem.
- **Migração da instalação atual**: a base do operador vira a primeira conta. O deploy segue um roteiro manual com cópia pré-M e rollback.

## Non-Goals

- Tudo o que a fase S já entregou (login nos dois sistemas, sessões restauradas, pausa `session_expired`, re-login na entrega, "Sair") muda só para funcionar por aluno.
- Mover para a VM do campus. Exposição na porta 443, Caddy e certificado próprio ficam para uma change seguinte, depois da homologação.
- Escala para o campus inteiro. Esta change abre todos os contextos e serve dezenas de alunos; fechar contextos ociosos fica para a change do campus.
- SSO institucional ou serviço web móvel do Moodle.
- Recuperar dados de um aluno excluído; exportar ou importar dados.
- Painel de administrador com qualquer dado acadêmico, de e-mail ou de anotação do aluno.
- Anexos no Chat e no Gmail (change `add-chat-mail-attachments`, pausada).

## Evidence And Scope

| Evidência | Status | Implicação |
|---|---|---|
| Rotas fecham sobre um `ctx` único (`apps/server/src/app.ts:25-58`); `createContext` abre `<dataDir>/faculdoug.db` (`context.ts:75-80`, `:202-244`) | VERIFIED | Um contexto por aluno e um app por aluno |
| `wipeData` apaga o banco inteiro (`context.ts:262-311`); troca de matrícula apaga os dados (`routes/session.ts:82-83`) | VERIFIED | Exclusão por aluno; sem apagar outros |
| Sessões guardadas em `SessionStore` com modos `keyring`, `memory` e `file` (`credentials.ts:32-104`); cofre em arquivo AES-256-GCM (`file-vault.ts:1-119`) | VERIFIED | O cofre em arquivo vira o único armazenamento, por aluno e com chave derivada |
| Google aceita só cliente `installed` (`google/credentials.ts:130-143`) com fluxo loopback ou colar (`google/account.ts:197-230`, `google/loopback.ts`) | VERIFIED | Cliente Web global e callback `GET /api/google/callback` |
| Cliente Web `faculdoug-web` criado no projeto Interno, com retorno `https://<origem>/api/google/callback` aceito pelo console (2026-12-10) | VERIFIED | Nenhum pedido extra ao admin do Workspace para o piloto |
| RU grava na base do contexto (`ru-menu.ts:40`); alertas do servidor vão para a base do aluno (`context.ts:250-255`) | VERIFIED | RU buscado uma vez e gravado em cada base; alertas vão para o registro |
| `tailscale serve` desta VPS substitui o `X-Forwarded-For` pelo IP de tailnet do cliente (medido em 2026-12-11) | VERIFIED | A chave de IP do limite usa esse header quando a conexão vem de loopback |
| Não há tratamento de `SIGTERM`/`SIGINT` (`main.ts:128-131`) | VERIFIED | Desligamento ordenado fecha todos os contextos |
| CI roda lint, typecheck, test, build e secrets, sem E2E (`.github/workflows/checks.yml:12-26`); o auto-deploy só publica com CI verde (`deploy/vps/auto-deploy.ts:237-249`) | VERIFIED | O teste de isolamento roda no `pnpm test` |
| `agent-browser 0.14.0` tem `cookies set <nome> <valor> --url --httpOnly` (verificado em 2026-12-11) | VERIFIED | O E2E injeta o cookie do aluno no navegador |

## Impact

- Capabilities novas: `student-accounts`, `admin-console`, `google-connection` e `server-operations`.
- Código:
  - `apps/server`: quase todo, incluindo contexto, rotas de sessão, Google, servidor, cofre, novo registro, admin, CLI e migração.
  - `apps/web`: login, termos, Configurações, Google, área admin e tratamento global de 401/403.
  - `packages/core`: termos e tipos da API.
  - `packages/mock-unipampa`: segundo aluno e OAuth Web.
  - Também `deploy/vps`, `scripts` e docs.
- Banco: novo `registry.db` global. Cada aluno fica em `users/<id>/faculdoug.db`, com as migrações atuais e sem mudança de schema da base do aluno.
- Operação:
  - unidade systemd com a chave mestra;
  - remoção das unidades de backup;
  - migração única da instalação atual e destruição da chave antiga;
  - deploy manual pelo roteiro da seção 13.6 do design.
