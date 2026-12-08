## ADDED Requirements

### Requirement: Library Catalog Search

O servidor SHALL oferecer `GET /api/library/search?q=<texto>&page=<n>`, que busca no acervo público do Pergamum sem credencial e devolve 10 títulos por página, com tipo, autor, ano e os links do Pergamum (`design.md` §1 a §4). A busca sem resultado no Pergamum SHALL devolver lista vazia. A query inválida SHALL responder `400 invalid_query`. A falha do Pergamum SHALL responder 502 com `pergamum_unreachable` ou `pergamum_unexpected` e gerar um log sem o texto buscado.

#### Scenario: Busca paginada

- **GIVEN** o acervo com 12 títulos que contêm `dados`
- **WHEN** o app pede `q=dados&page=1` e depois `page=2`
- **THEN** a página 1 traz 10 títulos com `hasMore: true`
- **AND** a página 2 traz 2 títulos com `hasMore: false`

#### Scenario: Busca sem resultado

- **GIVEN** que o Pergamum responde 409 "Não existe registro cadastrado"
- **WHEN** o app busca um termo
- **THEN** a resposta é 200 com `total: 0` e `items: []`

#### Scenario: E-book com link

- **GIVEN** um resultado do tipo `( Ebooks )`
- **WHEN** a busca devolve esse título
- **THEN** o título tem `kind: 'ebook'` e `openUrl` igual a `<PERGAMUM_BASE_URL>acesso-restrito/<cod>`

#### Scenario: Query inválida

- **WHEN** o app busca com `q` de 2 caracteres, `page` fora de 1 a 50 ou um parâmetro desconhecido
- **THEN** a resposta é `400 invalid_query` e o Pergamum não é chamado

#### Scenario: Pergamum fora do ar

- **GIVEN** que o Pergamum responde 503, a página de firewall com 403 ou um redirect
- **WHEN** o app busca
- **THEN** a resposta é `502 pergamum_unreachable`
- **AND** o log `library_failed` não contém o texto buscado

#### Scenario: Busca repetida usa o cache

- **GIVEN** uma busca feita há menos de 10 minutos
- **WHEN** o app repete a mesma busca
- **THEN** o Pergamum não recebe requisição nova

### Requirement: Alegrete Copy Availability

O servidor SHALL oferecer `GET /api/library/titles/:id/copies`, que lê os exemplares públicos do título e devolve as contagens da biblioteca de Alegrete por situação (disponível, só consulta local, emprestado, indisponível), a data de devolução mais próxima, a separação por volume quando houver mais de um volume e o total dos outros campi (`design.md` §3.2, §4.3). A situação SHALL vir de `desc_situacao` e nunca de `existe_disponibilidade`.

#### Scenario: Livro com situações mistas

- **GIVEN** um título com, em Alegrete, um exemplar disponível, um só para consulta local e um emprestado com devolução em 14/12/2026
- **WHEN** o app pede os exemplares
- **THEN** a resposta tem `total: 3`, `available: 1`, `localOnly: 1`, `onLoan: 1` e `nextDue: '2026-12-14'`

#### Scenario: Emprestado com existe_disponibilidade S

- **GIVEN** um exemplar com `desc_situacao` `Emprestado` e `existe_disponibilidade` `S`
- **WHEN** os exemplares são resumidos
- **THEN** o exemplar conta como emprestado

#### Scenario: Sem exemplar em Alegrete

- **GIVEN** um título com 2 exemplares só em Bagé
- **WHEN** o app pede os exemplares
- **THEN** `alegrete.total` é 0 e `otherCampuses` é `[{ name: 'Bagé', total: 2 }]`

#### Scenario: Volumes separados

- **GIVEN** um título com exemplares `V. 1` e `V. 2` em Alegrete
- **WHEN** o app pede os exemplares
- **THEN** `alegrete.volumes` tem uma entrada para cada volume, com as suas contagens

#### Scenario: Título inexistente

- **GIVEN** que o Pergamum responde 404 para o código
- **WHEN** o app pede os exemplares
- **THEN** a resposta é `404 not_found`

### Requirement: Current Courses Bibliography

O servidor SHALL oferecer `GET /api/library/bibliography`, que consulta sem credencial a bibliografia pública do Pergamum de cada turma do semestre atual, pelo código da turma no GURI, e devolve as turmas com livros e a lista das turmas sem bibliografia no Pergamum (`design.md` §1, §2, §4). O servidor SHALL nunca enviar a credencial do aluno ao Pergamum. O cache SHALL ser apagado em "Sair e apagar dados", e uma chamada em andamento durante a limpeza SHALL não gravar nada.

#### Scenario: Cadeiras com e sem bibliografia

- **GIVEN** as turmas atuais `AL9001`, `AL9002`, `AL9003` e `AL9999`, e o Pergamum com bibliografia só para `AL9001` e `AL9003`
- **WHEN** o app pede a bibliografia
- **THEN** `courses` tem `AL9001` e `AL9003`, com os títulos de cada uma no formato da busca
- **AND** `missing` tem `AL9002` e `AL9999`

#### Scenario: Sem turma atual

- **GIVEN** que o banco não tem turma do semestre atual
- **WHEN** o app pede a bibliografia
- **THEN** a resposta é `{ courses: [], missing: [] }` e o Pergamum não é chamado

#### Scenario: Sem credencial no Pergamum

- **WHEN** o servidor consulta a bibliografia, a busca ou os exemplares
- **THEN** nenhuma requisição ao Pergamum leva o header `authorization` nem a matrícula ou a senha

#### Scenario: Cache por disciplina

- **GIVEN** a bibliografia consultada há menos de 6 horas
- **WHEN** o app pede a bibliografia de novo, com uma turma nova no semestre
- **THEN** o Pergamum recebe só a consulta da disciplina nova

#### Scenario: Limpeza apaga o cache

- **GIVEN** a bibliografia já carregada
- **WHEN** o aluno usa "Sair e apagar dados"
- **THEN** o próximo pedido consulta o Pergamum de novo
- **AND** uma consulta que estava em andamento durante a limpeza não deixa nada no cache

### Requirement: Library Page

O app web SHALL ter a página "Biblioteca" em `/app/biblioteca`, aberta pelo trilho no desktop e pela folha "Mais" no mobile. A página tem a seção "Bibliografia das cadeiras" e a seção "Buscar no acervo". Cada título que não é e-book SHALL mostrar o texto de exemplares em Alegrete da `design.md` §6.5. Cada e-book SHALL ter o link "Abrir no Pergamum" em nova aba e o aviso de que nem todo e-book abre (`design.md` §6).

#### Scenario: Acesso pela navegação

- **WHEN** o aluno clica em "Biblioteca" no trilho do desktop ou na folha "Mais" do mobile
- **THEN** a página abre
- **AND** a barra inferior do mobile continua com Início, Cadeiras, Calendário, Anotações e Mais

#### Scenario: Texto de exemplares

- **GIVEN** o livro com 1 de 3 exemplares disponível em Alegrete e 1 emprestado até 14/12/2026
- **WHEN** a linha aparece
- **THEN** ela mostra "1 de 3 disponível em Alegrete" e "1 só para consulta local · 1 emprestado (devolução prevista 14/12/2026)"

#### Scenario: Livro só em outro campus

- **GIVEN** o livro com 2 exemplares só em Bagé
- **WHEN** a linha aparece
- **THEN** ela mostra "Nenhum exemplar em Alegrete" e "Também em: Bagé (2)"

#### Scenario: Mostrar mais

- **GIVEN** a busca `dados` com 12 resultados
- **WHEN** o aluno clica em "Mostrar mais"
- **THEN** a lista passa a ter 12 títulos e o botão some

#### Scenario: Erro do Pergamum na página

- **GIVEN** o Pergamum fora do ar
- **WHEN** o aluno busca
- **THEN** a página mostra um `role="alert"` com "Não consegui falar com o Pergamum agora. Tente de novo em instantes." e o botão "Tentar de novo"

#### Scenario: Acessibilidade

- **WHEN** o axe roda com contraste em `[data-library]`, nos temas claro e escuro
- **THEN** não há violação serious nem critical
