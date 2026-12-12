## Why

O faculdoug passou a atender vários alunos na fase M (PR #64, `f84304c`), e alunos de outros cursos do campus Alegrete vão usá-lo. A Grade, porém, desenha uma matriz fixa de Engenharia de Software (`apps/web/src/routes/app/grade/curriculo-engenharia-de-software.ts:1-3, 25-72`), com o selo "Engenharia de Software" fixo (`apps/web/src/components/app/AppShell.tsx:617`). As Horas usam os mínimos de ACG do PPC de ES (`apps/web/src/routes/app/HoursPage.tsx:217-223, 277-280`). Um aluno de Civil, Elétrica, Mecânica, Telecomunicações ou Ciência da Computação vê a grade e as regras de outro curso.

O GURI já entrega o que falta. O cabeçalho da Integralização traz `Curso:`, `Versão Currículo:` e `Código EMEC do curso:`. A tabela de componentes traz todos os obrigatórios da versão de matriz do aluno, com o período ideal (sondagem real de 2026-12-11, design §1). O app já baixa e parseia esse relatório em todo sync (`packages/core/src/sync/guri-sync.ts:175-180`).

## What Changes

- O parser da Integralização lê o cabeçalho (curso, versão do currículo, e-MEC) e grava os três no banco do aluno. `GET /api/academic` devolve `course`.
- A Grade é montada a partir da Integralização do aluno: caixas, semestres e nomes vêm do GURI. Pré-requisitos, vagas de CCCG, atalhos e os nomes do PPC vêm de um arquivo fixo por curso, um para cada um dos 6 cursos de graduação de Alegrete, em `packages/core`. O curso é casado pelo código e-MEC e, se o e-MEC não casar, pelos códigos em comum com a grade do aluno (mais da metade das caixas). O número de colunas segue o curso (9 ou 10).
- ES mantém os 5 eixos aprovados. Os outros 5 cursos usam como legenda as categorias do GURI (Obrigatórias, Estágio, TCC, CCCGs), nas mesmas cores. O dado de ES é corrigido pelo PPC 2025: dois nomes, a área de AL0331 e os pré-requisitos.
- Curso não reconhecido: grade do GURI sem setas, sem áreas e sem atalhos, com o nome do curso do GURI no selo.
- Sem Integralização sincronizada, a Grade mostra só "Sincronize o GURI para ver a sua grade.", sem selo e sem a dica do topo.
- As Horas usam o mínimo de ACG do curso nos grupos I, II e IV e o total exigido do GURI. "Unipampa na Comunidade" conta como ACEE.
- O servidor registra em log o curso lido, o currículo casado e a forma do casamento, e os rótulos do GURI não reconhecidos, sem dado pessoal.
- O mock ganha um aluno fictício por curso e um de curso desconhecido. A fixture da Integralização passa a seguir o layout real.

## Non-Goals

- Outros campi, pós-graduação, licenciaturas e cursos fora dos 6 bacharelados de Alegrete. Eles caem na grade de curso não reconhecido.
- Matriz de Telecomunicações versão 2027 e pré-requisitos próprios de matrizes antigas.
- Pré-requisitos lidos só por figura, cor, seta ou coordenada no PDF, pré-requisitos concomitantes e pré-requisitos por carga horária ou percentual.
- Design novo: nenhuma cor ou componente visual novo, exceto a frase de grade vazia, que reusa o estilo existente.
- Dados de demonstração da landing e sugestões de busca da biblioteca.
- Qualquer dado acadêmico no painel do administrador.

## Evidence And Scope

| Evidence | Status | Implication |
|---|---|---|
| `apps/web/src/routes/app/grade/curriculo-engenharia-de-software.ts:25-72` | VERIFIED | Matriz de ES fixa no cliente; sai |
| `apps/web/src/routes/app/grade/GradePage.tsx:65, 521-541, 747-765` | VERIFIED | Nove colunas, filtros e atalhos de ES fixos |
| `apps/web/src/components/app/AppShell.tsx:612-618` | VERIFIED | Selo com texto fixo |
| `apps/web/src/routes/app/HoursPage.tsx:217-240, 277-280` | VERIFIED | Mínimos e texto de ACG de ES |
| `packages/core/src/guri/parsers/integralizacao.ts:12-28, 41-87` | VERIFIED | Parser não lê cabeçalho; rótulo desconhecido vira `outro`/`null` em silêncio |
| GURI real, Integralização de um aluno de ES, 2026-12-11 | VERIFIED | `Curso:`, `Versão Currículo:`, `Código EMEC do curso:`; matriz inteira da versão com período ideal; C.H. 0.00 em não vencido |
| `packages/mock-unipampa/fixtures/guri/integralizacao.html:12-34` | VERIFIED | Fixture difere do layout real |
| `packages/core/src/db/repositories/meta.ts:10-20` | VERIFIED | Curso guardado em `meta`, sem migration |
| `apps/server/src/context.ts:140-165`, `apps/server/src/security.ts:46-70` | VERIFIED | Padrão de evento de log sem dado pessoal |
| PPCs vigentes dos 6 cursos (design, Anexos A–F) | VERIFIED | Pré-requisitos, vagas de CCCG e ACG por curso |
| Rótulos e e-MEC no GURI dos outros 5 cursos | UNKNOWN | Só ES foi visto; o log e a homologação fecham (design §10) |

## Impact

- Affected capabilities: `course-curriculum` (nova).
- Affected code: `packages/core` (parser, tipos, repositório, consulta, sync, dado fixo por curso), `apps/server/src/context.ts`, `apps/web` (Grade, AppShell, Horas, queries), `packages/mock-unipampa`, E2E da Grade e das Horas.
- Database/access-policy impact: três chaves novas na tabela `meta` do banco de cada aluno; nenhuma migration; nada no registro global nem no admin.
- Operational impact: dois eventos de log novos (`guri_course`, `guri_unknown_labels`). A release segue o fluxo normal, e a validação real é a homologação da fase M com alunos de outros cursos.
