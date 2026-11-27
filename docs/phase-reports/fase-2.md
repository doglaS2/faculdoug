# Relatório da Fase 2 — GURI

- **Branch:** `fase-2-guri`, criada a partir de `main` (`c2fe6cc`).
- **Change:** `build-faculdoug-app`.
- **Fingerprint aprovado vigente:** `sha256:7bbecd7b6a6c46b900b930b98cc226f859d6aa022b04d26befb1d51d4da032f0`, depois da emenda F2.7 da auditoria (`6b68a73`), aprovada pelo aprovador. O anterior era `e13e3d51…`.
  - Recalculei sobre o working tree antes de começar, depois da emenda e depois de marcar os checkboxes; marcar não muda o valor. O método é o do contrato: arquivos do diretório da change em ordem, caminho relativo ao diretório da change, `[x]` normalizado para `[ ]` no `tasks.md`, manifesto `<sha>  <path>\n`.
  - `npx openspec validate build-faculdoug-app --strict --no-interactive` responde "Change 'build-faculdoug-app' is valid".
- **Status:** tasks F2.1–F2.7 concluídas e gate verde (F2.G1). F2.G2 (critérios de aceite) fica para o auditor e o aprovador.

## Tasks concluídas

| Task | Entrega principal | Verify |
|---|---|---|
| F2.1 | `guri/parsers/{current-term,diary-list,diary,hours,util}.ts` e tipos em `guri/types.ts`; páginas do GURI no mock (`src/guri-data.ts`, `fixtures/guri/{classes.json,hours.json,diario.html,diario-visualizar.html,meus-horarios.html,aproveitamento.html}`), servidas em bytes ISO-8859-1 | `parsers.test.ts` (20 testes) sobre as fixtures do mock em latin1 decodificadas como o cliente faz: 59/51/8 com 86.4; `Falta Justificada`; 66/67 com 100.0 e `warnings: []`; 10/8 com 9 registros, `count_mismatch`, 80.0 e 2 faltas; período 0 com `term = null`; Inverno = 3; entidade combinante em NFC; "60h" = 60; mais alt desconhecido, ausência de tabela de registros e tabela aninhada |
| F2.2 | `domain/attendance.ts` (`computeFrequencia`, `attendanceStatus`) e `domain/linking.ts` (`autoLinks`) | `attendance.test.ts`: limites 85, 84.9, 75 e 74.9; vínculo por nome normalizado; abreviação sem vínculo; dois candidatos; manual e `none` preservados; duas turmas com o mesmo nome; cadeira já vinculada não é candidata; turma ambígua que também casaria com a cadeira |
| F2.3 | migration M3, `db/repositories/guri.ts`, `sync/guri-sync.ts` (passos 1–7 de §6.11), `sync/engine.ts` com as duas fontes independentes, textos de `new_absence` e `attendance_risk` em `notification-rules.ts`; servidor passa o `GuriClient` ao `runSync`, aplica a pausa do GURI e registra `count_mismatch` só com a contagem | `guri-sync.test.ts` (15 testes, core + mock + SQLite em memória) e `sync.test.ts` no servidor: falha do GURI não impede o Moodle e o contrário; `new-absence` gera `new_absence` uma vez; `attendance-risk` leva AL9003 de atenção a risco uma vez; primeira leitura sem notificação; captcha pausa só o GURI; novo POST de sessão não limpa o captcha; `sync/resume` limpa e roda só o GURI; termo mantido quando `meusHorarios` falha. O banner de captcha está no E2E `attendance.spec.ts` |
| F2.4 | `queries/{courses,dashboard,hours,links}.ts` e rotas `GET /api/hours`, `GET/PUT /api/links`, `GET/PUT /api/settings`; frequência em `dashboard`, `courses` e `courses/:id`; turma só do GURI como `g<planoId>` com selo `sem-moodle` | `routes/queries.test.ts`: `scope=past` com a turma antiga só do GURI sem selo e sem frequência e sem duplicar a homônima; `courses/g<id>` com `sections`, `assignments` e `notes` vazios; 409 `plano_already_linked`; vínculo manual de nome divergente não duplica em `past`; cada resposta validada contra o espelho zod de `api-types.ts` |
| F2.5 | Início com a seção "Frequência"; resumo nos cards de Cadeiras; "Frequência" no Detalhe; tela Horas; Configurações → Vínculos e Metas de horas; item Horas na sidebar e na sheet "Mais" | E2E `attendance.spec.ts` (6), `hours.spec.ts` (4) e `links.spec.ts` (4): anel com 86,4%; vínculo manual faz a frequência aparecer no card e sobrevive a nova sincronização; meta de 120 h mostra "60 h aprovadas de 120 h" e a barra em 50%; axe; screenshots |
| F2.7 | Emenda da auditoria: releitura do conteúdo do Moodle quando o GURI muda o termo na mesma execução (`resyncMoodleContents`, `engine.ts`); ordem cronológica do Inverno em `past`; `{freq}` com vírgula (já era assim) | ver "Correções da auditoria" |
| F2.6 | `smoke:live` modo Fase 2 | `smoke-output.test.ts`: allowlist com `guri.term.found`, `guri.classes.all`, `guri.classes.current`, `guri.diary.parsed`, `guri.diary.count_mismatch`, `guri.hours.groups`, `links.auto` e `links.pending`; valores contra o mock; código de saída com AC1.1 e AC2.1 |

Ajustei o padrão de `FACULDOUG_PHASE` em `vitest.e2e.config.ts` para `'2'`.

## Comandos e resultados

Gate completo, rodado sobre `c2f9d49` (estado final do código, depois das correções da auditoria):

```
pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm e2e && pnpm check:secrets
```

O comando inteiro saiu com código 0.

| Comando | Resultado |
|---|---|
| `pnpm lint` | 0 erro, 0 aviso |
| `pnpm typecheck` | raiz, `core`, `mock-unipampa`, `server` e `web` sem erro |
| `pnpm test` | **22 arquivos, 338 testes, todos passaram**. Cobertura de `packages/core`: 98,86% de linhas e 91,5% de branches (mínimo: 85% e 80%) |
| `pnpm build` | `apps/web/dist` gerado; `LoginPage-*.js` segue em chunk separado; o Vite avisa que `index-*.js` passa de 500 kB (782 kB) |
| `pnpm e2e` | **12 specs, 59 testes, todos passaram** (1001 s): `home` 8, `attendance` 6, `login` 8, `links` 4, `shell` 6, `hours` 4, `courses` 4, `notifications` 4, `theme` 5, `smoke` 4, `calendar` 3, `settings` 3. Axe sem violação `serious` nem `critical` |
| `pnpm check:secrets` | secretlint sem achados |

## Screenshots

Todos em `docs/phase-reports/fase-2/`, nos dois temas (`-light` e `-dark`):

- novos da fase: `inicio-frequencia`, `detalhe-frequencia`, `horas`, `configuracoes-vinculos`;
- regenerados pelos specs das fases anteriores com `FACULDOUG_PHASE=2`: `inicio`, `inicio-390`, `cadeiras`, `detalhe`, `calendario`, `notificacoes`, `configuracoes`, `login`, `login-390`, `shell`, `shell-390`, `smoke`.

## Dependência de data do E2E (decisão do auditor na Fase 1)

**Atualização:** o resíduo descrito abaixo foi resolvido pela F2.7 (ver "Correções da auditoria"). O texto original fica como registro.

A dependência **diminuiu, mas não sumiu por completo**:

- O termo atual passa a vir do GURI do mock (`meusHorarios` com 2026 e 102). Abas, frequência, vínculos e cards não dependem mais da data. Teste: `guri-sync.test.ts` → "com o relógio em março de 2027, o termo atual continua 2026/2", e `smoke-output.test.ts` com o relógio em 2027.
- **Resíduo:** §6.11 manda o Moodle rodar antes do GURI. Na primeira execução de um banco novo, `meta.current_term` ainda está vazio, então o passo 6 do Moodle usa `termFromDate(agora)`. A partir de janeiro de 2027 isso dá 2027/1, e o conteúdo das cadeiras de 2026/2 só é lido na segunda execução. O mesmo teste prova o resíduo (zero seções depois da primeira execução e seções depois da segunda). Como cada spec E2E faz uma única sincronização depois do login, o teste de Detalhe (`courses.spec.ts`, seções da cadeira) falharia a partir de 2027.
- Não mudei a ordem de §6.11 nem as fixtures. Fica para o auditor decidir. Duas opções que eu veria: a fixture E2E fazer duas sincronizações, ou o mock fixar o relógio do Moodle.

## Correções da auditoria

A auditoria deu **FAIL**. O gate passou e `smoke:live` (AC2.1) saiu com 0, mas a auditoria apontou um MAJOR (o resíduo de data) e seis MINOR. O aprovador aprovou a emenda F2.7. Corrigi tudo nesta branch, sempre com o teste vermelho antes da correção:

- **`c5947f8`** (sem mudança de spec):
  - **Finding 2:** `POST /api/sync/resume` durante uma execução em curso deixa o GURI pendente (`Scheduler.triggerOrQueue`). O GURI roda sozinho quando a execução termina. A pendência é descartada por `stop`, `lockAndWait` e execução abortada.
  - **Finding 3:** falha de rede em `meusHorarios` fecha com `error_code='network'` (§16). Estrutura não reconhecida segue `parse_meus_horarios`.
  - **Finding 4:** `parseHours` exige só a tabela "Grupo"; sem a tabela "Código", `requests = []`.
  - **Finding 5:** teste da primeira leitura já em risco (`attendance-risk` ligado antes da 1ª sincronização), sem `attendance_risk` nem `new_absence`. O comportamento já existia; faltava o teste.
  - **Finding 6:** `smoke:live` lê cada página do GURI à parte. Um erro omite só as chaves daquela página, e o código de saída segue 1.
  - **Finding 8 (nit):** as regexes do diário rodam sobre `cleanText` (espaços colapsados).
- **`6b68a73`:** emenda F2.7 em design.md §6.11 (passo 8 do GURI), §6.12 (`{freq}` com vírgula) e §7.4 (ordem cronológica em `past`), e a task F2.7 em tasks.md. CRLF preservado.
- **`5978e5f`:**
  - **Finding 1 (MAJOR):** os passos 6 e 8 do Moodle foram extraídos para `syncContents` e `readAssignments`, sem mudar o fluxo normal. `resyncMoodleContents` roda os dois só para as cadeiras do novo termo, na sessão já aberta e sem login. O `runSync` chama a releitura como uma segunda linha `moodle` em `sync_runs` quando o termo depois do GURI difere do termo que o Moodle usou.
  - **Finding 7:** ordem de `past` no mesmo ano: 2º semestre, Inverno, 1º semestre.
- **`c2f9d49`** (vindo da revisão adversarial dessas correções):
  - A releitura não roda se o Moodle terminou com erro parcial, como §6.11 diz literalmente ("sem erro").
  - Um erro na releitura passa a aparecer em `result.moodle`.

Verify da F2.7:

- **Conteúdo já na 1ª execução:** `guri-sync.test.ts`, bloco "termo atual do GURI e a data do relógio". O Verify cita `engine.test.ts`, que não existe; os testes de `runSync` contra o mock já moravam em `guri-sync.test.ts`, e deixei lá para não duplicar o setup. Com relógio em 2027-03 e GURI em 2026/2, as 4 cadeiras têm seções e todas as tarefas têm status já na 1ª execução. Não sai `new_activity` nem `new_assignment`, e a 2ª execução não gera nenhuma notificação.
  - Testes negativos: sem mudança de termo não há releitura; Moodle pausado; Moodle com erro parcial; erro de rede na releitura.
- **Ordem de `past`:** `courses.test.ts` (novo) com 2026/1, 2025/2, Inverno de 2025, 2025/1 e termo nulo, nessa ordem. Falhou com o código anterior.
- **`courses.spec.ts` com o relógio em 2027:** o servidor não tem variável de relógio, e criar uma seria configuração fora da spec. Rodei `pnpm e2e apps/web/e2e/courses.spec.ts` com `NODE_OPTIONS=--import <shim>`. O shim desloca `Date` para 2027-03-10T15:00Z em todos os processos Node (vitest, servidor e mock); o browser no WSL fica no relógio real. Ele fica fora do repositório.
  - Com a correção: **4/4 passaram**.
  - Sem a correção (`git stash`): **1 falhou**, "detalhe mostra as seções em ordem e a tarefa com feedback e nota". Os outros 3 passaram.

Decisões do auditor registradas: vírgula decimal aceita; desvios 2–13 aceitos; vínculo com cadeira de outro termo aceito sem mudança.

Revisão adversarial das correções: um `readonly-checker` fresco deu **PASS**, sem BLOCKING e sem MAJOR, com 4 MINOR.

- 2 corrigidos em `c2f9d49`.
- 2 eram do Verify: o nome `engine.test.ts`, explicado acima, e a falta de evidência do E2E em 2027, que a execução acima cobre.

## Dependências

Nenhuma dependência nova. Tudo o que a fase usa já estava em §4.

## Desvios

Nenhum desvio de contrato, esquema, rota, token, ordem de fases ou escopo. Seguem as decisões tomadas dentro de §14 e os pontos para o auditor:

1. **Frequência em pt-BR:** a interface e o corpo das notificações mostram "86,4%", com vírgula. O Verify da F2.5 escreve "anel com 86.4%". A API devolve `frequencia: 86.4` (número), e o E2E confere os dois: o texto "86,4%" e o atributo `data-attendance-ring="86.4"`.
2. **Plural:** a linha "{faltas} faltas · {aulasLancadas} aulas lançadas" de §8.5 vai no singular quando o número é 1 ("1 falta · 1 aula lançada").
3. **`{curso}` das notificações do GURI** = `displayCourseName` do nome da turma. Por §6.2, "INTRODUÇÃO À EXTENSÃO" vira "Introdução À Extensão", porque "à" não está na lista de minúsculas.
4. **URL das notificações do GURI:** rota interna `/app/cadeiras/m<moodleId>` quando a turma tem vínculo, senão `/app/cadeiras/g<planoId>`; `course_id` é a cadeira vinculada ou `null`. `GET /api/courses/g<planoId>` de uma turma já vinculada devolve o detalhe da cadeira do Moodle, para links antigos continuarem certos.
5. **Detalhe de turma só do GURI:** as seções "Tarefas" e "Conteúdo" ficam ocultas (a API devolve vazias); aparece só "Frequência". A ordem das seções no Detalhe segue §8.5: Tarefas, Conteúdo, Frequência.
6. **Erros de parser no GURI** (§16): `meusHorarios` sem seleção reconhecida, ou com erro de rede, mantém o termo anterior e a execução segue, fechando com `error_code='parse_meus_horarios'`. Um diário sem estrutura pula só aquela turma (dados anteriores mantidos) e fecha com `parse_diario_visualizar`. `aproveitamento` sem as tabelas mantém as horas anteriores (`parse_aproveitamento`). `diario` sem a tabela derruba a execução do GURI com `parse_diario`, porque sem a lista não há turmas.
7. **`count_mismatch` também quando a tabela de registros não existe:** §6.7 diz que a única checagem é `records.length` igual a `aulasLancadas`. Sem registros, o resumo já usa o cabeçalho, então o resultado é o mesmo; o warning conta no smoke.
8. **Sessão do GURI e senha nova:** `POST /api/session` com credencial diferente da guardada faz `guri.forget()`. A próxima execução refaz o login do GURI com a senha nova; com a mesma senha, o `PHPSESSID` continua sendo reaproveitado.
9. **Cenário `invalid-credentials`** pausa as duas fontes, cada uma com o seu `sync_error`, porque o GURI do mock também recusa a senha (§9). Ajustei o teste da Fase 1 que contava um único `sync_error`.
10. **Ganchos do mock usados só pelos testes de integração:** `state.guri.extraFaltas` (também ligado pelos cenários `new-absence` e `attendance-risk`) e `state.guri.currentTermOverride`.
11. **Arquivos auxiliares dentro das pastas prescritas:** `guri/parsers/util.ts`, `db/repositories/guri.ts`, `queries/{hours,links}.ts`, `apps/server/src/routes/{hours,links}.ts`, `apps/web/src/components/app/{AttendanceRing,GuriSettings}.tsx`, `apps/web/src/routes/app/HoursPage.tsx`. `ContextOptions.createGuriClient` existe só para os testes usarem um cliente sem throttle.
12. **Metas de horas:** `PUT /api/settings` aceita `{hourTargets?}` com nome de grupo até 200 caracteres e horas de 0 a 10000; corpo sem `hourTargets` não apaga as metas. Na interface, campo vazio tira a meta.
13. **TDD:** em F2.1, F2.2 e nas correções da revisão os testes falharam antes da implementação. Em F2.3 e F2.4 escrevi a implementação antes do teste de integração e de rota; os testes vieram em seguida, no mesmo commit.

## PARKED

Nenhum.

## Revisão adversarial

Rodei um `readonly-checker` fresco e read-only sobre o diff da fase, contra §6.6–§6.12, §7.4, §8.4, §8.5 e F2.1–F2.6. Veredito **PASS**, sem BLOCKING e sem MAJOR; 10 MINOR. Corrigi 6 em `a5fb1a4`, cada um com teste:

1. Erro de rede só em `meusHorarios` derrubava o GURI inteiro; agora mantém o termo anterior e segue (§6.11 passo 2).
2. `parseHours` podia casar uma tabela de layout externa; agora só conta `th` e `tr` da própria tabela.
3. `autoLinks`: uma turma ambígua (que casa com duas cadeiras) agora também conta na regra "duas turmas que casariam com a mesma cadeira ficam ambas sem vínculo". O teste novo falha com o código anterior.
4. `courses/g<id>` de turma já vinculada devolve o detalhe da cadeira do Moodle.
5. Metas de horas: o refetch de cada sincronização não apaga mais o que está sendo digitado.
6. Horas: um card por grupo, somando o mesmo grupo de períodos diferentes (§8.5).

**Não corrigidos (registrados para o auditor):**
- `POST /api/sync/resume` durante uma execução em curso limpa a pausa e responde 202, mas a execução só do GURI não começa; o GURI volta no próximo ciclo. §7.4 só define 202.
- Vínculo manual de turma atual com cadeira do Moodle de outro termo: a turma sai de "Semestre atual". Caso de borda; a interface só oferece cadeiras do termo atual.
- `smoke:live`: se a leitura do GURI lançar erro depois do login, as chaves `guri.*` e `links.*` não são impressas. O código de saída continua 1.
- Ordem de "Anteriores": "Inverno" fica acima do "2º semestre" do mesmo ano (`ano × 10 + período`).

## Observação sobre o ambiente

Em duas execuções de `pnpm test` logo depois de um E2E, os testes de `app.test.ts` que escutam nas portas fixas 47317 e 47318 falharam com `EADDRINUSE`, sem nenhum processo Windows escutando nelas. A hipótese é a rede espelhada do WSL: sockets do agent-browser e do Chromium no Linux usam a faixa efêmera 32768–60999, que inclui essas portas. Rodando de novo, passaram (100/100 no servidor e 323/323 no total), e o gate final acima saiu verde. As portas fixas são da Fase 0; não mudei.

## Critérios de aceite (F2.G2), para o auditor

| AC | Situação |
|---|---|
| AC2.1 | `pnpm smoke:live` com a credencial do aprovador no chaveiro. Imprime só as chaves da allowlist e sai com código ≠ 0 se uma asserção de AC1.1 ou AC2.1 falhar. O GURI real é lento (45 s por requisição) e pode pedir captcha |
| AC2.2 | comparação lado a lado, na tela, de aulas lançadas, presenças + justificadas e faltas de cada cadeira atual com o diário do GURI |
| AC2.3 | semestre na saudação do Início igual ao selecionado em "Horários" no GURI |
| AC2.4 | vínculo manual da cadeira de nome abreviado em Configurações → Vínculos, depois "Sincronizar" |
| AC2.5 | tela Horas contra a tela ACGs/ACEEs do GURI |

Não houve verificação contra o GURI ou o Moodle reais nesta fase: testes automáticos só usam o mock, e o `smoke:live` é do auditor.

## Diff stat

`git diff --stat main..HEAD`, sem os screenshots: 71 arquivos alterados, 3793 inserções e 192 remoções. O `pnpm-lock.yaml` não mudou. Mais os 32 screenshots binários de `docs/phase-reports/fase-2/`.

Commits da branch, em Conventional Commits e sem atribuição a ferramenta:

```
<este commit> docs: record phase 2 audit fixes, mark F2.7 and refresh screenshots
c2f9d49 fix: skip the term-change content rerun after a partial moodle error and surface rerun errors in the moodle result
5978e5f fix: rerun moodle contents when guri changes the current term and order winter between semesters in past courses
6b68a73 docs(openspec): rerun moodle contents on term change, decimal comma in freq and chronological winter order, add task F2.7
c5947f8 fix: address phase 2 audit findings on queued guri resume, network error code, hours without requests, smoke per-page reads and diary whitespace
843457f docs: add fase 2 phase report and mark F2.1-F2.6 and F2.G1
a5fb1a4 fix: address phase 2 review findings on term read failure, nested hour tables, ambiguous links, linked g detail and hours ui
f348783 feat(server): extend smoke:live with phase 2 read-only guri and link counts
1baad75 feat(web): add attendance, hours screen, links and hour targets settings for phase 2
396b645 feat: add hours, links and settings routes and attendance in dashboard, courses and course detail
b7d4945 feat(core): add migration M3 and guri sync with absence and attendance risk notifications
3e55084 feat(core): add attendance status and guri to moodle auto linking
ee9c273 feat(core): add guri parsers for current term, diary list, diary and hours with latin1 mock pages
```

Sem push e sem merge. Marquei F2.1–F2.7 e F2.G1; F2.G2 fica para o auditor.
