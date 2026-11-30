# Relatório do Teste final de aceitação

- **Branch:** `aceitacao-final`, criada a partir de `main` atualizada (`494ba13`, merge do PR #15). A Fase 6 segue ADIADA.
- **Change:** `build-faculdoug-app`.
- **Fingerprint aprovado vigente:** `sha256:8439b6cdaddce2fc0d2e50aede34fd34ebc56254275aace6fb28b271893c2635`.
  - Conferi no início, depois de cada passo e depois de marcar os checkboxes. Marcar não muda o valor.
  - Método do contrato: arquivos do diretório da change em ordem, caminho relativo a esse diretório, CRLF trocado por LF, `[x]` normalizado para `[ ]` no `tasks.md`, manifesto `<sha>  <path>\n`.
  - Marquei os checkboxes preservando o CRLF do `tasks.md`, sem `sed`.
- **Marcados por mim:** FINAL.1, FINAL.2 e FINAL.5. A FINAL.7 **não** foi marcada (motivo abaixo). FINAL.3 e FINAL.4 esperam a conta real e o aprovador, e a FINAL.6 é do auditor.

## Resumo

| Item | Resultado |
|---|---|
| FINAL.1 | Verde: `pnpm e2e` completo numa só execução, 118 testes em 19 specs, mais axe em todas as rotas nos dois temas |
| FINAL.2 | Verde: `apps/web/e2e/journey.spec.ts` com os 10 passos, contra o mock |
| FINAL.3 | Verde (auditor, com o aprovador): `pnpm smoke:live` com `exit=0`, Moodle e GURI |
| FINAL.4 | Verde (auditor, com o aprovador): clone novo, install, build, start e primeira sincronização sem erro |
| FINAL.5 | Verde: `pnpm check:secrets` ok, histórico sem segredo nem dado pessoal encontrado, fixtures só com "ALUNO TESTE" |
| FINAL.6 | Verde (auditor): `readonly-checker` PASS, 106 cenários cobertos depois de dois testes novos |
| FINAL.7 | Verde (auditor): validação strict ok e todas as tasks marcadas, exceto as da Fase 6 adiada |

## FINAL.2 — Jornada ponta a ponta

`apps/web/e2e/journey.spec.ts`, commit `ad80555`. Roda contra o mock, como os outros specs: o servidor do E2E aponta `MOODLE_BASE_URL` e `GURI_BASE_URL` para `127.0.0.1:4400`. O PDF é fictício (cabeçalho `%PDF-1.4` e preenchimento, 200 KB), gerado num diretório temporário e apagado no fim.

| Passo | O que o teste faz e confere |
|---|---|
| 1 | Sem sessão, abre `/`, rola a landing até o fim e volta ao topo, e clica "Entrar no sistema" (`[data-open-login]`) |
| 2 | Preenche matrícula e senha de teste no modal, envia, chega em `/app` e espera a sincronização ficar ociosa |
| 3 | Vê o banner "Vence primeiro" com "Trabalho de Listas Encadeadas" |
| 4 | Abre Estruturas de Dados II pelo card de Cadeiras; a frequência mostra 86,4% e 59 registros, e o conteúdo tem as seções "Geral", "Unidade 1 — Listas" e "Unidade 2 — Árvores" |
| 5 | Cria uma anotação por "Nova anotação", define a data de hoje no seletor ("Hoje"), confere `dueDate` na API e acha a nota no painel do dia no Calendário |
| 6 | Com o cenário `new-activity`, clica Sincronizar e recebe o toast "Nova tarefa em Calculo Numerico: Trabalho Final" |
| 7 | Com o cenário `submission`, entrega o PDF na tarefa 5011: escolher, revisar, enviar ("Rascunho (não enviado)") e enviar para avaliação com a declaração ("Enviado para avaliação") |
| 8 | Em Notificações, "Marcar todas como lidas" zera o badge e a lista fica sem não lidas |
| 9 | Troca o tema para Escuro no alternador do cabeçalho; `html.dark` vale, a escolha fica gravada e sobrevive ao reload |
| 10 | Em Configurações, "Sair e apagar dados" com confirmação leva a `/login`, e a sessão deixa de existir. Num login novo pela API, a anotação da jornada não existe mais (os dados locais foram apagados) |

No fim, o teste volta a escolha de tema do `localStorage` para "Sistema", porque o navegador do agent-browser é compartilhado com os outros specs.

O mesmo arquivo tem um segundo teste para a FINAL.1: axe sem violações serious ou critical nas 12 rotas do router, nos dois temas.
- Rotas do app: `/app`, `/app/cadeiras`, `/app/cadeiras/m101`, `/app/grade`, `/app/calendario`, `/app/horas`, `/app/anotacoes`, `/app/notificacoes` e `/app/configuracoes`.
- Rotas públicas, depois do logout: `/`, `/sobre` e `/login`.
- A regra `color-contrast` fica desligada, como em todas as telas portadas dos designs (§13.4 "Contraste").

Rodada isolada (`pnpm e2e journey`): 2 testes passaram em 160 s.

## FINAL.1 — Suite E2E completa

Gate inteiro rodado desacoplado (`Start-Process cmd /c`, log em arquivo) sobre `ad80555`, na porta 4317, sem abrir o app nela durante a execução:

| Etapa | Resultado |
|---|---|
| `pnpm lint` | ok |
| `pnpm typecheck` | ok |
| `pnpm test` | 512 passaram (34 arquivos), nenhuma falha |
| `pnpm build` | ok |
| `pnpm --filter web check:chunks` | ok |
| `pnpm e2e` | **118 passaram (19 specs, 2343 s), nenhuma falha**, numa só execução |
| `pnpm check:secrets` | ok |

Os 19 specs são `attendance`, `calendar`, `courses`, `date-picker`, `design-port`, `grade`, `home`, `hours`, `journey`, `landing`, `links`, `login`, `notes`, `notifications`, `settings`, `shell`, `smoke`, `submission` e `theme`. Além da varredura de rotas do `journey`, os specs de cada tela rodam axe nos dois temas.

Os specs regravam os screenshots em `docs/phase-reports/fase-5/` (`FACULDOUG_PHASE` padrão é 5). Restaurei esses arquivos depois do gate, para o relatório da Fase 5 continuar com os screenshots auditados.

## FINAL.5 — Segredos e dados pessoais

Registro só os comandos. Os valores buscados não aparecem aqui. Nos padrões abaixo, um caractere entre colchetes evita que este arquivo case com a própria busca.

| Verificação | Comando | Resultado |
|---|---|---|
| secretlint | `pnpm check:secrets` | ok (no gate acima) |
| Credencial OAuth do Google nos arquivos versionados | `git grep -n -E 'GOCS[P]X\|client_secre[t]_' HEAD` | nenhuma ocorrência |
| A mesma busca no histórico inteiro | `git log -p --all \| grep -c -E 'GOCS[P]X\|client_secre[t]_'` | 0 |
| Arquivos de credencial versionados | `git ls-files \| grep -iE 'client_secret\|credentials\.json\|\.env$'` | nenhum |
| Senha em atribuições no histórico | `git log -p --all \| grep -oiE "(password\|senha\|passwd)['\"]?\s*[:=]\s*['\"][^'\"]+['\"]"`, agrupado por valor | só valores de teste (`senha-teste`, `senha-errada`, `senha-velha`, `p1`–`p3`, `y`) e o rótulo "Mostrar senha" |
| Matrícula: números de 9 a 11 dígitos nas linhas adicionadas ou removidas do histórico | `git log -p --all \| grep -E '^[+-]' \| grep -oE '(^\|[^0-9.])[0-9]{9,11}([^0-9]\|$)'`, agrupado | só a matrícula de teste `0000000000`, valores sintéticos de teste (sequências como `1234567890` e `1111111111`, um `itemid` fictício), um trecho de um hash de fingerprint, um `timesort` de teste e timestamps Unix de fixtures (2024–2026) |
| Nomes em maiúsculas (formato do GURI e do Moodle) no histórico | `git log -p --all \| grep -E '^[+-]' \| grep -oE "[A-ZÁÉÍÓÚÂÊÔÃÕÇ]{3,}( (DA\|DE\|DO\|DOS\|DAS\|E))? [A-ZÁÉÍÓÚÂÊÔÃÕÇ]{3,}"`, agrupado | só "ALUNO TESTE", nomes de disciplinas, SQL, texto de licença e títulos de seções de design |
| Nomes nas fixtures do mock | `git grep -n -iE "nome[^a-z]\|aluno\|usuário:\|bem-vindo\|userfullname" HEAD -- 'packages/mock-unipampa/*'` e `git grep -n -iE "docente\|professor\|teacher" HEAD -- packages/mock-unipampa/fixtures` | o aluno é sempre "ALUNO TESTE" com a matrícula `0000000000`; a única docente é "Professora Fictícia" |

- Os nomes de autor dos commits são a identidade git do titular do repositório, o mesmo nome do `LICENSE`. Não são dados de fixture.
- A landing usa o primeiro nome fictício "Ana" na prévia (`apps/web/src/routes/landing/demo-data.ts`). Não é dado de aluno.
- A busca por senha e por matrícula usa padrões genéricos, porque eu não conheço os valores reais. A conferência contra os valores reais é do auditor, que busca em memória.

## FINAL.7 — Validação e tasks

- `npx openspec validate build-faculdoug-app --strict --no-interactive` responde "Change 'build-faculdoug-app' is valid".
- **Não marquei a FINAL.7.** O critério é "todas as tasks marcadas, exceto as da Fase 6 adiada", e fora da Fase 6 ainda ficam desmarcadas:
  - **F0.G2, F1.G2 e F4.G2:** critérios de aceite do auditor e do aprovador, com login real, `smoke:live` real e o envio real do AC4.2. Não fui eu que verifiquei.
  - **FINAL.3, FINAL.4 e FINAL.6:** dependem da conta real e do aprovador, ou são do auditor.
  - **FINAL.7:** é este próprio item.
  - **V.1 e V.2**, da seção "Validação da spec". A V.1 tem o mesmo comando acima, que está verde. A V.2 foi a revisão de antes da aprovação. Deixei as duas como estavam, porque a ordem foi marcar só os FINAL.
- A FINAL.7 pode ser marcada quando o auditor e o aprovador fecharem as G2 pendentes e os FINAL.3, FINAL.4 e FINAL.6, e alguém decidir sobre V.1 e V.2.

## FINAL.3 e FINAL.4 — Roteiro para executar com o aprovador

Não rodei nada contra o Moodle ou o GURI reais. Os comandos abaixo não gravam senha nem matrícula em arquivo. A credencial é digitada só na tela de login do app e fica no chaveiro do sistema operacional (serviço `faculdoug`, conta `unipampa`).

**Cuidados antes de começar**
- O chaveiro é **compartilhado** entre todas as cópias do faculdoug nesta conta do Windows, inclusive a instância de uso real (porta 4318). "Sair e apagar dados" em qualquer cópia **apaga a credencial do chaveiro para todas**. Na instalação limpa, não use esse botão: pare o servidor com Ctrl+C e apague o diretório.
- A instalação limpa usa a porta padrão 4317. Não rode `pnpm e2e` ao mesmo tempo.
- Para não tocar no banco da instância real, a instalação limpa usa um diretório de dados novo, por meio da variável `FACULDOUG_DATA_DIR`, que o README documenta.

### FINAL.3 — `pnpm smoke:live` (PowerShell, na raiz deste repositório)

O smoke lê a credencial do chaveiro e roda só leitura contra o Moodle e o GURI reais. Ele imprime apenas contagens, booleanos e chaves da allowlist de `apps/server/scripts/smoke-output.ts`.

```powershell
cd C:\faculdoug
pnpm install
pnpm smoke:live
echo "exit=$LASTEXITCODE"
```

- Se aparecer "Sem credencial no chaveiro. Faça login no app primeiro.", faça o login real uma vez, por exemplo pela instalação limpa da FINAL.4 (passo 6), e rode `pnpm smoke:live` de novo.
- Verde = `exit=0`, com `moodle.login=ok`, `guri.login=ok` e as chaves das Fases 0, 1 e 2 dentro dos limites de AC0.2, AC1.1 e dos critérios da Fase 2.
- A saída pode ir para o relatório como está, porque não tem valor pessoal (allowlist).

### FINAL.4 — Instalação limpa no Windows (PowerShell, fora do repositório)

```powershell
# 1. Diretório vazio fora do repositório (o comando falha se ele já existir)
$base = Join-Path $env:TEMP "faculdoug-instalacao-limpa"
New-Item -ItemType Directory $base
cd $base

# 2. Clone novo
git clone https://github.com/doglaS2/faculdoug.git
cd faculdoug

# 3. Requisitos do README
node -v        # precisa mostrar v24.x
corepack enable
pnpm -v        # 10.x

# 4. Instalação do README
pnpm install
pnpm build

# 5. Diretório de dados novo, para não tocar no banco da instância real
$env:FACULDOUG_DATA_DIR = Join-Path $base "dados"

# 6. Sobe o servidor em http://127.0.0.1:4317 e abre o navegador
pnpm start
```

7. No navegador aberto, o aprovador clica "Entrar no sistema" e faz o login real.
8. Espera a primeira sincronização: a pílula do cabeçalho passa a "Atualizado há …", e Início, Cadeiras e Calendário mostram dados.
9. Em outro PowerShell, confira o estado sem expor dado pessoal:
   ```powershell
   curl.exe -s -H "X-Faculdoug: 1" http://127.0.0.1:4317/api/sync/status
   netstat -ano | findstr 4317
   ```
   Esperado: `running` falso e `lastRun.moodle` e `lastRun.guri` com `finishedAt` e sem erro. O `netstat` só mostra `127.0.0.1:4317`.
10. Ctrl+C no PowerShell do `pnpm start`. Depois, para limpar, sem "Sair e apagar dados":
    ```powershell
    cd $env:TEMP
    Remove-Item -Recurse -Force (Join-Path $env:TEMP "faculdoug-instalacao-limpa")
    ```

### FINAL.4 — Linux (se o aprovador tiver uma máquina ou VM)

```bash
base="$(mktemp -d)/faculdoug-instalacao-limpa" && mkdir -p "$base" && cd "$base"
git clone https://github.com/doglaS2/faculdoug.git && cd faculdoug
node -v && corepack enable && pnpm -v
pnpm install && pnpm build
FACULDOUG_DATA_DIR="$base/dados" pnpm start
# login real no navegador e primeira sincronização, como no Windows (passos 7 a 9)

# service:install (sem o servidor de teste no ar: Ctrl+C antes)
pnpm service:install
pnpm service:status
systemctl --user status faculdoug --no-pager
pnpm service:uninstall
pnpm service:status
```

- O serviço do systemd usa o diretório de dados padrão (`~/.local/share/faculdoug`), não o `FACULDOUG_DATA_DIR` da sessão.
- Numa VM descartável isso não importa. Numa máquina de uso, confira o diretório antes.

### Observações sobre o README para a FINAL.4

A FINAL.4 manda seguir "só o README". Encontrei dois pontos, que não corrigi porque estão fora da ordem desta tarefa:
- A seção "Instalação" começa em `pnpm install` e não tem o `git clone` (o comando só aparece no rodapé da landing).
- Na tabela "Iniciar junto com o computador", as barras invertidas sumiram dos caminhos do Windows: aparecem `<dados>launcher.vbs` e `HKCUSoftwareMicrosoftWindowsCurrentVersionRun`.

## FINAL.6

É do auditor (`readonly-checker` no repositório inteiro, contra os delta specs). Não rodei.

## Commits

- `ad80555` test(e2e): jornada ponta a ponta contra o mock e varredura de axe em todas as rotas nos dois temas.
- O commit deste relatório marca FINAL.1, FINAL.2 e FINAL.5 no `tasks.md`.

Sem push e sem merge.

## Fechamento do auditor

Esta seção é do auditor e registra o que foi feito depois do relatório do executor.

### Gates das fases e da spec
- Marquei F0.G2, F1.G2 e F4.G2, que eu já tinha auditado antes dos merges das Fases 0, 1 e 4, e V.1 e V.2 (validação strict verde e checker independente aprovado antes da aprovação da spec).
- O README ganhou o `git clone` na seção "Instalação", e os caminhos do Windows voltaram a ter as barras invertidas (`8b4379f`).

### FINAL.2
Rodei `pnpm e2e journey` de novo: 2 testes passaram.

### FINAL.5 com os valores reais
O aprovador forneceu a matrícula e a senha reais só para esta conferência, fora de qualquer arquivo. Busquei os dois valores no histórico inteiro (`git log -p --all`) e nos arquivos do repositório no disco: nenhuma ocorrência. Os valores não aparecem neste relatório.

### FINAL.6
O `readonly-checker` revisou o repositório inteiro contra os delta specs e deu PASS: 104 de 106 cenários com teste. Para os outros dois, escrevi os testes que faltavam (`49e615d`):
- `home.spec.ts`: a pílula mostra "Sincronizando…" durante a primeira sincronização;
- `fonts.test.ts`: nenhuma fonte vem de servidor remoto, e as fontes vêm dos pacotes Fontsource.

Rodei `pnpm e2e home` (11 testes) e o teste de unidade novo (2 testes): todos passaram.

### FINAL.3
Na primeira tentativa, o GURI estava fora do ar: a página inicial respondia HTTP 500 para qualquer acesso, sem login. Isso revelou um defeito. O `GuriClient.login` tratava 5xx com corpo vazio como `invalid_credentials`, e isso pausaria a fonte e pediria a senha de novo. Corrigi (`ddfb73f`): agora essa resposta vira `login_unexpected`, que a engine trata como erro de rede, sem pausar. O teste com resposta 500 falhou antes da correção e passou depois. Lint, typecheck e 515 testes de unidade ficaram verdes.

Com o GURI de volta, `pnpm smoke:live` terminou com `exit=0`:

```text
moodle.login=ok
moodle.courses.all=28
moodle.courses.current=3
moodle.deadlines=2
moodle.notifications=6
moodle.contents.current_with_sections=3
moodle.assign.read=7
moodle.assign.with_submission_status=7
moodle.firstName.found=true
guri.login=ok
guri.term.found=true
guri.classes.all=29
guri.classes.current=3
guri.diary.parsed=3
guri.diary.count_mismatch=0
guri.hours.groups=2
links.auto=2
links.pending=1
```

### FINAL.4
- **Instalação:** fiz um clone novo da branch `aceitacao-final` num diretório vazio em `%TEMP%`, com Node 24.19.0 e pnpm 10.28.0, e rodei `pnpm install`, `pnpm build` e `pnpm start`, com `FACULDOUG_DATA_DIR` num diretório novo.
- **Login:** o app encontrou a credencial real no chaveiro do Windows, que é compartilhado com a instância de uso do aprovador, e fez o login com ela. Por isso a tela de login não apareceu.
- **Primeira sincronização:** terminou sem erro, com Moodle em 12 s e GURI em 30 s. O servidor escutava só em `127.0.0.1:4317`.
- **Conferência:** o aprovador conferiu Início, Cadeiras e Calendário com os dados dele.
- **Encerramento:** parei o servidor pelo PID e apaguei o diretório, sem usar "Sair e apagar dados".
- **Linux:** não foi verificado, porque não havia máquina Linux disponível.

