# Guia de configuração

Tudo o que você precisa para instalar, configurar e desenvolver o faculdoug. Para saber o que é o app, veja o [README](../README.md).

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

O botão "Sair", em Configurações, encerra as sessões do Moodle e do GURI e mantém os dados. "Sair e apagar dados" apaga o banco, as sessões e as entradas Google do chaveiro (`google-client` e `google-token`).

## O que fica guardado

**A sua senha não é guardada.** Ela é usada só no momento em que você entra, para abrir uma sessão no
Moodle e no GURI, e é descartada logo depois. Nunca vai para arquivo, banco, log ou variável de
ambiente.

O que fica guardado são essas sessões (os cookies do Moodle e do GURI), na entrada `unipampa-sessions`
do chaveiro do sistema operacional (serviço `faculdoug`). Com `FACULDOUG_CREDENTIALS=file` (o modo da
VPS, veja "Rodar numa VPS (opcional)"), elas ficam num arquivo cifrado com AES-256-GCM, com a chave
guardada fora do diretório de dados. As sessões expiram sozinhas depois de algumas horas sem uso; a
sincronização a cada 30 minutos as mantém ativas. Quando uma expira, o faculdoug avisa no sino e no topo
da tela e pede que você entre de novo.

A conta Google usa mais duas entradas no mesmo serviço `faculdoug`: `google-client` (ID e segredo do
seu cliente OAuth) e `google-token` (o token de atualização da sua conta). O token de acesso fica só
na memória. O chaveiro é do usuário do sistema, não da cópia do repositório: duas cópias do faculdoug
na mesma máquina compartilham essas entradas.

Se o chaveiro não estiver disponível (por exemplo, Linux sem Secret Service), as sessões ficam só na
memória do processo, e o app pede login de novo sempre que o faculdoug iniciar. A conta Google, nesse
caso, é desconectada quando o faculdoug fecha.

**Risco residual:** a API local exige os headers `X-Faculdoug` e `Origin`, o que barra páginas
abertas no navegador, mas não outro programa rodando no mesmo computador. Use o faculdoug num
computador de uso pessoal; numa máquina compartilhada, outro usuário local poderia consultar a API.
Na VPS, qualquer dispositivo da sua rede Tailscale acessa o app, que não tem login próprio.

## Rodar numa VPS (opcional)

Esta parte é **opcional**. Sem VPS, o faculdoug roda no seu computador exatamente como descrito acima.
A VPS serve para abrir o app pelo celular e por outro computador sem deixar nada ligado em casa. Eu uso a
Azure for Students, que não pede cartão, mas serve qualquer VM Linux com 1 GB de RAM e 2 GB de swap.

**O app não tem login próprio.** Na VPS, quem está na sua rede Tailscale acessa tudo: suas notas,
sua frequência, seus e-mails e o envio de trabalhos. A rede Tailscale é a única fronteira de acesso.
Não compartilhe essa máquina com outras pessoas na sua rede Tailscale.

O app continua escutando só em `127.0.0.1`. Quem publica o endereço `https://` dentro da sua rede
Tailscale é o `tailscale serve`, com certificado válido. Nenhuma porta do app fica aberta na internet.

### Passo a passo

1. Crie a VM (Ubuntu) e libere **só o SSH** no firewall do provedor. Crie 2 GB de swap, porque o
   `pnpm build` precisa de memória:

   ```bash
   sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
   echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
   ```

2. Instale o Node 24 (pelo repositório da NodeSource), o pnpm e o Tailscale. As unidades do systemd
   chamam `/usr/bin/node`, então o Node precisa estar ali, e não no nvm (o serviço não enxerga a sua
   pasta pessoal):

   ```bash
   curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
   sudo apt-get install -y nodejs
   /usr/bin/node -v
   sudo corepack enable
   curl -fsSL https://tailscale.com/install.sh | sh
   ```

3. Configure o `tailscaled` em modo userspace. Em `/etc/default/tailscaled`, deixe a linha `FLAGS` assim
   e reinicie o serviço:

   ```bash
   FLAGS="--tun=userspace-networking --socks5-server=127.0.0.1:1055 --outbound-http-proxy-listen=127.0.0.1:1056"
   ```

   ```bash
   sudo systemctl restart tailscaled && sudo tailscale up
   ```

4. No painel do Tailscale, em DNS, ative **MagicDNS** e **HTTPS Certificates**.
5. Publique o app na sua rede Tailscale:

   ```bash
   sudo tailscale serve --bg --https=443 http://127.0.0.1:4317
   ```

   O endereço fica `https://<máquina>.<sua-rede>.ts.net`, por exemplo `https://faculdoug.exemplo.ts.net`.
6. Crie o usuário do serviço, o código em `/opt/faculdoug`, a chave do cofre e o arquivo de ambiente:

   ```bash
   sudo useradd --system --no-create-home --shell /usr/sbin/nologin faculdoug-app
   sudo mkdir /opt/faculdoug && sudo chown "$USER" /opt/faculdoug
   git clone <endereço do repositório> /opt/faculdoug
   cd /opt/faculdoug && pnpm install --frozen-lockfile && pnpm build
   sudo install -d -m 0755 /etc/faculdoug
   sudo sh -c 'umask 077 && openssl rand -hex 32 > /etc/faculdoug/credentials.key'
   ```

   Grave em `/etc/faculdoug/env` o endereço do passo 5:

   ```bash
   echo 'FACULDOUG_PUBLIC_ORIGIN=https://faculdoug.exemplo.ts.net' | sudo tee /etc/faculdoug/env > /dev/null
   ```

   A chave fica fora do diretório de dados, com dono `root` e modo `0600`. O serviço só a lê pelo
   diretório de credenciais do systemd (`LoadCredential`). Com ela, as sessões da Unipampa e a conta Google
   ficam num arquivo cifrado, e não no chaveiro, que a VM não tem.
7. Instale as unidades e ative o serviço e o backup diário:

   ```bash
   sudo cp deploy/vps/faculdoug.service deploy/vps/faculdoug-backup.service deploy/vps/faculdoug-backup.timer /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now faculdoug faculdoug-backup.timer
   ```

Abra o endereço do passo 5 no celular ou no computador, com o Tailscale ligado, e entre com a sua
matrícula e a sua senha.

### Moodle bloqueado na VPS

Se o Moodle responder 403 a partir da VM (o firewall da universidade pode bloquear o IP do provedor),
use um celular como exit node do Tailscale e mande só o tráfego do Moodle pelo proxy do `tailscaled`.
No celular, ative "Run as exit node" no app do Tailscale e aprove no painel. Na VM:

```bash
sudo tailscale set --exit-node=<nome do celular na sua rede>
```

Acrescente o proxy em `/etc/faculdoug/env` e reinicie o serviço:

```bash
echo 'MOODLE_PROXY_URL=http://127.0.0.1:1056' | sudo tee -a /etc/faculdoug/env > /dev/null
sudo systemctl restart faculdoug
```

Só o Moodle passa pelo celular. O GURI e o Google seguem direto pela VM. O Moodle só sincroniza com o
celular ligado e online; sem ele, a sincronização do Moodle falha e tenta de novo na rodada seguinte.

### Conta Google na VPS

Siga a seção "Conta Google" normalmente. Ao conectar, o Google tenta abrir uma página em
`http://127.0.0.1:<porta>/?code=...`, que não carrega no seu aparelho. Copie o endereço inteiro dessa
página, cole em "Endereço da página", em Configurações, e clique em "Concluir conexão". Você tem
5 minutos depois de clicar em Conectar.

### Atualizar e backups

Para atualizar, rode `bash /opt/faculdoug/deploy/vps/update.sh` com o seu usuário, não como root. Ele
baixa a versão nova, instala, gera o build e só no fim reinicia o serviço. Se algo falhar no meio, a
versão anterior continua rodando.

O backup roda todo dia às 04:00 UTC e guarda os 7 mais recentes em `/var/lib/faculdoug-backup`, com
modo `0600`. Para gerar um na hora: `sudo systemctl start faculdoug-backup`. O backup do banco não
contém as sessões nem os tokens do Google, que ficam no cofre cifrado.

### Levar os dados do computador para a VPS

1. Feche o faculdoug no computador. Ao fechar, o banco grava o que estava no WAL: daí em diante só o
   `faculdoug.db` importa.
2. Copie o `faculdoug.db` do diretório de dados (veja "Onde ficam os seus dados") para a VM e instale
   no lugar do banco do serviço:

   ```bash
   sudo systemctl stop faculdoug
   # Restos de WAL do banco anterior não podem ser aplicados ao banco novo.
   sudo rm -f /var/lib/faculdoug/faculdoug.db-wal /var/lib/faculdoug/faculdoug.db-shm
   sudo install -o faculdoug-app -g faculdoug-app -m 0600 faculdoug.db /var/lib/faculdoug/faculdoug.db
   sudo systemctl start faculdoug
   ```

3. Abra o endereço da VPS e entre de novo com a matrícula e a senha. Envie o JSON do cliente Google e
   conecte colando o endereço, como na seção acima: as sessões e a conta Google não vão junto com o banco.
4. Confira que tudo sincroniza pela VPS e só então apague o faculdoug do computador: a pasta do
   repositório, o diretório de dados e as entradas `faculdoug` do chaveiro do sistema.

### Atualização automática

A cada 5 minutos, a VM confere a `main`. Quando há um commit novo, ela só o implanta com a CI verde no GitHub,
confere a saúde do app depois do restart e, se algo falhar, volta sozinha para o commit anterior. Um commit que
falhou não é tentado de novo até a `main` andar para outro commit.

**Aviso:** com o timer ativo, tudo o que entra na `main` vai para a VPS em até uns 10 minutos.

Para ativar, instale a unidade e o timer, com o seu usuário dono de `/opt/faculdoug`:

```bash
sudo cp /opt/faculdoug/deploy/vps/faculdoug-deploy.service /opt/faculdoug/deploy/vps/faculdoug-deploy.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now faculdoug-deploy.timer
```

Para acompanhar:

```bash
journalctl -u faculdoug-deploy
systemctl status faculdoug-deploy
```

Para forçar uma checagem agora: `sudo systemctl start faculdoug-deploy`. Não rode o `update.sh` com o timer
ativo: o systemd não deixa duas checagens rodarem juntas, mas o `update.sh` passa por fora dele.

Para tentar de novo um commit que falhou, apague o estado e force uma checagem:

```bash
sudo rm /var/lib/faculdoug-deploy/state.json
sudo systemctl start faculdoug-deploy
```

Com as variáveis da unidade `faculdoug.service` (`FACULDOUG_DEPLOY_STATE`, `FACULDOUG_BACKUP_DIR` e
`FACULDOUG_SYSTEMD_UNIT`), Configurações mostra a seção **Servidor**: o estado da atualização automática, o último
backup, a carga, a RAM, o disco e quantas vezes o app reiniciou sozinho. O sino avisa quando uma atualização falha,
o backup atrasa, o disco passa de 90% ou o app reinicia sozinho.

Mudanças na própria unidade ou no timer não são instaladas sozinhas: repita o `cp` e o `daemon-reload` acima.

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
"agent-browser não encontrado no WSL. Veja o guia de configuração."
