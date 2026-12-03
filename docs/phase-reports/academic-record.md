# R1: Histórico acadêmico na Grade e nas Horas

Change `add-academic-record`, etapa única R1, na branch `academic-record`. Fingerprint aprovado: `sha256:6d4731e7ff13a37f5e5082a09c792e9292f8f13c741ba5fef1a7caf28466d735`. O fingerprint aprovado original bateu antes de começar (método normalizado: CRLF vira LF e `[x]` vira `[ ]` no `tasks.md`).

Todo acesso ao GURI foi contra o mock. Os fixtures novos são inventados: aluno "ALUNO TESTE", matrícula `0000000000`, CPF `000.000.000-00`, "DOCENTE FICTÍCIO", códigos `AL9001`/`AL9002`/`90001`–`90004` e médias. Não abri o app real (porta 4318), não usei o chaveiro nem o diretório de dados dele e não rodei `pnpm smoke:live`. Não entrou nenhuma dependência nova: `package.json` e `pnpm-lock.yaml` ficaram como estavam. R1.A (verificação real) ficou para o auditor.

**Base da branch.** Criei a branch a partir de `origin/spec-academic-record`, porque a spec só estava no PR #22. Depois que o PR #22 entrou em `main` (`5524a2f`, já com a emenda R1.10), fiz rebase em `origin/main` sem conflito, e o commit da spec saiu do diff. Fingerprint da emenda: `sha256:41c045352ea6e97ba1f7f127ee5d524d62d303d5406b98f7e690175c891087be`. Ele bateu depois do rebase e antes do push.

Cada fatia passou por um auditor fresco dos 4 pilares (Elegância, Solidez, Eficiência e Segurança):

| Fatia | Rodada 1 | Correção |
|---|---|---|
| S1: R1.1 | PASS, 2 LOW sem ação | — |
| S2: R1.2–R1.4 | PASS, 3 LOW (residuais abaixo) | — |
| S3: R1.5–R1.7 | PASS, sem finding | — |
| S4: R1.8 | PASS, 1 MEDIUM (residual) e 2 LOW | LOW do axe dos selos aplicado em `6044a4e` |
| S5: R1.9 | PASS, 3 LOW | LOW do "0 / 36 h" falso aplicado em `5a345f4` |
| Final: diff completo | PASS, 1 LOW novo (`pctOf` com exigida 0 dá 100%, caso que o design não define) | — |
| R1.10 (emenda) | PASS, sem finding | — |

## Tasks

| Task | Commits | Verify |
|---|---|---|
| R1.1 Correção do aproveitamento | `e893283` | `packages/core/src/guri/parsers/parsers.test.ts:175` (fixture novo: 3 grupos, 4 solicitações, nenhum `grupo` com "Código"), `:191` (HTML mínimo inline: scenario "Layout real do aproveitamento"), `:204`; o `server.test.ts` do mock continua verde |
| R1.2 Mock: relatórios e fixtures | `7cf0007` | `packages/mock-unipampa/src/server.test.ts:229` (JSON com `redirect` para 4 e 5, GET em ISO-8859-1, multipart registrado), `:254` (as duas rotas exigem sessão), `:261` (os dois cenários, zerados por `__reset`) |
| R1.3 Parsers | `861b726` | `packages/core/src/guri/parsers/integralizacao.test.ts:21`, `:74`, `:97`, `:102`, `:122`, `:134`; `packages/core/src/guri/parsers/historico.test.ts:18`, `:46`, `:51`, `:58`, `:74`, `:81` |
| R1.4 Leitura dos relatórios | `974edfa` | `packages/core/src/guri/reports.test.ts:64` (multipart), `:78` (re-login no POST, corpo recriado), `:92` (re-login no GET), `:110`, `:118` (resposta não JSON dá `ParseError` sem GET), `:135` (redirect fora do prefixo dá `ParseError` sem GET) |
| R1.5 M9, repositório e situação | `bbf6020` | `packages/core/src/db/migrations.test.ts:12`, `:131` (M1–M9 sem perder linhas), `:150`; `packages/core/src/domain/academic-status.test.ts:15`–`:97` (os casos de design §12) |
| R1.6 Sync passo 5b | `24ad220` | `packages/core/src/sync/guri-sync.test.ts:261` (retrato gravado), `:300` (`guri-report-broken`: `parse_integralizacao`, retrato anterior mantido, Histórico regravado), `:317` (`guri-report-bad-redirect`: nenhum GET para fora; nenhum log, `sync_runs`, notificação ou `meta` com `visualizaRelatorio`) |
| R1.7 `GET /api/academic` | `b1e9fc8` | `apps/server/src/routes/academic-routes.test.ts:119` (vazio antes do sync), `:123` (proteções de `/api/*`), `:128` (`status` de `lm`/`md`/`lf`/`ap`, `courseSemester` de AL9001 = 6), `:189` |
| R1.8 Grade | `c70ec99`, `9ea1c79` (prettier), `6044a4e` (axe dos selos) | `apps/web/e2e/academic.spec.ts:20`, `:48`, `:82` (500 na rota), `:115` (axe nos dois temas e screenshots) |
| R1.9 Horas | `6044a4e`, `5a345f4` | `apps/web/e2e/academic.spec.ts:143`, `:171`, `:191`, `:211`, `:227`, `:242`; `apps/web/e2e/hours.spec.ts` continua verde |
| R1.10 Emenda: recarga depois do sync e pasta `fase-r1` no smoke | `d7ead1f` | `apps/web/src/lib/queries.test.ts:25` (`DATA_KEYS` contém `['academic']`; falhava antes da mudança); `apps/web/e2e/smoke.spec.ts` verde com `FACULDOUG_PHASE=r1` (seção Gate) |
| R1.G Gate e relatório | este relatório | seção Gate |

## Elementos fora do `.html` da Grade (design §8.1)

`docs/designs/grade-curricular/grade_curricular.html` não tem nenhum destes elementos. Eles foram acrescentados em `apps/web/src/routes/app/grade/GradePage.tsx`:

1. **`data-status` na caixa da cadeira** (`concluida`, `cursando`, `reprovada`, `nao_cursada`). O valor vem do componente de mesmo código. Não aparece nas caixas CCCG, nem enquanto `/api/academic` carrega ou quando a rota falha.
2. **Visual de reprovada.** A caixa ganha fundo `--danger-soft` e anel de 1,6 px em `--danger`, só quando não está selecionada, nem é pré-requisito, nem está bloqueada (a seleção do simulador tem prioridade). O escopo `[data-screen="grade"]` do CSS gerado não define `--danger-soft`, e esse arquivo não se edita à mão. Por isso o fallback é `color-mix(in srgb, var(--danger) 14%, var(--surface-2))`.
3. **Selo "Reprovada"** (fundo `--danger`, texto `--surface`) e **selo "Cursando"** (fundo `--accent`, texto `--accent-2`), ao lado do ponto da área (`[data-status-mark]`).
4. **Ícone `Check`** (lucide) em `--success`, com `role="img"` e `aria-label="Concluída"`.
5. **Legenda "Concluída · Cursando · Reprovada"** (`[data-status-legend]`) dentro da pílula da legenda. Só aparece quando há dados.
6. **Bloco `data-academic` no inspetor**, abaixo do cabeçalho com o semestre. Ele tem:
   - a pílula da situação ("Concluída", "Cursando", "Reprovada" ou "Não cursada");
   - a lista `data-academic-attempt`, com linhas "2024/1 · Reprovado por Frequência · Média 0,00" ou "… · Sem média";
   - "Nenhuma tentativa no histórico." quando não há tentativa;
   - "Sincronize o GURI para ver a situação desta cadeira." quando não há dados.

   O bloco não aparece nas caixas CCCG.
7. **Campo `code`** nas cadeiras de `curriculo-engenharia-de-software.ts`, com os 33 códigos de §8.1. `cccg5` a `cccg8` ficam sem código.

## Desvios e decisões

- **500 simulado no E2E** (`academic.spec.ts:82`). O `network route` do agent-browser só aborta ou responde 200 com corpo, e não tem como mandar um status. Por isso o teste troca `window.fetch` na página antes de abrir a Grade pela SPA. Assim `/api/academic` responde 500 de verdade, nas duas tentativas do `retry: 1`.
- **Ajustes em testes que já existiam.** São consequência direta do fixture de aproveitamento que design §9 prescreve (3 grupos e 4 solicitações no lugar de 1 e 1):
  - `apps/server/scripts/smoke-output.test.ts`: `guri.hours.groups=1` passa a 3;
  - `apps/server/src/routes/queries.test.ts`, `GET /api/hours`: grupos e solicitações novos;
  - `packages/core/src/sync/guri-sync.test.ts`: `hour_groups` e `hour_requests` novos;
  - `apps/web/e2e/hours.spec.ts`: o total sem meta passa de "60 h aprovadas" a "80 h aprovadas", e a solicitação `A1` passa a `90001`.

  As asserções continuam exatas.
- **`packages/core/src/db/migrations.test.ts`.** Os testes anteriores esperavam `schema_version` 8 e passaram a esperar 9.
- **Arquivos fora da lista do design §3:**
  - `packages/core/src/guri/parsers/util.ts` ganhou `decimalIn`, usado pelos dois parsers novos;
  - `packages/core/src/index.ts` ganhou os exports dos módulos novos.
- **Total do "Pra se formar".** Mostra "{vencida} / {exigida} h · Faltam {max(0, exigida − vencida)} h para se formar", com as somas das seis linhas.
- **ACG por grupo.** Os grupos I a IV aparecem sempre, e "Outros grupos" só quando algum grupo que não é ACEE fica sem casar. O bloco só aparece depois de `/api/hours` carregar.
- **Commit de estilo `9ea1c79`.** Rodei o prettier nos arquivos novos e no `GradePage.tsx`, que já estava formatado em `main`. Os arquivos que já não passavam no prettier em `main` (`HoursPage.tsx`, `client.ts`, `guri-sync.ts`) não foram reformatados.

## Residuais conhecidos

- **500 simulado no E2E.** O caso "rota falhando" da Grade (`academic.spec.ts:82`) troca `window.fetch` na página, porque o agent-browser não devolve status HTTP. O 500 é real do ponto de vista do front (`request()` vê `res.ok = false`), mas não passa pelo servidor. A query `['academic']` continua inline nas duas telas (S5, LOW).
- **Histórico com dado estranho.** Uma tentativa com período sem ano ou com C.H. não numérica é descartada em silêncio, sem `ParseError` (S2, LOW). O design só manda descartar a tentativa sem a linha de período.
- **Integralização com total vazio.** Um total com "vencida" vazia ou não numérica derruba a Integralização com `ParseError` (fail-fast). Na sondagem, todas as linhas eram numéricas (S2, LOW).
- **Redirect validado só pelo texto.** O prefixo do `redirect` é conferido só pela string. Um 3xx no GET do relatório ainda é seguido pelo fetch-client, como em toda página do GURI. O cookie só vai para o host dono dele (S2, LOW).
- **Erro de rede nos relatórios.** Um erro de rede (`HttpTransportError`) na leitura dos relatórios sobe e encerra a sincronização do GURI com `network`, como design §10 manda ("os outros erros sobem").
- **Exigida zero.** Em `HoursPage.tsx`, `pctOf` devolve 100 quando a exigida é 0 ou menor, caso que o design não define (revisor final, LOW).
- **Sombra no hover.** O anel inline da caixa reprovada substitui a sombra de hover da caixa (S4, LOW, aceito).

## Emenda R1.10 (auditoria de 03/12/2026)

A primeira execução do gate (02/12/2026) parou em `apps/web/e2e/smoke.spec.ts:24-25`. O regex só aceitava as pastas `fase-<n>` e `fase-g<n>`, e o `FACULDOUG_PHASE=r1` grava em `fase-r1`. Registrei o PARKED e parei. A emenda R1.10 (design §15, PR #22) resolveu isso e um segundo ponto:

- o regex passa a ser `fase-(?:\d+|[gr]\d+)`;
- `['academic']` entra em `DATA_KEYS` (o residual MEDIUM do S4). Assim a Grade e as Horas recarregam quando uma sincronização termina, sem trocar de tela.

## Gate (`FACULDOUG_PHASE=r1`, uma execução depois da emenda)

Rodei a cadeia completa uma vez, de 16:49 a 17:55 de 03/12/2026, com `FACULDOUG_PHASE=r1`, depois do rebase e do commit `d7ead1f`:

| Passo | Resultado |
|---|---|
| `pnpm lint` | verde |
| `pnpm typecheck` | verde |
| `pnpm test` | verde (62 arquivos, 843 testes) |
| `pnpm build` | verde |
| `pnpm --filter @faculdoug/web check:chunks` | verde |
| `pnpm e2e` | verde (25 arquivos, 170 testes, `smoke.spec.ts` incluído) |
| `pnpm check:secrets` | verde |

## Screenshots

Ficam em `docs/phase-reports/fase-r1/`. Os da etapa são `grade-situacao-{light,dark}.png`, `horas-formatura-{light,dark}.png` e `horas-formatura-390-{light,dark}.png`. Os demais vêm do gate completo.

## Para o auditor (R1.A)

- Sincronizar contra a conta do aprovador e conferir:
  - a Grade mostra as reprovações reais em vermelho;
  - as Horas mostram os totais reais (ACG 360/0, ACEE 60/60, CCCG 480/60, obrigatórias 1920/1440, TCC 240/0, estágio 240/0, ACEV 300/195 na sondagem) e as CCCGs;
  - o card "Horas complementares" do Início não tem mais o grupo falso.
- Conferir o texto real das linhas de seção da Integralização contra os prefixos de §4.2, e as linhas "Código / Atividade" e "Período" do Histórico.

## Verificação real (R1.A, auditoria de 03/12/2026)

Rodei o código da branch na porta 4318 com o chaveiro e o diretório de dados do app real. O aprovador fez o login, e a sincronização do GURI terminou com `ok: true`, sem `errorCode`. A M9 foi aplicada ao banco real. O código do main (M1–M8) continua abrindo esse banco, porque o laço de migrations só avança.

- `GET /api/academic`: 36 componentes (23 concluídos, 3 em curso, 4 reprovados, 6 não cursados) e os 7 totais iguais aos da sondagem. Os prefixos de seção de §4.2 e as linhas do Histórico casaram com o texto real. Nenhum componente ficou sem seção, e as 2 CCCGs vieram com `kind` `cccg`.
- Grade: as 33 caixas obrigatórias ganharam `data-status`. As 4 reprovações reais aparecem em vermelho, com o selo "Reprovada". O inspetor mostra a tentativa com período, situação do GURI e média. As caixas CCCG ficaram sem situação.
- Horas: "Pra se formar" mostra os totais reais e o total que falta (1560 / 3300 h). A lista CCCG mostra a cadeira em curso com "6º semestre · 2026/2" e a de inverno com "Período Letivo Especial - Inverno/2026". O quadro "ACG por grupo" mostra os quatro grupos com 0 h.
- Início: o card "Horas complementares" mostra só o grupo "ACEE - Unipampa Cidadã" (60 h). O grupo falso sumiu, e `/api/hours` devolve 1 grupo e 1 solicitação.

Os screenshots da conta real não entraram no repositório, porque têm dados pessoais.
