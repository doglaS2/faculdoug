# Change: Biblioteca (acervo do Pergamum em Alegrete)

## Why

A biblioteca da Unipampa usa o Pergamum (`https://unipampa.pergamum.com.br`). Para saber se um livro existe em Alegrete e se tem exemplar livre, o aluno precisa abrir o site, buscar o título e entrar no detalhe de cada resultado. Para ver a bibliografia das cadeiras, precisa consultar o plano de ensino de cada disciplina, uma por uma.

A integração oficial do Pergamum é paga e fica fora. O próprio site do Pergamum é uma SPA que consome uma API JSON em `/api/`. A busca no acervo, os exemplares por biblioteca e a bibliografia de cada disciplina (pelo código, o mesmo do GURI) são públicos, sem login. Por isso o app nunca entra no Pergamum com a credencial do aluno. A versão com login da bibliografia só acrescentaria a divisão entre básica e complementar, e o aprovador dispensou. Os e-books aparecem na mesma busca, mas a maioria dos e-books em português não abre: o próprio Pergamum responde erro 500, inclusive na interface dele.

O aprovador quer uma aba "Biblioteca" onde o aluno veja quantos exemplares há em Alegrete e se estão disponíveis. Ela também mostra a bibliografia das cadeiras atuais e os e-books, com link para abrir no Pergamum.

## What Changes

- **Aba nova "Biblioteca"** em `/app/biblioteca`. No desktop, entra no trilho e na gaveta depois de "Anotações". No mobile, entra na folha "Mais".
- **Busca no acervo:** o aluno digita um título, autor ou assunto (3 caracteres ou mais) e vê 10 resultados por página, com "Mostrar mais". Cada resultado mostra título, autor, ano e tipo (livro, e-book ou outro tipo do Pergamum).
- **Exemplares em Alegrete:** para cada resultado que não é e-book, o app mostra quantos exemplares há na biblioteca de Alegrete e quantos estão disponíveis, só para consulta local, emprestados (com a data prevista de devolução mais próxima) ou indisponíveis por outro motivo. Volumes diferentes (V. 1, V. 2) aparecem separados. Sem exemplar em Alegrete, mostra "Nenhum exemplar em Alegrete" e os outros campi que têm o livro.
- **E-books:** aparecem marcados como e-book, com o link "Abrir no Pergamum" e o aviso de que nem todos abrem.
- **Bibliografia das cadeiras:** a aba lista as cadeiras do semestre atual que têm bibliografia no Pergamum. Cada cadeira abre a lista de livros, numa lista única, com a mesma linha de exemplares em Alegrete. As cadeiras atuais sem bibliografia no Pergamum aparecem numa nota.
- **Servidor:** cliente novo do Pergamum no core, sem login e sem credencial, três rotas novas sob `/api/library/` e cache curto em memória. O cliente faz uma requisição por vez ao Pergamum, com 300 ms de intervalo. Sem tabela nova e sem migration.
- **Mock:** o servidor mock serve um Pergamum fictício em `/pergamum/`, para os testes e o E2E.

## Non-Goals

- Login no Pergamum, para qualquer fim.
- Empréstimos, renovação, reserva, histórico e multas do aluno. Tudo isso exige login e, no caso de renovar e reservar, escrita no Pergamum.
- Divisão da bibliografia em básica e complementar (só existe na versão com login).
- Outros campi como foco. A contagem e a situação detalhada são só de Alegrete; os outros campi aparecem só como nome e total.
- Abrir o e-book dentro do app ou contornar o erro do Pergamum: o link leva ao site do Pergamum.
- Busca avançada (filtros por tipo, ano, idioma), capa do livro, resumo, referência ABNT.
- Notificação de livro que voltou a ficar disponível.
- Guardar o acervo ou a bibliografia no banco.

## Evidence And Scope

| Evidence | Status | Implication |
|---|---|---|
| `GET <pergamum>/api/v2/consulta/pesquisa_geral/<id>?termo_pesquisa=..&coluna_um=LIVRE&page=..&perPage=..&orderBy=obra&direction=C` responde 200 sem login, com `{totalRegistros, registros[]}` contendo `cod_acervo`, `obra`, `autor`, `ano_publicacao`, `desc_tipo_obra`, `tot_exemplares` (chamada real em 2026-12-07; "calculo" deu 597, "sommerville" deu 4) | VERIFIED | Fonte da busca, sem credencial |
| A mesma busca sem resultado responde 409 com `"Não existe registro cadastrado com o(s) filtro(s) utilizado(s)."` (chamada real) | VERIFIED | 409 vira lista vazia, não erro |
| O `<id>` da busca guarda a aba no servidor do Pergamum: reaproveitar um id usado numa busca de e-books devolveu e-books (chamada real) | VERIFIED | Um id aleatório novo por chamada |
| `GET <pergamum>/api/acervo/<cod>/exemplary-data` responde 200 sem login com `data.copies[]` por biblioteca (`descLibrary`, e `copies[]` com `volume`, `desc_situacao`, `desc_local_exemplar`, `data_dev_prevista_web`); código inexistente dá 404; e-book dá `copies: []` (chamadas reais) | VERIFIED | Fonte dos exemplares de Alegrete |
| Situações vistas: `Normal` + "Disponível no acervo", `Consulta local`, `Emprestado` com `data_dev_prevista_web` `"09/12/2026 00:00:00"`. `existe_disponibilidade` vale `S` mesmo para exemplar emprestado (chamadas reais) | VERIFIED | A situação sai de `desc_situacao`, nunca de `existe_disponibilidade` |
| `tot_exemplares` da busca soma todos os campi (Sommerville 8. ed.: 33 = 15 Alegrete + 18 Bagé) | VERIFIED | O total de Alegrete sai de `exemplary-data` |
| `GET <pergamum>/api/v2/consulta/plano_ensino/<id>?tipo_termos=99&coluna_um=DISCIPLINA&termo_pesquisa=<código>&condicao_um=AND&...` responde 200 sem login com os registros da bibliografia da disciplina, no mesmo formato da busca (6 a 9 títulos para cada uma das 4 disciplinas atuais do aprovador); código sem plano dá 409 (chamadas reais) | VERIFIED | Fonte da bibliografia, sem credencial |
| Os 4 códigos atuais do aprovador no GURI (lidos só os códigos, read-only, do banco local) existem no Pergamum com o mesmo código: `GET <pergamum>/api/consulta/disciplina/<código>` (chamadas reais) | VERIFIED | Casamento direto pelo código do GURI |
| A partir da VPS (IP Azure), com o user-agent do app pelo `fetch` do Node, busca, exemplares e bibliografia responderam 200 (chamada real) | VERIFIED | A produção alcança o Pergamum sem proxy hoje |
| O Pergamum responde 403 (página HTML de firewall) ao user-agent `Python-urllib/3.12` e ao user-agent do app enviado em bytes UTF-8 pelo curl; o mesmo user-agent `userAgent()` enviado pelo `fetch` do Node responde 200 (chamadas reais) | VERIFIED | 403 conta como `pergamum_unreachable`; L1.O confirma com o servidor real |
| `createFetchHttpClient` só tem `send()`, aceita POST com body string e header próprio, não tem `json()` (`packages/core/src/http/fetch-client.ts:37-53`, `http/types.ts:1-25`); `withThrottle` serializa por host (`http/throttle.ts:11-36`) | VERIFIED | Cliente próprio com `withThrottle` |
| Turmas atuais: `listGuriClasses` filtrado por `isSameTerm(toTerm(...), loadCurrentTerm(db, now))` (`packages/core/src/sync/guri-sync.ts:116-117`, `queries/common.ts:16-21`) | VERIFIED | Lista das cadeiras atuais para a bibliografia |
| Rota externa sob demanda: `ensureMoodle` e erros 502 `moodle_auth`/`moodle_unreachable`/`moodle_unexpected` (`apps/server/src/routes/assignments.ts:41-57`) | VERIFIED | Mesmo formato de erro |
| `LOG_REDACT` mascara a chave `code` (`apps/server/src/security.ts:42-56`) | VERIFIED | Logs da biblioteca usam `reason` |
| `wipeLocked` esquece os clientes e limpa cookies (`apps/server/src/context.ts:204-243`) | VERIFIED | O cliente e o cache da biblioteca entram ali |
| Barra mobile com 5 colunas travadas por E2E (`apps/web/src/components/app/AppShell.tsx:80-85`, `apps/web/e2e/shell.spec.ts:35-39`); folha "Mais" por `MORE_ITEMS` + `MORE_PATHS` (`AppShell.tsx:86,594-600`) | VERIFIED | Biblioteca entra na "Mais", sem mexer na barra |
| Web sem testing-library; testes unitários só de funções puras em `apps/web/src/lib/*.test.ts` (`vitest.config.ts:6`) | VERIFIED | Formatação da situação vira função pura testada |
| `smoke.spec.ts:26-27` aceita só `fase-(\d+|[grsv]\d+)` | VERIFIED | A fase `l1` exige alargar a regex |

## Impact

- Affected capabilities: `library` (nova)
- Affected code: `packages/core/src/pergamum/` (novo), `packages/core/src/api-types.ts`, `packages/core/src/index.ts`, `apps/server/src/config.ts`, `apps/server/src/context.ts`, `apps/server/src/app.ts`, `apps/server/src/routes/library.ts` (novo), `apps/web/src/router.tsx`, `apps/web/src/components/app/AppShell.tsx`, `apps/web/src/components/app/nav.ts`, `apps/web/src/lib/api.ts`, `apps/web/src/lib/queries.ts`, `apps/web/src/lib/library.ts` (novo), `apps/web/src/routes/app/LibraryPage.tsx` (novo), `packages/mock-unipampa`, `apps/web/e2e`
- Database/access-policy impact: nenhum (sem migration)
- Operational impact: variável nova `PERGAMUM_BASE_URL` (padrão `https://unipampa.pergamum.com.br/`). O servidor faz chamadas públicas ao Pergamum, sem credencial. Conflito textual esperado com a branch `ru-menu` em `config.ts`, `context.ts`, `api-types.ts`, mock e `smoke.spec.ts` (as duas alargam a mesma regex); quem fizer merge por último resolve.
