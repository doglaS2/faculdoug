# Relatório da Fase 4 — Entrega de trabalho

- **Branch:** `fase-4-entrega`, criada a partir de `main` (`1a75c7f`).
- **Change:** `build-faculdoug-app`.
- **Fingerprint aprovado vigente:** `sha256:9b34937b749b5a62073d22978091d853abcbcec299b3e598c5ee1082d32b77fa`. É o fingerprint da emenda F4.5 (`318e271`).
  - Antes da Etapa A, conferi o fingerprint anterior (`sha256:7bbecd7b…a032f0`) sobre o working tree do `main`.
  - Depois da emenda, conferi o novo antes de mexer em código. Conferi de novo antes de cada commit e depois de marcar os checkboxes. Marcar não muda o valor.
  - O método é o do contrato:
    - arquivos do diretório da change em ordem, com o caminho relativo a esse diretório;
    - `[x]` normalizado para `[ ]` no `tasks.md`;
    - manifesto `<sha>  <path>\n`.
  - Marquei os checkboxes preservando o CRLF do `tasks.md`: 671 terminações CRLF antes e depois, sem `sed`.
  - `npx openspec validate build-faculdoug-app --strict --no-interactive` responde "Change 'build-faculdoug-app' is valid".
- **Status:**
  - F4.1–F4.5 concluídas e gate verde (F4.G1).
  - F4.G2 fica com o auditor e o aprovador. O envio real do AC4.2 não foi feito por mim.
  - Há um PARKED aberto, que não bloqueia o gate (ver "PARKED").

## Spike F4.1 (registro para o AC4.1)

O comando é `pnpm smoke:live --submission-form <cmid>` (`apps/server/scripts/smoke-live.ts`, com a sonda em `submission-form-probe.ts`):
- **Requisições:** faz só o POST de login, o GET de `view.php?id=<cmid>&action=editsubmission` e o GET de `view.php?id=<cmid>`. O teste com transporte espião confere essa sequência exata.
- **Saída:** só chaves de uma allowlist (`SUBMISSION_FORM_KEYS`), com valores numéricos ou booleanos. As listas (nomes de campo e tipos aceitos) são validadas item a item.
- **Rodada:** o auditor rodou o comando uma vez contra o Moodle real, com a tarefa escolhida pelo aprovador. Eu não rodei.
- **Referência:** a comparação com a fonte primária usou o branch `MOODLE_405_STABLE`. A premissa é que a Unipampa roda o Moodle 4.5; a versão exata da instância não foi confirmada.

**Divergências com o §12 original (resolvidas pela emenda F4.5, `318e271`, aprovada):**

| # | §12 original | Moodle real | Emenda |
|---|---|---|---|
| D1 | `accepted_types`: a união dos itens com `.` | `accepted_types` vazio, que no Moodle significa sem restrição. Com o texto original, todo arquivo seria recusado | Lista vazia, ou com `*`, aceita qualquer tipo |
| D2 | Declaração só no envio para avaliação (passo 6) | `submissiondrafts=0`: o checkbox `submissionstatement` fica no formulário de edição, salvar já é a entrega e não há botão de envio para avaliação | `statementOnSave` na API; `acceptStatement=true` obrigatório no envio; declaração e "Este envio já conta como entregue." no passo Revisar |
| D3 | Substituição só pensada para `maxfiles=1` | `maxfiles=20`. O aviso "será substituído" estaria errado | Com `maxfiles > 1`, um nome novo é adicionado; o mesmo nome substitui só aquele arquivo; rascunho cheio dá `too_many_files`; três avisos distintos |

**Bug da sonda:** `submission-form-probe.ts` lia os arquivos do rascunho em `options.list.list`. No Moodle real é `options.list`, um array (`lib/filelib.php:840` no 4.5), por isso `draft_files` nunca saía na rodada. Corrigi em `e74776d`, com teste vermelho antes: o fixture do teste do smoke passou a usar o array.

**Passo 6 conferido só na fonte:** o passo 6 (`action=submit` e o formulário de confirmação) não foi observado ao vivo, porque a tarefa real não usa rascunhos. Ele foi conferido só na fonte primária (`mod/assign/view.php` e `locallib.php` do `MOODLE_405_STABLE`). A action do POST de confirmação é `confirmsubmit`, e ela vem nos campos ocultos do formulário de confirmação; o código envia os campos ocultos lidos, sem fixar a action.

## Tasks concluídas

| Task | Entrega principal | Verify |
|---|---|---|
| F4.1 | `smoke:live --submission-form <cmid>`, só leitura, saída por allowlist; correção de `options.list` | `apps/server/scripts/smoke-submission-form.test.ts`, 15 testes. Com transporte espião: só o POST de login e GETs, na sequência exata. Nenhum nome, matrícula, senha, sesskey, itemid, client_id, ctx_id, userid ou nome de arquivo na saída. Sem credencial, zero requisições; login recusado não lê a tarefa |
| F4.2 | Parser `packages/core/src/moodle/parsers/submission-form.ts` (formulário de edição, formulário de confirmação, `hasSubmitAction`), `MoodleClient.getSubmissionForm`, `submitFile` (passos 1–5) e `submitForGrading` (passo 6) em `moodle/submission.ts`. `SubmissionError(code, step, detail)`. Mock com os cenários `submission` e `submission-not-persisted` (`packages/mock-unipampa/src/submission-data.ts`) e contadores de toda escrita | `packages/core/src/moodle/submission.test.ts`, 25 testes contra o mock: envio OK com o arquivo na releitura; substituição com `maxfiles=1` chama o delete do arquivo existente; `.zip` e arquivo acima de `maxbytes` recusados com zero escrita; `not_persisted` no passo `verify`; envio para avaliação com declaração leva a `submitted:true` (sem aceitar, `statement_required` sem o POST de confirmação); tarefa só com texto online dá `supported:false`; timeout no upload vira `step_failed` no passo `upload`, sem repetir o POST |
| F4.3 | `apps/server/src/routes/assignments.ts`: `GET /api/assignments/:cmid/submission-form`, `POST .../submission` (multipart) e `POST .../submit-for-grading`. O status relido é gravado em `assignment_status` (`core/src/queries/assignments.ts`) | `apps/server/src/routes/assignments.test.ts`, 18 testes. Sem `confirm=true`, 400 e zero escrita contada no mock; sem Origin, 403; `.zip`, 400 `invalid_file`; acima de `min(maxBytes, 100 MB)`, 413; `not_persisted`, 502 com o passo; tarefa não suportada, 400 com zero escrita; `uploadLimit` com teto de 100 MB |
| F4.4 | Botão "Entregar" no card da tarefa (Detalhe) e no "Vence primeiro" (Início); `components/app/SubmissionDialog.tsx` com os 4 passos de §12; regras puras em `lib/submission.ts`; upload com progresso (XHR em `lib/api.ts`) | E2E `submission.spec.ts`, 8 testes: fluxo completo até "Enviado para avaliação"; tipo recusado com "Tipo de arquivo não aceito nesta tarefa." e zero escrita; aviso de substituição; passo 4 com "Enviar para avaliação" desabilitado até o checkbox; `not_persisted` mostrado sem declarar sucesso; tarefa só com texto online mostra só "Abrir no Moodle"; envio pelo "Vence primeiro" com o resultado no dialog até fechar; axe em cada passo; screenshots |
| F4.5 | Emenda: `accepted_types` vazio aceita tudo; `options.list`; `maxfiles > 1`; `statementOnSave`. Mock com `submission-no-drafts` e `submission-multi` | Integração: `.zip` aceito com a lista vazia; nome novo sem delete (`a.pdf` e `b.pdf` na releitura); o mesmo nome chama o delete só desse arquivo; rascunho cheio dá `too_many_files` com zero escrita; com `statementOnSave`, o POST de salvar leva `submissionstatement=1`. Rota: sem `acceptStatement=true`, 400 com zero escrita. Parser: rascunho em `options.list`. E2E: `no-drafts` com "Enviar" desabilitado até a declaração; avisos de adição e de substituição do mesmo nome em `multi` |

Ajustei o padrão de `FACULDOUG_PHASE` em `vitest.e2e.config.ts` para `'4'`.

**TDD:**
- **F4.1, bug da sonda:** o fixture mudou primeiro e o teste falhou em 2 casos.
- **F4.2 e F4.5 (core):** o teste foi escrito antes e falhou no import do módulo, que ainda não existia.
- **`step_failed` (correção da revisão):** 2 testes vermelhos antes da implementação.
- **F4.3:** o teste de rota também foi escrito antes, mas só confirmei o vermelho depois, trocando a rota por um stub vazio: 16 de 18 falharam (os 2 restantes são o 403 do middleware e o 404 do catch-all).
- **F4.4:** os testes de `lib/submission.ts` falharam no import antes do módulo.
- **E2E de envio pelo "Vence primeiro":** foi escrito junto com a correção do MAJOR 3 e não rodou vermelho antes.

## Comandos e resultados

Gate completo, rodado sobre `880e035` (estado final do código):

```
pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm e2e && pnpm check:secrets
```

O comando inteiro saiu com código 0.

| Comando | Resultado |
|---|---|
| `pnpm lint` | 0 erro, 0 aviso |
| `pnpm typecheck` | raiz, `core`, `mock-unipampa`, `server` e `web` sem erro |
| `pnpm test` | **27 arquivos, 435 testes, todos passaram**. Cobertura de `packages/core`: 98,44% de linhas e 89,97% de branches (mínimo: 85% e 80%) |
| `pnpm build` | `apps/web/dist` gerado; `LoginPage-*.js` segue em chunk separado; o Vite avisa que `index-*.js` passa de 500 kB (852 kB, eram 839 kB) |
| `pnpm e2e` | **14 specs, 76 testes, todos passaram** (1341 s): `home` 8, `login` 8, `notes` 9, `submission` 8, `attendance` 6, `shell` 6, `theme` 5, `courses` 4, `links` 4, `notifications` 4, `hours` 4, `smoke` 4, `calendar` 3, `settings` 3. Axe sem violação `serious` nem `critical` |
| `pnpm check:secrets` | secretlint sem achados |

Antes desta rodada, parei uma primeira execução do gate no meio do E2E para aplicar as correções da revisão adversarial. Encerrei a árvore do vitest com `taskkill /T /F`, e as portas 4317 e 4400 ficaram livres.

## Screenshots

Todos em `docs/phase-reports/fase-4/`, nos dois temas (`-light` e `-dark`). Os do dialog de entrega são capturados com o dialog aberto e o tema trocado por `prefers-color-scheme`, sem reload:

| Passo | Arquivos |
|---|---|
| 1. Escolher arquivo | `entrega-1-escolher`; `entrega-1-tipo-recusado` (mensagem exata e "Continuar" desabilitado) |
| 2. Revisar | `entrega-2-revisar` (rascunho vazio, sem aviso); `entrega-2-revisar-substituicao` (`maxfiles=1`); `entrega-2-revisar-adicao` (variante `multi`); `entrega-2-revisar-declaracao` (variante `no-drafts`: declaração, "Este envio já conta como entregue." e "Enviar" desabilitado) |
| 3. Enviar | `entrega-3-enviar` (status relido, com "Enviar para avaliação"); `entrega-3-enviar-declaracao` (variante `no-drafts`: "Enviado para avaliação", sem passo 4); `entrega-3-erro` (`not_persisted`) |
| 4. Enviar para avaliação | `entrega-4-avaliacao` (checkbox obrigatório e aviso de irreversibilidade); `entrega-4-avaliacao-resultado` |

Os specs das fases anteriores regeneraram, com `FACULDOUG_PHASE=4`: `inicio` (agora com "Entregar" no "Vence primeiro"), `inicio-390`, `inicio-frequencia`, `cadeiras`, `detalhe` (com "Entregar" nos cards pendentes), `detalhe-frequencia`, `calendario`, `horas`, `notificacoes`, `configuracoes`, `configuracoes-vinculos`, `login`, `login-390`, `shell`, `shell-390`, `smoke`, `anotacoes` e `anotacoes-390`. Os PNGs das fases 0 a 3 não mudaram.

## Dependências

Nenhuma dependência nova; `package.json` e `pnpm-lock.yaml` não mudaram. O limite de corpo usa `hono/body-limit`, que é subpath do `hono` já listado em §4. Não usei checkbox do shadcn (não está em §4): a declaração é um `input type="checkbox"` nativo.

## Desvios

Nenhum desvio de contrato, rota, esquema, token, ordem de fases ou escopo. Seguem as decisões tomadas dentro de §14 e os pontos para o auditor:

1. **Erros das rotas (§12 só define as respostas de sucesso):**
   - `400 {error:'confirm_required'}`: sem `confirm=true`, ou `confirm` diferente de `true` no envio para avaliação;
   - `400 {error:'statement_required'}`: com `statementOnSave` e sem `acceptStatement=true`;
   - `400 {error:'invalid_body'}`: sem arquivo, ou corpo malformado;
   - `413 {error:'file_too_large'}`: acima de `min(maxBytes, 100 MB)`, ou corpo maior que 101 MB;
   - `404 {error:'not_found'}`: cmid não numérico;
   - `401 {error:'not_authenticated'}`: sem credencial;
   - os `SubmissionError` saem como `{error, step}`: 400 para `unsupported`, `invalid_file`, `too_many_files` e `statement_required`; 409 para `submit_unavailable`; 502 para `upload_failed`, `not_persisted`, `not_submitted` e `step_failed`;
   - uma falha do Moodle fora do fluxo sai como 502 (`moodle_unreachable`, `moodle_auth` ou `moodle_unexpected`).
2. **`step_failed` (§16):** rede, timeout, sessão ou página sem estrutura no meio do fluxo viram `SubmissionError('step_failed', <passo>, <tipo do erro>)`, e a interface mostra o passo. O POST nunca é repetido.
3. **`requiresSubmitForGrading` depois do envio:** no Moodle, o botão "Enviar tarefa" só aparece depois que existe rascunho. Por isso o dialog relê `GET .../submission-form` (só GETs) depois do passo 3 para decidir se mostra o passo 4.
4. **Sessão do Moodle nas rotas:** usam o cliente do contexto e só fazem login quando ainda não há sessão, como a sincronização.
5. **Status relido no banco:** `POST .../submission` e `.../submit-for-grading` gravam o status relido em `assignment_status`. O `feedback_hash` anterior é preservado, para a notificação de feedback continuar sendo da sincronização. As telas recarregam quando o dialog fecha, para o card "Vence primeiro" não desmontar com o resultado na tela.
6. **`author` do upload:** é o `first_name` de `meta`.
7. **Mock:** a escrita só é aceita nos cenários `submission*`, para a tarefa 5011. A 5031 é sempre só texto online. O contador `writes` conta toda POST de escrita, aceita ou não, e os testes de "zero escrita" usam esse contador. Fora dos cenários `submission*`, `editsubmission` devolve o formulário de texto online.
8. **Textos não especificados (curtos, pt-BR):**
   - tarefa não suportada: "Esta tarefa não aceita entrega de arquivo pelo faculdoug. Entregue pela página da tarefa no Moodle.";
   - tamanho acima do limite: "O arquivo passa do tamanho máximo de X.";
   - mensagens de erro com o passo;
   - rótulos genéricos dos checkboxes quando o Moodle não dá texto (ver PARKED).

## PARKED

**PARKED: F4.2/F4.4 — declaração do Moodle no envio para avaliação no modo com rascunhos.**

O Requirement "Submit For Grading Gate" diz que o sistema SHALL mostrar a declaração do Moodle antes do envio para avaliação. No modo com rascunhos (`submissiondrafts=1`), essa declaração só existe no formulário de confirmação de `view.php?id=<cmid>&action=submit`. O §12, passo 6, diz que esse GET acontece "só quando a página de status tem o botão ou link `action=submit` e o usuário confirmou na interface".

Como está implementado, pela letra do passo 6:
- `GET .../submission-form` não lê o formulário de confirmação. Nesse modo, `requiresStatement` é `false` e `statementText` é `null`.
- O passo 4 mostra o checkbox obrigatório com o rótulo genérico "Quero enviar este trabalho para avaliação." e o aviso de irreversibilidade (ver `entrega-4-avaliacao-*.png`).
- O servidor lê o formulário de confirmação só depois do clique. Se o formulário exigir a declaração e `acceptStatement` for `false`, recusa sem o POST de confirmação.

O texto da declaração do Moodle não aparece nesse modo. O checker considerou isso MAJOR e propôs uma leitura que resolve sem mudar o formato da API: fazer o GET `action=submit` (só leitura) na releitura depois do passo 3 e preencher `requiresStatement` e `statementText`. Não apliquei essa leitura, porque ela antecipa um GET que o passo 6 condiciona à confirmação do usuário. Cabe ao aprovador escolher uma de duas saídas:
- (a) emendar o §12 para permitir esse GET antes do passo 4;
- (b) aceitar o rótulo genérico nesse modo.

A tarefa real do spike não usa rascunhos, então esse caminho não afeta o AC4.2 nela.

## Revisão adversarial

Rodei dois `readonly-checker` frescos e read-only.

1. **Etapa A (F4.1), antes do commit:** PASS, sem BLOCKING nem MAJOR. Corrigi um MINOR: `.PDF` e `.tar.gz` caíam em `unrecognized`.
2. **Etapa B, sobre o diff da fase, contra §12, §6.1, §7.2, §14, §16 e a spec `assignment-submission`:** FAIL, com 3 MAJOR e 3 MINOR, sem BLOCKING. Corrigi em `880e035`:
   - **MAJOR 2:** falha de transporte, sessão ou parse saía sem o passo (ou como 500). Agora sai como `step_failed` com o passo (desvio 2).
   - **MAJOR 3:** depois de uma entrega pelo "Vence primeiro", invalidar o dashboard desmontava o card e o dialog junto. Agora as telas recarregam ao fechar, e o card tem `key` por prazo. Há um E2E novo para esse caso.
   - **MINOR 1:** os contadores do mock não contavam POST recusada antes do handler. Criei o contador `writes`.
   - **MINOR 2:** corpo malformado no envio para avaliação passou a responder `invalid_body`, e `confirm` diferente de `true` responde `confirm_required`.
   - **MINOR 3:** `saveAssignmentView` sem linha anterior grava `feedback_hash` nulo, para a próxima sincronização ainda notificar.
   - **MAJOR 1:** não corrigido; está registrado em PARKED.

**Riscos residuais (Moodle real, não verificáveis aqui):**
- o efeito do GET `editsubmission`, que no Moodle prepara uma área de rascunho;
- o efeito do GET `action=submit`;
- o JSON real das respostas de upload e de delete.

## Critérios de aceite (F4.G2), para o auditor

| AC | Situação |
|---|---|
| AC4.1 | Spike registrado acima. As divergências D1–D3 foram resolvidas pela emenda F4.5 (`318e271`), aprovada. O bug da sonda foi corrigido em `e74776d`. O passo 6 foi conferido só na fonte (`MOODLE_405_STABLE`) |
| AC4.2 | Envio real com o aprovador presente, numa tarefa escolhida e autorizada por ele, no momento. Não foi feito por mim |

Não houve verificação contra o Moodle ou o GURI reais nesta fase, além do spike que o auditor rodou. Os testes automáticos e o E2E só usam o mock.

## Diff stat

`git diff --stat main..HEAD`, sem os screenshots e sem este relatório: 32 arquivos alterados, 3030 inserções e 32 remoções. Esse total inclui os 3 arquivos do openspec da emenda `318e271` e a marcação dos checkboxes. A conta não inclui os 58 screenshots binários de `docs/phase-reports/fase-4/`.

Commits da branch, em Conventional Commits e sem atribuição a ferramenta:

```
<este commit> docs: add phase 4 report, mark F4.1-F4.5 and F4.G1 and add screenshots
880e035 fix: report the failing step on every submission error, count every mock write and keep the dialog until close
0af0e14 feat(web): add Entregar button and four-step submission dialog with statement and replace warnings
97bf5a5 feat(server): add assignment submission routes with confirm and statement gates
60d6c7c feat(core): add submission form parser, submitFile and submit for grading with mock submission scenarios
e74776d fix(server): read draft files from options.list in the submission-form probe
318e271 docs(spec): amend §12 after the F4.1 spike (empty accepted types, options.list, maxfiles > 1, statement on save)
649b5d4 feat(server): add read-only smoke:live --submission-form spike
```

Sem push e sem merge. Marquei F4.1–F4.5 e F4.G1; F4.G2 fica para o auditor e o aprovador.
