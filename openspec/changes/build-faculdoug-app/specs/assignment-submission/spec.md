## ADDED Requirements

### Requirement: Submission Form Discovery

O sistema SHALL ler o formulário `editsubmission` da tarefa e informar se a entrega pelo app é suportada (presença de `files_filemanager` e do repositório `upload`), além dos tipos aceitos, do tamanho máximo, do número máximo de arquivos, dos arquivos existentes, da exigência de envio para avaliação com declaração e da declaração exigida já no formulário de edição (`statementOnSave`). Uma lista de tipos aceitos vazia significa qualquer tipo.

#### Scenario: Tarefa sem filemanager

- **GIVEN** uma tarefa só com texto online
- **WHEN** `GET /api/assignments/:cmid/submission-form` executa
- **THEN** responde `supported: false`
- **AND** a interface mostra só "Abrir no Moodle"

### Requirement: Confirmed File Submission

O sistema SHALL enviar um arquivo para a tarefa somente após confirmação explícita do usuário no passo de revisão, seguindo exatamente o fluxo de `design.md` §12 (validar, remover o arquivo anterior quando `maxfiles = 1` ou o de mesmo nome quando `maxfiles > 1`, fazer o upload, salvar, verificar). Quando `statementOnSave`, o envio MUST exigir que o usuário aceite a declaração no passo de revisão. O sucesso MUST ser declarado somente quando a releitura da página de status listar o arquivo.

#### Scenario: Envio bem-sucedido

- **GIVEN** o cenário `submission` do mock e um PDF de 200 KB
- **WHEN** o usuário escolhe o arquivo, revisa e clica "Enviar"
- **THEN** a interface mostra o status relido, com o nome do arquivo listado

#### Scenario: Tipo recusado

- **GIVEN** uma tarefa que aceita `.pdf`
- **WHEN** o usuário escolhe `trabalho.zip`
- **THEN** a interface bloqueia com "Tipo de arquivo não aceito nesta tarefa." e nada é enviado

#### Scenario: Arquivo não persistido

- **GIVEN** o mock salva sem registrar o arquivo
- **WHEN** o fluxo termina
- **THEN** a interface mostra o erro `not_persisted` e não declara sucesso

#### Scenario: Sem confirmação

- **WHEN** `POST /api/assignments/:cmid/submission` chega sem `confirm=true`
- **THEN** a resposta é 400 e nenhuma requisição de escrita vai ao Moodle

#### Scenario: Declaração exigida no envio

- **GIVEN** uma tarefa sem rascunhos cujo formulário de edição tem `submissionstatement`
- **WHEN** o usuário revisa sem marcar a declaração
- **THEN** o botão "Enviar" fica desabilitado
- **AND** `POST /api/assignments/:cmid/submission` sem `acceptStatement=true` responde 400 sem nenhuma requisição de escrita

#### Scenario: Vários arquivos permitidos

- **GIVEN** uma tarefa com `maxfiles = 20` e `a.pdf` no rascunho
- **WHEN** o usuário envia `b.pdf`
- **THEN** nada é removido e o status relido lista `a.pdf` e `b.pdf`

### Requirement: Submit For Grading Gate

Quando a tarefa exigir envio para avaliação, o sistema SHALL mostrar a declaração do Moodle e o aviso de irreversibilidade, e SHALL só enviar após o usuário marcar a declaração e clicar no botão desse passo.

#### Scenario: Envio para avaliação

- **GIVEN** o envio salvo em rascunho numa tarefa com `requiresSubmitForGrading`
- **WHEN** o usuário marca a declaração e confirma
- **THEN** o status relido tem `submitted: true`

#### Scenario: Declaração lida antes do aceite

- **GIVEN** uma tarefa com rascunhos cujo formulário de confirmação tem `submissionstatement`
- **WHEN** o passo de envio para avaliação abre
- **THEN** a interface mostra o texto da declaração lido do Moodle, obtido só com requisições GET
- **AND** nenhuma requisição de escrita acontece antes do clique no botão do passo

### Requirement: No Automated Real Submissions

Testes automáticos MUST NOT enviar arquivo ao Moodle real. O envio real SHALL ocorrer somente na auditoria, com o aprovador presente e autorizando a tarefa específica.

#### Scenario: Smoke só leitura

- **WHEN** `pnpm smoke:live --submission-form <cmid>` roda
- **THEN** além do POST de login, só requisições GET são feitas ao Moodle
- **AND** a saída contém apenas nomes de campos e opções
