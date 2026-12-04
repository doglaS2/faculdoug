# faculdoug

faculdoug é uma aplicação **local** que junta, num lugar só, o que o aluno da Unipampa usa no
**GURI** (frequência, cadeiras, horas) e no **Moodle** (prazos, conteúdos, tarefas e notificações).
Cada aluno clona este repositório e roda na própria máquina. Não existe servidor hospedado.

> **Aviso:** projeto independente de um aluno. **Não é um sistema oficial da Unipampa.**

## Requisitos

- [Node.js 24](https://nodejs.org/) (`node -v` precisa mostrar `v24.x`)
- [pnpm 10](https://pnpm.io/) (`corepack enable` ativa a versão fixada no `package.json`)

## Instalação

```bash
git clone https://github.com/doglaS2/faculdoug.git
cd faculdoug
pnpm install
pnpm build
pnpm start
```

`pnpm start` sobe o servidor em `http://127.0.0.1:4317` e abre o navegador. Se você rodar
`pnpm start` de novo com ele já no ar, o comando só avisa "faculdoug já está rodando…" e abre o
navegador.

O servidor escuta **somente** em `127.0.0.1`: nada fica acessível para outras máquinas da rede.

Com o servidor no ar, a sincronização com o Moodle e o GURI roda 5 segundos depois de iniciar e, depois,
a cada 30 minutos. O botão "Sincronizar" da barra superior pede uma execução na hora.

### Cadeira aparecendo duas vezes

O app liga cada turma do GURI à cadeira do Moodle **pelo nome**. Ele só liga sozinho quando os nomes
coincidem, ignorando acentos, maiúsculas e o código no começo. Se o professor abreviou ou acrescentou
algo no Moodle (por exemplo "RP VI 2026.2" para "Resolução de Problemas VI"), a mesma cadeira aparece
em dois cards:

- um com o selo **Sem Moodle**, só com a frequência do GURI;
- outro com o conteúdo do Moodle, sem frequência.

Para juntar, abra **Configurações → Vínculos** e, na linha da cadeira do Moodle, escolha a turma do
GURI. Fica um card só, com conteúdo e frequência, e a escolha vale nas próximas sincronizações.

### Iniciar junto com o computador

| Comando | O que faz |
|---|---|
| `pnpm service:install` | Windows: grava um launcher oculto em `<dados>\launcher.vbs` e o valor `faculdoug` na chave `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` (não pede administrador). Linux: cria e habilita `~/.config/systemd/user/faculdoug.service` |
| `pnpm service:status` | Informa se está instalado e se o servidor está rodando |
| `pnpm service:uninstall` | Desfaz tudo o que o `install` criou |

## Conta Google

O faculdoug mostra no Calendário e no Início os eventos e convites do Google Agenda da sua conta
`@unipampa.edu.br`, e na Caixa de entrada os e-mails do Gmail, separados por categoria, e as conversas do
Google Chat. Para isso, cada aluno cria o **próprio** projeto no Google Cloud (uns 10 minutos)
e carrega no app o arquivo do cliente OAuth desse projeto. O repositório não tem nenhum cliente,
segredo ou token do Google.

1. Entre em [console.cloud.google.com](https://console.cloud.google.com) com a conta `@unipampa.edu.br`
   e confira, no seletor de organização, que está em `unipampa.edu.br`.
2. Crie um projeto (qualquer nome, por exemplo `faculdoug`).
3. Em "APIs e serviços" → "Biblioteca", ative a **Gmail API**, a **Google Calendar API**, a
   **Google Chat API** e a **Google People API**.
4. Em "Google Auth Platform" → "Branding", use o nome do app "faculdoug" e o seu próprio e-mail como
   e-mail de suporte. Em "Público", escolha **Interno**.
5. Em "Clientes" → "Criar cliente", escolha o tipo **App para computador** e baixe o JSON.
6. No FaculDoug: Configurações → Conta Google → "Carregar arquivo do cliente (.json)" →
   "Conectar conta Google". Aprove na aba do Google que abrir.
7. Para enviar mensagens no Chat, o Google exige um "app de Chat" configurado no projeto (a leitura funciona
   sem isso). No Google Cloud, abra "APIs e serviços" → "Google Chat API" → aba "Configuração" e preencha
   o nome do app (por exemplo `FaculDoug`), a URL https de um avatar e uma descrição curta. Deixe
   "Ativar recursos interativos" desligado e salve. Sem esse passo, o envio pelo app mostra
   "Não enviada. Tentar de novo".

Avisos:

- O arquivo JSON contém um segredo do seu projeto: não envie para ninguém e não coloque no
  repositório (o `.gitignore` já ignora `client_secret*.json`). O app guarda só o ID e o segredo do
  cliente no chaveiro do sistema; o arquivo não sai do seu computador.
- Se a Unipampa bloquear o app para a sua conta, a conexão mostra o aviso, e só a TI da universidade
  pode liberar.
- O que o app guarda: os eventos das agendas que estão visíveis no seu Google Agenda, de 31 dias
  atrás até 6 meses à frente, os 200 e-mails mais recentes da caixa de entrada, **sem o corpo**
  (remetente, destinatários, assunto, trecho e se está lido), e até 500 mensagens por conversa do Chat,
  no banco em `<dados>` (veja abaixo). O
  corpo do e-mail é lido no Gmail na hora em que você abre a mensagem e não é gravado. A sincronização
  com o Google roda a cada 5 minutos e também pelo botão "Sincronizar".
- Abrir um e-mail não lido no app marca ele como lido também no Gmail.
- A Caixa de entrada separa os e-mails em Professores, Coordenação/Direção, Secretaria/Institucional e
  Outros por uma lista de regras: a primeira que combinar decide. As regras que vêm prontas são
  **palpites razoáveis** (por exemplo, assunto que cita uma cadeira do semestre vai para Professores, e
  os avisos automáticos do Moodle vão para Outros, porque o app já avisa deles pela sincronização do
  Moodle). Ajuste em "Regras" ou use "Classificar remetente…" na mensagem. As regras são suas
  preferências: "Desconectar" não apaga as regras; "Sair e apagar dados" apaga.
- No Chat, mensagens só saem pelo botão "Enviar" ou pela tecla Enter (Shift+Enter quebra a linha). O app
  nunca reenvia sozinho; se o envio falhar, o balão mostra "Não enviada. Tentar de novo".
- "Desconectar" apaga esses dados (eventos, e-mails e conversas guardados) e revoga o acesso do app à sua conta.
  "Sair e apagar dados" também.
- Quando uma versão nova do faculdoug trouxer funcionalidades novas do Google, o app avisa em
  Configurações e pede para reconectar. O E-mail e o Chat pedem permissões novas; o envio de e-mail usa a
  mesma permissão da leitura e não pede reconexão.
- Quem já tinha conectado antes precisa reconectar uma vez para ver nomes e fotos no Chat.
- Se o Google pedir para conectar de novo (por exemplo, depois de 6 meses sem uso ou se você revogar o
  acesso), o app mostra um aviso no topo e para de sincronizar com o Google até você reconectar.

## Onde ficam os seus dados

Todos os dados sincronizados (cadeiras, prazos, notificações, frequência, eventos do Google Agenda, os metadados dos e-mails da caixa de entrada e as mensagens do Chat) ficam num banco SQLite,
`faculdoug.db`, no diretório de dados do sistema operacional, **fora do repositório**:

| Sistema | Diretório padrão |
|---|---|
| Windows | `%LOCALAPPDATA%\faculdoug\Data` |
| Linux | `~/.local/share/faculdoug` (ou `$XDG_DATA_HOME/faculdoug`) |

Para usar outro diretório, defina a variável de ambiente `FACULDOUG_DATA_DIR` antes de `pnpm start`.

O botão "Sair e apagar dados", em Configurações, apaga o banco, a credencial da Unipampa e as
entradas Google do chaveiro (`google-client` e `google-token`).

## Onde fica a sua senha

A matrícula e a senha ficam **só no chaveiro do sistema operacional** (Gerenciador de Credenciais
no Windows; Secret Service, como o GNOME Keyring, no Linux), com o serviço `faculdoug` e a conta
`unipampa`. A senha nunca é gravada em arquivo, no banco, em log ou em variável de ambiente.

A conta Google usa mais duas entradas no mesmo serviço `faculdoug`: `google-client` (ID e segredo do
seu cliente OAuth) e `google-token` (o token de atualização da sua conta). O token de acesso fica só
na memória. O chaveiro é do usuário do sistema, não da cópia do repositório: duas cópias do faculdoug
na mesma máquina compartilham essas entradas.

Se o chaveiro não estiver disponível (por exemplo, Linux sem Secret Service), a senha fica só na
memória do processo, e o app pede a senha de novo sempre que o faculdoug iniciar. A conta Google,
nesse caso, é desconectada quando o faculdoug fecha.

**Risco residual:** a API local exige os headers `X-Faculdoug` e `Origin`, o que barra páginas
abertas no navegador, mas não outro programa rodando no mesmo computador. Use o faculdoug num
computador de uso pessoal; numa máquina compartilhada, outro usuário local poderia consultar a API.

## Desenvolvimento

| Comando | O que faz |
|---|---|
| `pnpm lint` | ESLint em todo o repositório |
| `pnpm typecheck` | `tsc --noEmit` em cada pacote |
| `pnpm test` | testes unitários e de integração (Vitest, contra o servidor mock) |
| `pnpm build` | build do front em `apps/web/dist` |
| `pnpm e2e` | testes E2E com agent-browser (veja abaixo) |
| `pnpm check:secrets` | secretlint nos arquivos do repositório |
| `pnpm mock` | sobe o servidor mock da Unipampa e do Google em `127.0.0.1:4400`, com dados fictícios |
| `pnpm smoke:google` | só auditoria, manual: lê a conta Google do chaveiro e imprime apenas contagens e booleanos da Agenda, sem nenhum dado |

Nenhum teste automático acessa o Moodle, o GURI ou o Google reais: os testes e o E2E usam o mock
(`GOOGLE_BASE_URL=http://127.0.0.1:4400/google`).

### E2E com agent-browser

Os testes E2E usam o [agent-browser](https://www.npmjs.com/package/agent-browser). Playwright não
é usado neste projeto.

- **Windows:** WSL2 com rede espelhada. No `%USERPROFILE%\.wslconfig`:

  ```ini
  [wsl2]
  networkingMode=mirrored
  ```

  Depois, dentro do WSL: `npm i -g agent-browser && agent-browser install --with-deps`.
- **Linux:** instale o agent-browser nativamente, com os mesmos comandos.

`node` e `agent-browser` precisam estar visíveis num `bash -lc` não interativo (por exemplo, com o
nvm carregado em `~/.profile`, ou com o node instalado fora do nvm). Teste com:

```bash
wsl.exe -e bash -lc 'command -v agent-browser'
```

Se o comando não encontrar o binário, `pnpm e2e` sai com código 3 e a mensagem
"agent-browser não encontrado no WSL. Veja o README."

## Licença

MIT. Veja [LICENSE](LICENSE).
