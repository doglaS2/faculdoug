# Relatório da Fase 4 — Entrega de trabalho

- **Branch:** `fase-4-entrega`, criada a partir de `main` (`1a75c7f`).
- **Change:** `build-faculdoug-app`.
- **Fingerprint aprovado vigente:** `sha256:2f30dc667887b13b407421c7cd0564130c9357cf8ceba5ccbeabc57e612a8607`. É o fingerprint da emenda F4.6 (`603b8f6`).
  - Histórico na fase:
    - `sha256:7bbecd7b…a032f0`, conferido sobre o working tree do `main` antes da Etapa A;
    - `sha256:9b34937b…b32b77fa`, da emenda F4.5 (`318e271`);
    - `sha256:2f30dc66…12a8607`, da emenda F4.6 (`603b8f6`).
  - Conferi cada fingerprint novo antes de mexer em código, de novo antes de cada commit e depois de marcar os checkboxes. Marcar não muda o valor.
  - O método é o do contrato:
    - arquivos do diretório da change em ordem, com o caminho relativo a esse diretório;
    - `[x]` normalizado para `[ ]` no `tasks.md`;
    - manifesto `<sha>  <path>\n`.
  - Marquei os checkboxes preservando o CRLF do `tasks.md`, sem `sed`: nenhuma linha só com LF antes ou depois.
  - `npx openspec validate build-faculdoug-app --strict --no-interactive` responde "Change 'build-faculdoug-app' is valid".
- **Status:**
  - F4.1–F4.6 concluídas e gate verde (F4.G1, revalidado com o gate novo depois da F4.6).
  - F4.G2 fica com o auditor e o aprovador. O envio real do AC4.2 não foi feito por mim.
  - O PARKED da declaração no modo com rascunhos foi resolvido pela decisão (a) do aprovador, com a emenda F4.6. Não há PARKED aberto.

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
| D2 | Declaração só no envio para avaliação (passo 6 do §12 original, hoje passo 7) | `submissiondrafts=0`: o checkbox `submissionstatement` fica no formulário de edição, salvar já é a entrega e não há botão de envio para avaliação | `statementOnSave` na API; `acceptStatement=true` obrigatório no envio; declaração e "Este envio já conta como entregue." no passo Revisar |
| D3 | Substituição só pensada para `maxfiles=1` | `maxfiles=20`. O aviso "será substituído" estaria errado | Com `maxfiles > 1`, um nome novo é adicionado; o mesmo nome substitui só aquele arquivo; rascunho cheio dá `too_many_files`; três avisos distintos |

**Bug da sonda:** `submission-form-probe.ts` lia os arquivos do rascunho em `options.list.list`. No Moodle real é `options.list`, um array (`lib/filelib.php:840` no 4.5), por isso `draft_files` nunca saía na rodada. Corrigi em `e74776d`, com teste vermelho antes: o fixture do teste do smoke passou a usar o array.

**Envio para avaliação conferido só na fonte:** com a emenda F4.6, o fluxo de §12 tem o passo 6 (leitura da declaração, só o GET de `action=submit`) e o passo 7 (envio para avaliação). Nenhum dos dois foi observado ao vivo, porque a tarefa real não usa rascunhos. Os dois foram conferidos só na fonte primária (`mod/assign/view.php` e `locallib.php` do `MOODLE_405_STABLE`). A action do POST de confirmação é `confirmsubmit`, e ela vem nos campos ocultos do formulário de confirmação; o código envia os campos ocultos lidos, sem fixar a action.

## Tasks concluídas

| Task | Entrega principal | Verify |
|---|---|---|
| F4.1 | `smoke:live --submission-form <cmid>`, só leitura, saída por allowlist; correção de `options.list` | `apps/server/scripts/smoke-submission-form.test.ts`, 15 testes. Com transporte espião: só o POST de login e GETs, na sequência exata. Nenhum nome, matrícula, senha, sesskey, itemid, client_id, ctx_id, userid ou nome de arquivo na saída. Sem credencial, zero requisições; login recusado não lê a tarefa |
| F4.2 | Parser `packages/core/src/moodle/parsers/submission-form.ts` (formulário de edição, formulário de confirmação, `hasSubmitAction`), `MoodleClient.getSubmissionForm`, `submitFile` (passos 1–5) e `submitForGrading` (passo 7) em `moodle/submission.ts`. `SubmissionError(code, step, detail)`. Mock com os cenários `submission` e `submission-not-persisted` (`packages/mock-unipampa/src/submission-data.ts`) e contadores de toda escrita | `packages/core/src/moodle/submission.test.ts`, 25 testes contra o mock: envio OK com o arquivo na releitura; substituição com `maxfiles=1` chama o delete do arquivo existente; `.zip` e arquivo acima de `maxbytes` recusados com zero escrita; `not_persisted` no passo `verify`; envio para avaliação com declaração leva a `submitted:true` (sem aceitar, `statement_required` sem o POST de confirmação); tarefa só com texto online dá `supported:false`; timeout no upload vira `step_failed` no passo `upload`, sem repetir o POST |
| F4.3 | `apps/server/src/routes/assignments.ts`: `GET /api/assignments/:cmid/submission-form`, `POST .../submission` (multipart) e `POST .../submit-for-grading`. O status relido é gravado em `assignment_status` (`core/src/queries/assignments.ts`) | `apps/server/src/routes/assignments.test.ts`, 18 testes. Sem `confirm=true`, 400 e zero escrita contada no mock; sem Origin, 403; `.zip`, 400 `invalid_file`; acima de `min(maxBytes, 100 MB)`, 413; `not_persisted`, 502 com o passo; tarefa não suportada, 400 com zero escrita; `uploadLimit` com teto de 100 MB |
| F4.4 | Botão "Entregar" no card da tarefa (Detalhe) e no "Vence primeiro" (Início); `components/app/SubmissionDialog.tsx` com os 4 passos de §12; regras puras em `lib/submission.ts`; upload com progresso (XHR em `lib/api.ts`) | E2E `submission.spec.ts`, 8 testes: fluxo completo até "Enviado para avaliação"; tipo recusado com "Tipo de arquivo não aceito nesta tarefa." e zero escrita; aviso de substituição; passo 4 com "Enviar para avaliação" desabilitado até o checkbox; `not_persisted` mostrado sem declarar sucesso; tarefa só com texto online mostra só "Abrir no Moodle"; envio pelo "Vence primeiro" com o resultado no dialog até fechar; axe em cada passo; screenshots |
| F4.5 | Emenda: `accepted_types` vazio aceita tudo; `options.list`; `maxfiles > 1`; `statementOnSave`. Mock com `submission-no-drafts` e `submission-multi` | Integração: `.zip` aceito com a lista vazia; nome novo sem delete (`a.pdf` e `b.pdf` na releitura); o mesmo nome chama o delete só desse arquivo; rascunho cheio dá `too_many_files` com zero escrita; com `statementOnSave`, o POST de salvar leva `submissionstatement=1`. Rota: sem `acceptStatement=true`, 400 com zero escrita. Parser: rascunho em `options.list`. E2E: `no-drafts` com "Enviar" desabilitado até a declaração; avisos de adição e de substituição do mesmo nome em `multi` |
| F4.6 | Emenda F4.6, decisão (a): `MoodleClient.getSubmitForGradingForm` (passo 6, só GETs: página de status e `action=submit`, só quando há o botão); rota `GET /api/assignments/:cmid/submit-for-grading-form` → `{requiresStatement, statementText}`; o passo 4 chama a rota ao abrir, com skeleton, mostra o `statementText` real e o checkbox só quando `requiresStatement`. Se a leitura falhar, mostra o erro e o botão fica desabilitado. O rótulo genérico do passo 4 saiu | Integração (3 testes): declaração e texto do mock com o contador `writes` igual antes e depois e zero `confirmSubmits`; variante `multi` sem declaração; sem o botão, `submit_unavailable` com zero escrita. Rota (3 testes): 200 com o texto do mock e zero escrita; 409 `{error:'submit_unavailable', step:'submit'}` sem o botão; 404 com cmid inválido. E2E: na tarefa com rascunhos, o passo 4 mostra o texto da declaração do mock sem escrita e "Enviar para avaliação" fica desabilitado até marcar o checkbox; na `multi`, o passo 4 não tem checkbox; com a leitura falhando (409), o erro aparece e o botão fica desabilitado |

Ajustei o padrão de `FACULDOUG_PHASE` em `vitest.e2e.config.ts` para `'4'`.

**TDD:**
- **F4.1, bug da sonda:** o fixture mudou primeiro e o teste falhou em 2 casos.
- **F4.2 e F4.5 (core):** o teste foi escrito antes e falhou no import do módulo, que ainda não existia.
- **`step_failed` (correção da revisão):** 2 testes vermelhos antes da implementação.
- **F4.3:** o teste de rota também foi escrito antes, mas só confirmei o vermelho depois, trocando a rota por um stub vazio: 16 de 18 falharam (os 2 restantes são o 403 do middleware e o 404 do catch-all).
- **F4.4:** os testes de `lib/submission.ts` falharam no import antes do módulo.
- **E2E de envio pelo "Vence primeiro":** foi escrito junto com a correção do MAJOR 3 e não rodou vermelho antes.
- **F4.6:**
  - os testes de integração e de rota rodaram vermelhos antes da implementação: 5 falhas, e o 404 já passava pelo catch-all;
  - o E2E do passo 4 também rodou vermelho antes: 2 falhas, com o rótulo genérico no lugar da declaração e o marcador de "pronto" ausente na `multi`;
  - o E2E do erro de leitura foi escrito depois da implementação e não rodou vermelho.

## Comandos e resultados

Gate completo, rodado de novo depois da F4.6 sobre `4ace398` (estado final do código):

```
pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm e2e && pnpm check:secrets
```

O comando inteiro saiu com código 0.

| Comando | Resultado |
|---|---|
| `pnpm lint` | 0 erro, 0 aviso |
| `pnpm typecheck` | raiz, `core`, `mock-unipampa`, `server` e `web` sem erro |
| `pnpm test` | **27 arquivos, 441 testes, todos passaram**. Cobertura de `packages/core`: 98,45% de linhas e 90,02% de branches (mínimo: 85% e 80%) |
| `pnpm build` | `apps/web/dist` gerado; `LoginPage-*.js` segue em chunk separado; o Vite avisa que `index-*.js` passa de 500 kB (853 kB, eram 839 kB) |
| `pnpm e2e` | **14 specs, 77 testes, todos passaram** (1359 s): `home` 8, `login` 8, `notes` 9, `submission` 9, `attendance` 6, `shell` 6, `theme` 5, `courses` 4, `links` 4, `notifications` 4, `hours` 4, `smoke` 4, `calendar` 3, `settings` 3. Axe sem violação `serious` nem `critical` |
| `pnpm check:secrets` | secretlint sem achados |

A rodada anterior, sobre `880e035` e antes da F4.6, também saiu com código 0 (435 testes de unidade e integração e 76 E2E). Parei duas execuções no meio para aplicar as correções das revisões adversariais. Nas duas, encerrei a árvore do vitest com `taskkill /T /F`, e as portas 4317 e 4400 ficaram livres.

## Screenshots

Todos em `docs/phase-reports/fase-4/`, nos dois temas (`-light` e `-dark`). Os do dialog de entrega são capturados com o dialog aberto e o tema trocado por `prefers-color-scheme`, sem reload:

| Passo | Arquivos |
|---|---|
| 1. Escolher arquivo | `entrega-1-escolher`; `entrega-1-tipo-recusado` (mensagem exata e "Continuar" desabilitado) |
| 2. Revisar | `entrega-2-revisar` (rascunho vazio, sem aviso); `entrega-2-revisar-substituicao` (`maxfiles=1`); `entrega-2-revisar-adicao` (variante `multi`); `entrega-2-revisar-declaracao` (variante `no-drafts`: declaração, "Este envio já conta como entregue." e "Enviar" desabilitado) |
| 3. Enviar | `entrega-3-enviar` (status relido, com "Enviar para avaliação"); `entrega-3-enviar-declaracao` (variante `no-drafts`: "Enviado para avaliação", sem passo 4); `entrega-3-erro` (`not_persisted`) |
| 4. Enviar para avaliação | `entrega-4-avaliacao` (F4.6: a declaração real do formulário de confirmação do mock, "Este trabalho é de minha autoria, exceto onde reconheci o uso do trabalho de outras pessoas.", com o checkbox obrigatório, o aviso de irreversibilidade e o botão desabilitado); `entrega-4-avaliacao-resultado` |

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
3. **F4.6, declaração exigida sem texto legível:** se o formulário de confirmação tem `submissionstatement` mas o rótulo vem vazio, o passo 4 mostra um erro e o botão fica desabilitado. Não há o que mostrar, e por isso não uso rótulo genérico. A consulta do passo 4 não refaz a leitura ao voltar o foco da janela, e qualquer erro na consulta mantém o botão desabilitado.
4. **`requiresSubmitForGrading` depois do envio:** no Moodle, o botão "Enviar tarefa" só aparece depois que existe rascunho. Por isso o dialog relê `GET .../submission-form` (só GETs) depois do passo 3 para decidir se mostra o passo 4.
5. **Sessão do Moodle nas rotas:** usam o cliente do contexto e só fazem login quando ainda não há sessão, como a sincronização.
6. **Status relido no banco:** `POST .../submission` e `.../submit-for-grading` gravam o status relido em `assignment_status`. O `feedback_hash` anterior é preservado, para a notificação de feedback continuar sendo da sincronização. As telas recarregam quando o dialog fecha, para o card "Vence primeiro" não desmontar com o resultado na tela.
7. **`author` do upload:** é o `first_name` de `meta`.
8. **Mock:** a escrita só é aceita nos cenários `submission*`, para a tarefa 5011. A 5031 é sempre só texto online. O contador `writes` conta toda POST de escrita, aceita ou não, e os testes de "zero escrita" usam esse contador. Fora dos cenários `submission*`, `editsubmission` devolve o formulário de texto online.
9. **Textos não especificados (curtos, pt-BR):**
   - tarefa não suportada: "Esta tarefa não aceita entrega de arquivo pelo faculdoug. Entregue pela página da tarefa no Moodle.";
   - tamanho acima do limite: "O arquivo passa do tamanho máximo de X.";
   - mensagens de erro com o passo;
   - o rótulo de reserva do checkbox do passo Revisar foi removido em `3e486e4`. Ver "Correções da auditoria".

## PARKED

Nenhum aberto.

O único PARKED da fase tratava da declaração do Moodle no envio para avaliação, no modo com rascunhos. Ela só existe no formulário de confirmação de `action=submit`, e o §12 só permitia esse GET depois da confirmação do usuário. O aprovador escolheu a opção (a), e a emenda F4.6 (`603b8f6`) entrou com o fingerprint `sha256:2f30dc66…12a8607`. O que a emenda mudou:
- **Passo 6 novo:** a leitura da declaração, só GET, antes do passo 4 da interface. O envio para avaliação virou o passo 7.
- **Rota nova:** `GET /api/assignments/:cmid/submit-for-grading-form`.
- **Passo 4:** mostra o texto real lido do Moodle.

Implementei em `4199c9d` e `4ace398` (ver a linha F4.6 na tabela de tasks).

## Revisão adversarial

Rodei três `readonly-checker` frescos e read-only.

1. **Etapa A (F4.1), antes do commit:** PASS, sem BLOCKING nem MAJOR. Corrigi um MINOR: `.PDF` e `.tar.gz` caíam em `unrecognized`.
2. **Etapa B, sobre o diff da fase, contra §12, §6.1, §7.2, §14, §16 e a spec `assignment-submission`:** FAIL, com 3 MAJOR e 3 MINOR, sem BLOCKING. Corrigi em `880e035`:
   - **MAJOR 2:** falha de transporte, sessão ou parse saía sem o passo (ou como 500). Agora sai como `step_failed` com o passo (desvio 2).
   - **MAJOR 3:** depois de uma entrega pelo "Vence primeiro", invalidar o dashboard desmontava o card e o dialog junto. Agora as telas recarregam ao fechar, e o card tem `key` por prazo. Há um E2E novo para esse caso.
   - **MINOR 1:** os contadores do mock não contavam POST recusada antes do handler. Criei o contador `writes`.
   - **MINOR 2:** corpo malformado no envio para avaliação passou a responder `invalid_body`, e `confirm` diferente de `true` responde `confirm_required`.
   - **MINOR 3:** `saveAssignmentView` sem linha anterior grava `feedback_hash` nulo, para a próxima sincronização ainda notificar.
   - **MAJOR 1:** não corrigido; está registrado em PARKED.

3. **F4.6, sobre `4199c9d`, contra a emenda `603b8f6`:** PASS, sem BLOCKING nem MAJOR, com 3 MINOR. Corrigi 2 em `4ace398`:
   - a consulta do passo 4 refazia a leitura ao voltar o foco da janela, e um erro nesse refetch deixava o botão habilitado. Agora não refaz, e qualquer erro desabilita o botão;
   - o título de um teste prometia "sem GET de action=submit", mas o teste só prova zero escrita. Ajustei o título.

   O terceiro MINOR era o rótulo de reserva do passo Revisar. A auditoria o elevou a MAJOR, e ele foi corrigido em `3e486e4` (ver "Correções da auditoria").

**Riscos residuais (Moodle real, não verificáveis aqui):**
- o efeito do GET `editsubmission`, que no Moodle prepara uma área de rascunho;
- o efeito do GET `action=submit`;
- o JSON real das respostas de upload e de delete.

## Correções da auditoria

A auditoria da Fase 4 deu FAIL, com o gate verde: 1 BLOCKING, 1 MAJOR, 1 MINOR e 1 NIT. Nenhum dos quatro pediu emenda. O fingerprint continua `sha256:2f30dc66…12a8607`: conferi antes de começar e antes do commit, e o `openspec validate --strict` passa. Corrigi só esses quatro findings, em `3e486e4`. Cada um teve um teste que rodou vermelho contra o código anterior:
- 8 falhas nos testes de unidade e integração (core, mock, web e rota);
- 3 falhas no E2E de entrega.

1. **BLOCKING: declaração lida do lugar errado.**
   - **Problema:** o parser lia a declaração em `label[for=id_submissionstatement]`. No Moodle real (`lib/form/templates/element-checkbox.mustache`, 4.1–5.0), o label sai vazio e o texto fica em `<span id="<id>_description">`. O mock e os fixtures punham o texto no label, e por isso os testes passavam.
   - **Parser:** a função `statement()` de `moodle/parsers/submission-form.ts` lê primeiro `#<id>_description` dentro do form. Só usa o label quando ele tem texto, e devolve `null` quando os dois estão vazios. Isso vale para o formulário de edição (`statementOnSave`) e para o de confirmação (passo 6).
   - **Mock:** `statementCheckbox` em `submission-data.ts` passou a usar a marcação real: label vazio, span `_description` e `aria-describedby`.
   - **Fixtures do core:** usam a mesma marcação. Há casos para o span, para o label com texto sem span e para label e span vazios.
2. **MAJOR: rótulo inventado no passo Revisar.**
   - **Problema:** com `statementOnSave` e `statementText` nulo, o passo Revisar inventava "Declaro que este envio é meu." e habilitava "Enviar".
   - **Correção:** o fallback saiu. Nesse caso, o passo mostra o mesmo erro do passo 4 ("O Moodle exige uma declaração, mas não consegui ler o texto dela. Envie pela página da tarefa."), e "Enviar" fica desabilitado.
   - **Cobertura:** o cenário novo do mock `submission-no-drafts-no-text` gera o checkbox com label e span vazios. Um E2E novo confere o erro exato, a ausência do checkbox, o botão desabilitado e zero escrita.
   - **Screenshot novo:** `entrega-2-revisar-declaracao-ilegivel-{light,dark}.png`. O passo Revisar com a declaração legível (`entrega-2-revisar-declaracao`) ficou igual.
3. **MINOR: contador de escrita incompleto.**
   - **Problema:** `counters.writes` contava só POST nas três rotas de escrita conhecidas.
   - **Correção:** um middleware em `server.ts` conta todo POST em `/moodle/*`, exceto o login, inclusive em caminho desconhecido. Há um teste no `server.test.ts`.
   - **Efeito nos testes:** como o AJAX de leitura da sincronização (`/moodle/lib/ajax/service.php`, POST) também passa a contar, os testes de rota e o E2E medem as escritas a partir de uma linha de base. Ela é gravada depois da sincronização do login e antes da ação.
4. **NIT: tipo com dois sufixos nunca casava.**
   - **Problema:** `extOf` pegava só o último sufixo, então `.tar.gz` nunca casava.
   - **Correção:** core, web e mock comparam `name.toLowerCase().endsWith(tipo)`, como o Moodle faz em `filetypes_util.php`.

**Revisão:** um `readonly-checker` fresco deu PASS, sem BLOCKING nem MAJOR. Os dois MINOR que ele apontou eram de texto: a linha do desvio 9 deste relatório, que ainda citava o rótulo de reserva, e o título de um teste do core, que ainda dizia "texto do rótulo". Ajustei os dois no commit deste relatório. A mudança no teste é só do título, feita depois do gate.

**Gate novo, sobre `3e486e4`:**

| Comando | Resultado |
|---|---|
| `pnpm lint` | 0 erro, 0 aviso |
| `pnpm typecheck` | sem erro |
| `pnpm test` | **27 arquivos, 445 testes, todos passaram**. Cobertura de `packages/core`: 98,45% de linhas e 90,13% de branches |
| `pnpm build` | `apps/web/dist` gerado; `index-*.js` com 853 kB, com o mesmo aviso de chunk acima de 500 kB |
| `pnpm e2e` | **14 specs, 78 testes, todos passaram** (1346 s): `submission` 10, `notes` 9, `home` 8, `login` 8, `attendance` 6, `shell` 6, `theme` 5, `courses` 4, `links` 4, `notifications` 4, `hours` 4, `smoke` 4, `calendar` 3, `settings` 3 |
| `pnpm check:secrets` | secretlint sem achados (código 0) |

Sobre a execução:
- Duas rodadas do gate morreram no meio do E2E, porque a sessão do terminal foi encerrada. Nas duas, a parte de unidade já tinha passado.
- A terceira rodou fora da sessão e passou de `pnpm lint` até `pnpm e2e`, encadeada com `&&`. O processo terminou quando o `check:secrets` mal tinha começado, sem gravar o código de saída. Rodei o `check:secrets` de novo, sozinho e sobre o mesmo commit, e ele saiu com código 0.
- Não toquei no servidor do aprovador na porta 4318. A limpeza encerrou só a árvore do vitest do E2E.

## Critérios de aceite (F4.G2), para o auditor

| AC | Situação |
|---|---|
| AC4.1 | Spike registrado acima. As divergências D1–D3 foram resolvidas pela emenda F4.5 (`318e271`), aprovada. O bug da sonda foi corrigido em `e74776d`. Os passos 6 e 7 (leitura da declaração e envio para avaliação) foram conferidos só na fonte (`MOODLE_405_STABLE`) |
| AC4.2 | Envio real com o aprovador presente, numa tarefa escolhida e autorizada por ele, no momento. Não foi feito por mim |

Não houve verificação contra o Moodle ou o GURI reais nesta fase, além do spike que o auditor rodou. Os testes automáticos e o E2E só usam o mock.

## Diff stat

`git diff --stat main..HEAD`, sem os screenshots e sem este relatório: 33 arquivos alterados, 3299 inserções e 39 remoções. Esse total inclui os 3 arquivos do openspec das emendas `318e271` e `603b8f6` e a marcação dos checkboxes. A conta não inclui os 60 screenshots binários de `docs/phase-reports/fase-4/`.

Commits da branch, em Conventional Commits e sem atribuição a ferramenta:

```
<este commit> docs: add audit fixes section to the phase 4 report and refresh screenshots
3e486e4 fix: read the statement from the Moodle description span, block Revisar without statement text, count every mock write and match types by suffix
69e95cb docs: fix wording about steps 6 and 7 in the phase 4 report
4744bfb docs: record F4.6 and the new gate in the phase 4 report, mark F4.6 and refresh screenshots
4ace398 fix(web): keep the grading button disabled when the statement refetch fails
4199c9d feat: read the grading statement before step 4 and show the real Moodle text
603b8f6 docs(spec): amend §12 to read the grading statement before step 4
6293b02 docs: add phase 4 report, mark F4.1-F4.5 and F4.G1 and add screenshots
880e035 fix: report the failing step on every submission error, count every mock write and keep the dialog until close
0af0e14 feat(web): add Entregar button and four-step submission dialog with statement and replace warnings
97bf5a5 feat(server): add assignment submission routes with confirm and statement gates
60d6c7c feat(core): add submission form parser, submitFile and submit for grading with mock submission scenarios
e74776d fix(server): read draft files from options.list in the submission-form probe
318e271 docs(spec): amend §12 after the F4.1 spike (empty accepted types, options.list, maxfiles > 1, statement on save)
649b5d4 feat(server): add read-only smoke:live --submission-form spike
```

Sem push e sem merge. Marquei F4.1–F4.6 e F4.G1; F4.G2 fica para o auditor e o aprovador.
