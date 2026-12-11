## Why

Hoje o faculdoug guarda a senha institucional do aluno para entrar sozinho no Moodle e no GURI quando a sessão expira (`apps/server/src/credentials.ts:64-72`, `packages/core/src/moodle/client.ts:99-107`, `packages/core/src/guri/client.ts:67-75`). Na VPS ela fica num cofre cifrado cuja chave mora na mesma máquina. O professor responsável condicionou a hospedagem na VM do campus a duas coisas: o sistema para de guardar senhas e passa a guardar só sessões, e a nova arquitetura é homologada antes. Além disso, o servidor atende um único aluno: um banco, um par de clientes, uma conta Google, e "Sair e apagar dados" apaga a instância inteira (`apps/server/src/context.ts:41-63`, `:216-270`).

Esta change entrega um faculdoug multiusuário que mantém tudo o que existe hoje (GURI, Moodle com entrega de trabalho, Google com e-mail, Chat e Agenda, RU, biblioteca, anotações) para qualquer aluno que entrar, sem guardar senha de ninguém. A homologação acontece na VPS atual com o operador e quatro alunos convidados, antes da VM do campus.

## What Changes

- **Sessão no lugar da senha.** O login usa a senha uma vez, entra no Moodle e no GURI e a descarta. O servidor guarda só os cookies de sessão, cifrados por aluno. Não há mais re-login automático: sessão expirada pausa a fonte, avisa o aluno e pede login de novo. **BREAKING** para quem dependia do re-login silencioso.
- **Sem senha em lugar nenhum.** Saem o chaveiro do sistema, o modo `memory`, a entrada `unipampa` do cofre e a instalação local para usuário final (autostart Windows/Linux). A senha antiga guardada é apagada na primeira inicialização da versão nova.
- **Multiusuário.** Cada aluno tem conta no app (identificada pela matrícula), banco SQLite próprio, cofre próprio com chave derivada e um cookie de sessão do app de 30 dias. As rotas de aluno rodam num app Hono por aluno, montado sobre o contexto daquele aluno.
- **Termos de uso** aceitos antes de qualquer dado ser guardado, com exclusão automática da conta após 180 dias sem uso.
- **Limite de tentativas de login**: 5 falhas por matrícula em 15 minutos e 20 por IP.
- **"Sair"** encerra as sessões e mantém os dados. **"Sair e apagar dados"** apaga só a conta daquele aluno.
- **Entrega de trabalho com sessão expirada** abre o re-login dentro do próprio diálogo e continua sem perder o arquivo escolhido.
- **Conta de administrador** separada, criada por linha de comando, com senha e TOTP. Ela vê só a lista de alunos (matrícula, cadastro, último acesso), pode excluir alunos e vê o estado do servidor. Nenhuma tela ou rota do admin mostra dados de aluno.
- **Google com um cliente OAuth Web único** configurado pelo administrador. O aluno só clica em "Conectar Google", sem console e sem colar endereço.
- **Dados públicos compartilhados**: o cardápio do RU é buscado uma vez para todos, e o cache da biblioteca é um só.
- **Sem backup de dados de aluno** feito pelo app. O backup diário e as suas unidades saem.
- **Chave mestra** única do servidor, fora do diretório de dados, entregue pelo systemd.

## Non-Goals

- Mover para a VM do campus. Exposição pública na porta 443, Caddy e certificado próprio ficam para uma change seguinte, depois da homologação.
- Escala para o campus inteiro. A change suporta dezenas de alunos com todos os contextos abertos; fechamento de contextos ociosos e fila para milhares de alunos ficam para a change do campus.
- SSO institucional ou serviço web móvel do Moodle.
- Aplicativo Android e lembretes por WhatsApp.
- Recuperar dados de um aluno excluído.
- Painel de administrador com qualquer dado acadêmico, de e-mail ou de anotação do aluno.

## Evidence And Scope

| Evidência | Status | Implicação |
|---|---|---|
| Moodle: sessão parada expira em 14400 s; `core_session_time_remaining` lê sem renovar; logout encerra só aquela sessão (medição na VPS em 2026-12-10) | VERIFIED | O sync de 30 min mantém a sessão viva; o logout remoto do Moodle funciona |
| GURI: sessão parada viva em 300 min; página informa `TEMPO_SESSAO_TOTAL=14400`; `ptl/sistema/logout` não invalidou a sessão numa medição | VERIFIED | Keep-alive do sync basta; "Sair" do GURI só garante o apagamento local |
| GURI e Moodle vivos por 18 h com uso a cada 30 min, inclusive na janela de manutenção | VERIFIED | Não há teto de duração curto que derrube a sessão |
| Sessões concorrentes aceitas nos dois sistemas; cookie serializado e restaurado em cliente novo funciona; Moodle devolve `sesskey` e `userId` com `GET /my/` só com o cookie | VERIFIED | Restaurar a sessão depois de reinício ou deploy é possível sem senha |
| Cookies só em memória, `HttpClient` sem exportação (`packages/core/src/http/fetch-client.ts:38`, `http/types.ts:22-25`) | VERIFIED | Exportar e importar o jar é trabalho novo |
| `POST /api/session` só entra no Moodle (`apps/server/src/routes/session.ts:31`); o GURI só entra no sync (`packages/core/src/sync/guri-sync.ts:79`) | VERIFIED | O login passa a entrar nos dois |
| `SessionExpired` não pausa a fonte (`packages/core/src/sync/engine.ts:55`, `:79-84`) | VERIFIED | Novo código de pausa `session_expired` |
| Entrega lê a senha guardada (`apps/server/src/routes/assignments.ts:41-47`); o arquivo escolhido vive em `useState` do diálogo (`apps/web/src/components/app/SubmissionDialog.tsx:119`) | VERIFIED | Re-login dentro do diálogo |
| Rotas fecham sobre um `ctx` único; `wipeData` apaga `dataDir` inteiro (`apps/server/src/app.ts:30-46`, `context.ts:228-270`) | VERIFIED | App por aluno sobre um contexto por aluno |
| RU grava na base do aluno (`apps/server/src/ru-menu.ts:40`); alertas do servidor vão para a base do aluno (`context.ts:209-214`) | VERIFIED | RU buscado uma vez e gravado em cada base; alertas vão para o registro global |
| Google aceita só cliente `installed` e fluxo loopback/colar (`apps/server/src/google/credentials.ts:130-142`, `google/account.ts:197-230`) | VERIFIED | Cliente Web, callback `GET /api/google/callback` |
| Cliente Web `faculdoug-web` criado no projeto Interno, com retorno `https://<origem>/api/google/callback` aceito pelo console (2026-12-10) | VERIFIED | Nenhum pedido extra ao admin do Workspace para o piloto |
| `tailscale serve` substitui o `X-Forwarded-For` pelo IP de tailnet do cliente e descarta o valor forjado (medição em 2026-12-11) | VERIFIED | A chave de IP do limite usa esse header quando a conexão vem de loopback |

## Impact

- Capabilities novas: `unipampa-session`, `student-accounts`, `admin-console`, `google-connection`, `server-operations`.
- Código: `packages/core` (HTTP, clientes Moodle/GURI, sync, erros, notificações), `apps/server` (quase todo: contexto, rotas de sessão, entrega, Google, servidor, cofre, novo registro, admin, CLI), `apps/web` (login, termos, banners, entrega, configurações, área admin), `packages/mock-unipampa`, `deploy/vps`, `scripts`, docs.
- Banco: novo `registry.db` global; cada aluno em `users/<id>/faculdoug.db` com as migrações atuais, sem mudança de schema da base do aluno.
- Operação: unidade systemd nova (chave mestra), remoção das unidades de backup, migração única da instalação atual, chave antiga destruída. A Fase S sai pelo deploy automático; a Fase M exige o roteiro manual da seção 12.6 do design.
