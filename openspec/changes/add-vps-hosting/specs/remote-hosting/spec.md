## ADDED Requirements

### Requirement: Public Origin Over Tailscale

Com `FACULDOUG_PUBLIC_ORIGIN` definida, o servidor SHALL aceitar o host dessa origem e SHALL aceitar essa origem em requisições mutantes, além dos hosts e origens locais. O servidor SHALL continuar escutando só em `127.0.0.1`. Sem a variável, o comportamento MUST ser o de hoje (`design.md` §2, §3).

#### Scenario: Host público aceito

- **GIVEN** o servidor com `FACULDOUG_PUBLIC_ORIGIN=https://faculdoug.exemplo.ts.net`
- **WHEN** chega `POST /api/notes` com `Host: faculdoug.exemplo.ts.net`, `Origin: https://faculdoug.exemplo.ts.net` e `X-Faculdoug: 1`
- **THEN** a requisição passa pelo middleware de segurança

#### Scenario: Outro host recusado

- **GIVEN** o servidor com `FACULDOUG_PUBLIC_ORIGIN=https://faculdoug.exemplo.ts.net`
- **WHEN** chega `GET /api/health` com `Host: outro.exemplo.ts.net`
- **THEN** a resposta é 403

#### Scenario: Modo local inalterado

- **GIVEN** o servidor sem `FACULDOUG_PUBLIC_ORIGIN`
- **WHEN** chega `GET /api/health` com `Host: faculdoug.exemplo.ts.net`
- **THEN** a resposta é 403

#### Scenario: Configuração inválida

- **WHEN** o servidor inicia com `FACULDOUG_PUBLIC_ORIGIN=http://faculdoug.exemplo.ts.net/app`
- **THEN** `loadConfig` lança "FACULDOUG_PUBLIC_ORIGIN inválida", sem o valor na mensagem

### Requirement: Moodle-Only Proxy

Com `MOODLE_PROXY_URL` definida, todo o tráfego do cliente Moodle SHALL passar pelo proxy HTTP indicado. O GURI, o Google e a checagem de instância MUST NOT usar o proxy (`design.md` §4).

#### Scenario: Moodle pelo proxy

- **GIVEN** um proxy HTTP de teste em `127.0.0.1` e `MOODLE_PROXY_URL` apontando para ele
- **WHEN** a sincronização roda contra o mock
- **THEN** o proxy recebe as requisições do Moodle e nenhuma do GURI

#### Scenario: Upload de entrega pelo proxy

- **GIVEN** `MOODLE_PROXY_URL` apontando para o proxy de teste
- **WHEN** `MoodleClient.submitFile` envia um arquivo ao mock
- **THEN** o mock recebe o arquivo com o nome e o conteúdo enviados

#### Scenario: Proxy fora do ar

- **GIVEN** `MOODLE_PROXY_URL` apontando para uma porta sem proxy
- **WHEN** a sincronização roda
- **THEN** o Moodle termina com erro de rede, o GURI sincroniza, e o log tem `moodle_proxy_error` sem a URL do proxy

### Requirement: Encrypted File Credential Vault

Com `FACULDOUG_CREDENTIALS=file`, a senha da Unipampa e as entradas Google SHALL ser gravadas em arquivos cifrados com AES-256-GCM, com a chave lida de `FACULDOUG_CREDENTIALS_KEY_FILE`, e SHALL sobreviver ao reinício do servidor. O texto puro MUST NOT aparecer em disco nem em log (`design.md` §5).

#### Scenario: Senha sobrevive ao reinício

- **GIVEN** o modo `file` com uma chave válida
- **WHEN** o aluno entra com matrícula e senha e o servidor é reiniciado
- **THEN** a sessão volta sem pedir a senha, e o arquivo `unipampa.enc` não contém a senha em texto

#### Scenario: Chave errada

- **GIVEN** arquivos `.enc` gravados com uma chave
- **WHEN** o servidor inicia com outra chave
- **THEN** as credenciais ficam em `memory`, a tela mostra o aviso de chaveiro indisponível, e o servidor continua no ar

#### Scenario: Sair e apagar dados

- **GIVEN** o modo `file` com senha e conta Google gravadas
- **WHEN** o aluno usa "Sair e apagar dados" e desconecta e apaga os dados Google
- **THEN** os arquivos `unipampa.enc`, `google-client.enc` e `google-token.enc` não existem mais

### Requirement: Google Connect By Pasting The Callback Address

O servidor SHALL aceitar o endereço da página de retorno do OAuth colado pelo aluno e SHALL concluí-lo com o mesmo tratamento do callback do listener. Com `FACULDOUG_PUBLIC_ORIGIN`, Configurações SHALL mostrar o campo para colar enquanto a conexão está em andamento (`design.md` §6).

#### Scenario: Conectar colando

- **GIVEN** o servidor com `FACULDOUG_PUBLIC_ORIGIN` e o cliente Google do mock salvo
- **WHEN** o aluno clica em Conectar, autoriza, cola o endereço `http://127.0.0.1:<porta>/?code=...&state=...` em "Endereço da página" e clica em "Concluir conexão"
- **THEN** a rota responde 204 só depois da troca do código, e `GET /api/google/status` logo em seguida mostra `connected: true`

#### Scenario: Endereço errado

- **WHEN** o aluno cola um endereço com outra porta, outro host, `https`, ou sem `state` e sem `error`
- **THEN** a rota responde 400 `invalid_callback_url` sem encerrar a conexão em andamento, e a tela mostra "Esse endereço não é o da página de retorno. Copie o endereço inteiro, que começa com http://127.0.0.1."

#### Scenario: Conexão expirada

- **GIVEN** nenhuma conexão em andamento
- **WHEN** o aluno envia um endereço
- **THEN** a rota responde 409 `no_connect_in_progress`, e a tela mostra "A conexão expirou. Clique em Conectar de novo."

#### Scenario: Callback usado uma vez só

- **GIVEN** um callback já entregue, pelo listener ou colado
- **WHEN** o mesmo endereço é colado de novo
- **THEN** a rota responde 409 `no_connect_in_progress`, e nenhuma troca de código acontece

### Requirement: Daily Database Backup

O comando de backup SHALL gravar uma cópia consistente do banco por dia, com modo `0600`, e SHALL manter só as 7 mais recentes (`design.md` §7).

#### Scenario: Poda

- **GIVEN** 7 backups de dias anteriores
- **WHEN** o backup roda
- **THEN** existem 7 arquivos, o mais antigo foi apagado, e o novo abre com as mesmas linhas do banco

### Requirement: Optional VPS Documentation

O README SHALL ter a seção "Rodar numa VPS (opcional)". Ela SHALL dizer que a VPS é opcional, SHALL avisar que o app não tem login próprio e que a fronteira de acesso é a rede Tailscale, e SHALL explicar o proxy do Moodle (`design.md` §9).

#### Scenario: Seção presente

- **WHEN** o teste do README roda
- **THEN** a seção existe, contém "opcional", `MOODLE_PROXY_URL` e o aviso de que o app não tem login
