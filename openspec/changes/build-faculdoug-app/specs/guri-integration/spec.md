## ADDED Requirements

### Requirement: GURI Login And Session Detection

O core SHALL autenticar no GURI por POST em `ptl/sistema/login`, tratando como sucesso o corpo iniciado por `Location:`. O core SHALL considerar a sessão expirada quando a URL final contiver `/ptl/sistema/mensagemNaoLogado` ou quando o HTML contiver o input `name='senha'`. O core MUST NOT usar o `<title>` da página para detectar sessão.

#### Scenario: Login bem-sucedido

- **GIVEN** credenciais válidas no mock
- **WHEN** `GuriClient.login` executa
- **THEN** o cliente segue a URL após `Location:` e fica autenticado

#### Scenario: Captcha

- **GIVEN** o cenário `captcha`
- **WHEN** `GuriClient.login` executa
- **THEN** lança `AuthError('captcha_required')`
- **AND** o agendador entra em pausa de autenticação

#### Scenario: Redirecionamento de não logado

- **GIVEN** o cookie de sessão expirou
- **WHEN** uma página `/pta/*` redireciona para `/ptl/sistema/mensagemNaoLogado/normal`
- **THEN** o cliente refaz o login uma vez e repete a requisição

#### Scenario: Painel com título enganoso

- **GIVEN** uma página autenticada cujo título é "GURI - Login" e que não tem input `senha`
- **WHEN** o cliente avalia a sessão
- **THEN** a sessão é considerada válida

### Requirement: Current Term From GURI

A sincronização do GURI SHALL definir o termo atual a partir das opções selecionadas de `cmbAno` e `cmbSemestre` em `/pta/painel/meusHorarios/` (101 vira 1, 102 vira 2, 104 vira 3). Se a leitura falhar, SHALL manter o valor anterior.

#### Scenario: Termo lido

- **WHEN** a página tem 2026 e 102 selecionados
- **THEN** `meta.current_term` passa a ser "2026-2" e `current_term_source` passa a ser `guri`

### Requirement: Attendance Per Class

Para cada turma do termo atual, o sistema SHALL ler `/pta/diario/visualizar/<planoId>` e guardar os registros (data, modalidade, tipo, conteúdo, status pelo `alt` da imagem), além das contagens. A frequência SHALL ser calculada como `min(100, (presenças + justificadas do cabeçalho) / aulas lançadas)`, com status `ok` (≥ 85), `atencao` (≥ 75 e < 85) ou `risco` (< 75).

#### Scenario: Diário de referência

- **GIVEN** a fixture com 59 aulas lançadas, 51 presenças e 8 faltas
- **WHEN** o parser e o cálculo rodam
- **THEN** a frequência é 86.4 e o status é `ok`
- **AND** são 8 faltas, 59 registros e nenhum warning

#### Scenario: Contagem divergente

- **GIVEN** um diário cujo cabeçalho diz 10 aulas, mas com 9 registros de linha
- **WHEN** o parser roda
- **THEN** o resumo usa os números do cabeçalho e retorna `warnings: ['count_mismatch']`

#### Scenario: Presenças acima das aulas lançadas

- **GIVEN** um cabeçalho com 66 aulas lançadas e 67 presenças + justificadas
- **WHEN** o cálculo roda
- **THEN** a frequência é 100.0, sem erro

#### Scenario: Falta nova notificada

- **GIVEN** a turma tinha 8 faltas na sincronização anterior
- **WHEN** a nova leitura encontra 9
- **THEN** é criada a notificação `new_absence` "Falta registrada em {curso}"

#### Scenario: Primeira leitura sem alerta

- **GIVEN** uma turma lida pela primeira vez, já com status `risco`
- **WHEN** a sincronização termina
- **THEN** nenhuma notificação `attendance_risk` nem `new_absence` é criada

#### Scenario: Frequência entra em risco

- **GIVEN** a frequência anterior com status `atencao`
- **WHEN** a nova leitura dá 74.0
- **THEN** é criada a notificação `attendance_risk` "Frequência em risco em {curso}"
- **AND** sincronizações seguintes com o mesmo status não criam outra

### Requirement: Class History

O sistema SHALL guardar todas as turmas listadas em `/pta/diario/` (de todos os semestres), com código, nome, termo e carga horária, para compor o histórico na aba Anteriores.

#### Scenario: Histórico por semestre

- **WHEN** a sincronização do GURI termina
- **THEN** cada turma aparece com o termo correto (ano + "1. Semestre", "2. Semestre" ou "Inverno")

### Requirement: Complementary Hours

O sistema SHALL ler `/pta/aproveitamento` e guardar os grupos (carga solicitada, carga aprovada e período) e as solicitações (código, título, cargas e status), e SHALL exibir o progresso contra as metas opcionais definidas pelo usuário.

#### Scenario: Grupo exibido

- **GIVEN** um grupo "ACEE - Unipampa Cidadã" com 60h solicitadas e 60h aprovadas
- **AND** meta de 120h definida
- **WHEN** o usuário abre Horas
- **THEN** o card mostra "60 h aprovadas de 120 h" e a barra em 50%

### Requirement: GURI To Moodle Linking

O sistema SHALL vincular automaticamente uma turma do GURI a uma cadeira do Moodle do termo atual quando houver exatamente uma correspondência de nome normalizado. Caso contrário, o vínculo SHALL ficar pendente para escolha manual em Configurações → Vínculos. Vínculos manuais MUST NOT ser sobrescritos pela sincronização.

#### Scenario: Vínculo automático

- **WHEN** "AL0104-ADMINISTRACAO E EMPREENDEDORISMO" e "442960-ADMINISTRACAO E EMPREENDEDORISMO" estão no termo atual
- **THEN** cria-se o vínculo `auto`

#### Scenario: Nome abreviado

- **WHEN** "AL0347-RESOLUÇÃO DE PROBLEMAS VI" e o Moodle "RP VI 2026.2" estão no termo atual
- **THEN** nenhum vínculo é criado
- **AND** a turma aparece em "Turmas do GURI sem cadeira no Moodle" para escolha manual

#### Scenario: Recusa de vínculo preservada

- **GIVEN** o usuário marcou uma cadeira do Moodle como "sem vínculo" (`none`)
- **WHEN** a sincronização encontra uma turma do GURI com o mesmo nome
- **THEN** o vínculo continua `none`

#### Scenario: Duas turmas com o mesmo nome

- **WHEN** duas turmas do GURI do termo atual casam com a mesma cadeira do Moodle
- **THEN** nenhuma das duas recebe vínculo automático

#### Scenario: Vínculo manual preservado

- **GIVEN** o usuário vinculou manualmente "RP VI 2026.2" à turma de Resolução de Problemas VI
- **WHEN** a sincronização roda
- **THEN** o vínculo continua `manual`
