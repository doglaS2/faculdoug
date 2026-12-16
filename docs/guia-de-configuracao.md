# Guia de configuração

Tudo o que você precisa para instalar, configurar e desenvolver o faculdoug. Para saber o que é o app, veja o [README](../README.md).

## Requisitos

- [Node.js 24](https://nodejs.org/) (`node -v` precisa mostrar `v24.x`)
- [pnpm 10](https://pnpm.io/) (`corepack enable` ativa a versão fixada no `package.json`)

## Instalação

O faculdoug roda como **servidor**, numa VM, e cada aluno entra pelo navegador com a própria matrícula. O
passo a passo está em "Rodar numa VPS (opcional)", logo abaixo de "O que fica guardado". Para desenvolver na sua
máquina, veja "Desenvolvimento" no fim deste guia (`pnpm dev`).

No servidor, a sincronização com o Moodle e o GURI de cada aluno roda logo depois que ele entra e, depois,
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

## Conta Google

O faculdoug mostra no Calendário e no Início os eventos e convites do Google Agenda da sua conta
`@unipampa.edu.br`, e na Caixa de entrada os e-mails do Gmail, separados por categoria, e as conversas do
Google Chat. O administrador do servidor cria **um** projeto no Google Cloud (uns 10 minutos) e envia o cliente
OAuth Web dele pela área `/admin`. Cada aluno só clica em "Conectar Google", em Configurações. O repositório não
tem nenhum cliente, segredo ou token do Google.

Passos do administrador:

1. Entre em [console.cloud.google.com](https://console.cloud.google.com) com a conta `@unipampa.edu.br`
   e confira, no seletor de organização, que está em `unipampa.edu.br`.
2. Crie um projeto (qualquer nome, por exemplo `faculdoug`).
3. Em "APIs e serviços" → "Biblioteca", ative a **Gmail API**, a **Google Calendar API**, a
   **Google Chat API** e a **Google People API**.
4. Em "Google Auth Platform" → "Branding", use o nome do app "faculdoug" e o seu próprio e-mail como
   e-mail de suporte. Em "Público", escolha **Interno**.
5. Em "Clientes" → "Criar cliente", escolha o tipo **Aplicativo da Web**, acrescente o URI de redirecionamento
   `https://faculdoug.exemplo.ts.net/api/google/callback` (com o endereço do seu servidor) e baixe o JSON.
6. Na área `/admin` do faculdoug, cole o conteúdo do JSON em "Google" e clique em "Enviar". Cada aluno, depois,
   abre Configurações → Conta Google → "Conectar Google" e aprova na página do Google, que volta para o app.
7. Para enviar mensagens no Chat, o Google exige um "app de Chat" configurado no projeto (a leitura funciona
   sem isso). No Google Cloud, abra "APIs e serviços" → "Google Chat API" → aba "Configuração" e preencha
   o nome do app (por exemplo `FaculDoug`), a URL https de um avatar e uma descrição curta. Deixe
   "Ativar recursos interativos" desligado e salve. Sem esse passo, o envio pelo app mostra
   "Não enviada. Tentar de novo".

Avisos:

- O arquivo JSON contém um segredo do projeto: não envie para ninguém e não coloque no repositório (o
  `.gitignore` já ignora `client_secret*.json`). O servidor guarda o ID e o segredo do cliente cifrados com a
  chave mestra (veja "Chave mestra").
- O cliente é **Interno**: o Google só conecta contas `@unipampa.edu.br`. Quem não tem conta institucional usa o
  resto do app sem o Google.
- Se a Unipampa bloquear o app para a sua conta, a conexão mostra o aviso, e só a TI da universidade
  pode liberar.
- O que o app guarda: os eventos das agendas que estão visíveis no seu Google Agenda, de 31 dias
  atrás até 6 meses à frente, os 200 e-mails mais recentes da caixa de entrada, **sem o corpo**
  (remetente, destinatários, assunto, trecho e se está lido), e até 500 mensagens por conversa do Chat,
  no banco do aluno (veja abaixo). O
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

Cada aluno tem um banco SQLite próprio com os dados sincronizados (cadeiras, prazos, notificações, frequência,
eventos do Google Agenda, os metadados dos e-mails da caixa de entrada e as mensagens do Chat), no diretório de
dados do servidor (`FACULDOUG_DATA_DIR`, na VPS `/var/lib/faculdoug`), **fora do repositório**:

| Caminho | O que guarda |
|---|---|
| `registry.db` | as contas (matrícula, aceite dos termos e datas), as sessões do app, os admins e os avisos do servidor |
| `users/<id>/faculdoug.db` | os dados de um aluno |
| `users/<id>/vault/` | o cofre cifrado de um aluno: sessões da Unipampa e token Google |
| `vault/google-client.enc` | o cliente Google do servidor, cifrado |

O cardápio do RU e a biblioteca são compartilhados entre os alunos.

O botão "Sair", em Configurações, encerra a sessão no app e as sessões do Moodle e do GURI e mantém os dados.
"Sair e apagar dados" apaga a conta do aluno no faculdoug: o banco, o cofre e a conexão com o Google. Uma conta
sem nenhum acesso por 180 dias é apagada sozinha.

## O que fica guardado

**A sua senha não é guardada.** Ela é usada só no momento em que você entra, para abrir uma sessão no
Moodle e no GURI, e é descartada logo depois. Nunca vai para arquivo, banco, log ou variável de
ambiente.

O que fica guardado são essas sessões (os cookies do Moodle e do GURI) e, se você conectar o Google, o token de
atualização da sua conta, no cofre do aluno. Os cofres de cada aluno são cifrados com uma chave derivada da chave mestra (`FACULDOUG_MASTER_KEY_FILE`).
A chave mestra fica fora do diretório de dados. As sessões expiram sozinhas depois de algumas horas sem uso; a
sincronização a cada 30 minutos as mantém ativas. Quando uma expira, o faculdoug avisa no sino e no topo da tela e
pede que você entre de novo. O token de acesso do Google fica só na memória.

**Risco residual:** Na VPS, quem está na rede Tailscale chega à tela de login, mas só vê dados depois de entrar com a própria matrícula.
Quem tem acesso de root à VM e à chave mestra consegue decifrar as sessões, que não revelam a senha. Os termos de
uso dizem isso.

## Rodar numa VPS (opcional)

Esta parte é **opcional**. Para desenvolver, `pnpm dev` roda tudo na sua máquina (veja "Desenvolvimento"). Para
usar de verdade, o faculdoug roda numa VM. Eu uso a Azure for Students, que não pede cartão, mas serve qualquer VM Linux
com 1 GB de RAM e 2 GB de swap.

Cada aluno entra com a própria matrícula, e o app guarda só as sessões, nunca a senha.
A rede Tailscale continua sendo a fronteira de rede, e cada aluno só vê os próprios dados.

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
6. Crie o usuário do serviço, o código em `/opt/faculdoug`, a chave mestra e o arquivo de ambiente:

   ```bash
   sudo useradd --system --no-create-home --shell /usr/sbin/nologin faculdoug-app
   sudo mkdir /opt/faculdoug && sudo chown "$USER" /opt/faculdoug
   git clone <endereço do repositório> /opt/faculdoug
   cd /opt/faculdoug && pnpm install --frozen-lockfile && pnpm build
   sudo install -d -m 0755 /etc/faculdoug
   sudo sh -c 'umask 077 && openssl rand -hex 32 > /etc/faculdoug/master.key'
   ```

   Grave em `/etc/faculdoug/env` o endereço do passo 5:

   ```bash
   printf '%s\n' 'FACULDOUG_PUBLIC_ORIGIN=https://faculdoug.exemplo.ts.net' 'FACULDOUG_TRUSTED_PROXY_HOPS=1' | sudo tee /etc/faculdoug/env > /dev/null
   ```

   O `tailscale serve` é o único proxy na frente do app e escreve o IP real do aluno em `X-Forwarded-For`; por isso o valor é 1. Atrás de outro proxy, use o número de proxies que acrescentam ao cabeçalho; com 0, o app ignora o cabeçalho.

   A chave fica fora do diretório de dados, com dono `root` e modo `0600`. O serviço só a lê pelo
   diretório de credenciais do systemd (`LoadCredential`). Veja "Chave mestra".
7. Instale a unidade e ative o serviço:

   ```bash
   sudo cp deploy/vps/faculdoug.service /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now faculdoug
   ```

8. Crie o administrador (veja "Administrador") e envie o cliente Google pela área `/admin`.

Abra o endereço do passo 5 no celular ou no computador, com o Tailscale ligado, e entre com a sua
matrícula e a sua senha. No primeiro acesso, o app pede o aceite dos termos de uso.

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

### Atualizar

Para atualizar, rode `bash /opt/faculdoug/deploy/vps/update.sh` com o seu usuário, não como root. Ele
baixa a versão nova, instala, gera o build e só no fim reinicia o serviço. Se algo falhar no meio, a
versão anterior continua rodando.

### Proteger a VM

Faça isto uma vez, logo depois do passo a passo. Os passos valem para qualquer VM Ubuntu que rode o faculdoug: a VPS
publicada pelo `tailscale serve` e uma VM com endereço público próprio. Deixe uma sessão SSH aberta na VM do começo ao
fim e só feche depois de terminar o passo 2.

1. **SSH só com chave.**

   Na VM, `id -u` precisa imprimir um número diferente de `0`. Se imprimir `0`, pare: crie antes um usuário com `sudo`
   e a sua chave SSH, e entre com ele.

   No seu computador, numa segunda janela, confirme que você entra só com a chave:

   ```bash
   ssh -o PasswordAuthentication=no -o KbdInteractiveAuthentication=no <usuário>@<endereço da VM> 'echo chave-ok'
   ```

   A saída precisa ser `chave-ok`. Se pedir senha ou falhar, pare aqui. Depois, na VM:

   ```bash
   printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin no\n' | sudo tee /etc/ssh/sshd_config.d/10-faculdoug.conf > /dev/null
   sudo sshd -t && sudo systemctl restart ssh
   sudo sshd -T | grep -Ei '^(passwordauthentication|kbdinteractiveauthentication|permitrootlogin) '
   ```

   O último comando precisa imprimir estas três linhas, em qualquer ordem: `permitrootlogin no`,
   `passwordauthentication no` e `kbdinteractiveauthentication no`. Sem fechar a sessão aberta, repita no seu computador
   o comando do `chave-ok`: a saída precisa continuar `chave-ok`. Por fim, no seu computador,
   `ssh -o PubkeyAuthentication=no -o PreferredAuthentications=password,keyboard-interactive <usuário>@<endereço da VM> true`
   precisa terminar com `Permission denied (publickey).`

   Se o `chave-ok` falhar depois do restart, desfaça na sessão que ficou aberta:
   `sudo rm /etc/ssh/sshd_config.d/10-faculdoug.conf && sudo systemctl restart ssh`.

2. **Firewall da VM.** No firewall do provedor vale a mesma regra: só o SSH, e a porta 443 só na VM que publica o app
   direto, sem Tailscale. Na VM, libere o SSH antes de ligar o `ufw`:

   ```bash
   sudo ufw allow OpenSSH
   ```

   Na VPS do passo a passo, o `tailscaled` roda em modo userspace (passo 3) e o `tailscale serve` entrega as
   requisições ao app por `127.0.0.1`: nenhuma outra regra é necessária. Se a VM publica o app direto na porta 443,
   rode também `sudo ufw allow 443/tcp`. Depois:

   ```bash
   sudo ufw default deny incoming
   sudo ufw default allow outgoing
   sudo ufw enable
   ```

   O `ufw enable` avisa que pode afetar conexões SSH: responda `y`. Confira com `sudo ufw status verbose`: a saída
   precisa ter `Status: active`, uma linha que começa com `Default: deny (incoming), allow (outgoing)` e uma linha
   `22/tcp (OpenSSH)` com `ALLOW IN`. No seu computador, o comando do `chave-ok` precisa continuar imprimindo `chave-ok`,
   e o endereço do app precisa abrir no navegador. Se algum dos dois falhar, desfaça na sessão aberta com
   `sudo ufw disable`.

3. **Atualizações de segurança automáticas.** Confira com `apt-config dump APT::Periodic::Unattended-Upgrade`: a saída
   precisa ser `APT::Periodic::Unattended-Upgrade "1";`. Se não for:

   ```bash
   sudo apt-get install -y unattended-upgrades
   echo 'unattended-upgrades unattended-upgrades/enable_auto_updates boolean true' | sudo debconf-set-selections
   sudo dpkg-reconfigure -f noninteractive unattended-upgrades
   ```

   e confira de novo. `systemctl is-enabled apt-daily-upgrade.timer` precisa imprimir `enabled`.

4. **Só HTTPS.** O app escuta só em `127.0.0.1`: `sudo ss -ltnH 'sport = :4317'` precisa imprimir ao menos uma linha, e
   todas com `127.0.0.1:4317` como endereço local. Não abra a porta 4317 nem a 80 no firewall e não use `tailscale funnel`: na
   VPS, a saída de `sudo tailscale serve status` não pode conter `Funnel on`. Confira o HSTS do host público gravado
   em `/etc/faculdoug/env`, direto no app (na VPS, com o Tailscale em modo userspace, a própria VM não alcança o
   endereço `.ts.net`):

   ```bash
   ORIGIN="$(sudo sed -n 's/^FACULDOUG_PUBLIC_ORIGIN=//p' /etc/faculdoug/env)"
   H="${ORIGIN#https://}"; H="${H%/}"
   curl -sI -H "Host: $H" http://127.0.0.1:4317/app | grep -i '^strict-transport-security'
   ```

   A saída precisa ser `strict-transport-security: max-age=31536000`. Depois, de um aparelho que abre o app, abra o
   endereço público no navegador: ele precisa abrir só por `https://`.

5. **Chave mestra fora da VM.** Guarde a cópia de `/etc/faculdoug/master.key` num gerenciador de senhas, como diz a
   seção "Chave mestra". Nunca no repositório, em e-mail ou em print. Para conferir a cópia sem mostrar a chave na tela,
   rode na VM `sudo sha256sum /etc/faculdoug/master.key` e depois
   `read -rs K && printf '%s\n' "$K" | sha256sum && unset K`, colando a cópia guardada quando o terminal parar. Os dois
   hashes precisam ser iguais.

### Avisos no celular (push)

Os avisos no celular precisam de uma chave VAPID, criada uma vez na VPS. Ela nunca sai da VPS e nunca entra no
repositório. Sem a chave, o app funciona normalmente e a página "Avisos no celular" diz que o servidor não foi
configurado.

1. Crie a chave antes de instalar a unidade nova (sem o arquivo, o systemd não sobe o serviço):

   ```bash
   sudo openssl ecparam -name prime256v1 -genkey -noout -out /etc/faculdoug/vapid.pem
   sudo chmod 600 /etc/faculdoug/vapid.pem
   ```

2. Instale a unidade atualizada, que traz `LoadCredential=vapid-key:/etc/faculdoug/vapid.pem` e
   `FACULDOUG_VAPID_KEY_FILE=%d/vapid-key`:

   ```bash
   sudo cp /opt/faculdoug/deploy/vps/faculdoug.service /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl restart faculdoug
   ```

3. Confira: `curl -s -H 'x-faculdoug: 1' https://<sua-origem>/api/health` responde `ok: true`, e a página
   `/app/push` mostra "Ativar neste aparelho".

Trocar a chave invalida todas as inscrições; os aparelhos com permissão se inscrevem de novo na próxima vez que o
app abrir. Só troque em caso de vazamento. Para desligar, volte a unidade anterior e reinicie.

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

A área do admin (`/admin`) mostra o estado do servidor, lido com as variáveis da unidade `faculdoug.service`
(`FACULDOUG_DEPLOY_STATE` e `FACULDOUG_SYSTEMD_UNIT`): a atualização automática, a carga, a RAM, o disco e quantas vezes
o app reiniciou sozinho. O sino da área do admin avisa quando uma atualização falha, o disco passa de 90% ou o app reinicia sozinho.

Mudanças na própria unidade ou no timer não são instaladas sozinhas: repita o `cp` e o `daemon-reload` acima.

## Administrador

O administrador cuida do servidor: lista e exclui contas, vê o estado do servidor e os avisos e envia o cliente
Google. Ele não vê nenhum dado dos alunos. A conta é criada só pela linha de comando, na VM:

```bash
sudo cat /etc/faculdoug/master.key | sudo -u faculdoug-app sh -c 'cd /opt/faculdoug/apps/server && FACULDOUG_DATA_DIR=/var/lib/faculdoug exec node --import tsx scripts/admin.ts --key-stdin create <username>'
```

O comando pede a senha duas vezes, sem eco (mínimo de 12 caracteres), imprime o endereço `otpauth://` do
código de verificação para o seu aplicativo autenticador e pede um código atual. Com `--key-stdin`, a chave vem
pela entrada padrão e a senha e o código são lidos do terminal. Os outros comandos são
`reset-totp <usuário>`, `reset-password <usuário>`, `delete <usuário>` e `list`. Fora da VPS, com
`FACULDOUG_DATA_DIR` e `FACULDOUG_MASTER_KEY_FILE` definidos: `pnpm --filter @faculdoug/server admin create <usuário>`.

A área fica em `/admin`: entre com o usuário, a senha e o código do autenticador. A sessão dura 8 horas.

## Chave mestra

A chave mestra (32 bytes em hexadecimal, em `/etc/faculdoug/master.key`) cifra os cofres de cada aluno e os
segredos do servidor. O servidor recebe o caminho em `FACULDOUG_MASTER_KEY_FILE` e não sobe sem ela. Para criar:

```bash
sudo sh -c 'umask 077 && openssl rand -hex 32 > /etc/faculdoug/master.key'
```

Sem a chave mestra, os dados dos alunos não podem ser lidos. Guarde uma cópia fora da VPS.

## Homologação

Antes de abrir o servidor para mais alunos, a versão multiusuário passa por uma homologação de 7 dias com
5 alunos convidados pelo Tailscale (compartilhamento do nó da VM, com um convite por aluno). Os critérios: cada
aluno entra, aceita os termos e vê só os próprios dados; GURI e Moodle sincronizam para todos; pelo menos 2 alunos
conectam o Google; "Sair" e entrar de novo mantém os dados; o admin lista e exclui contas; e o log não tem erro sem
causa corrigida. O Google só conecta contas @unipampa.edu.br.

## Desenvolvimento

`pnpm dev` sobe o servidor e o front com recarga automática, com uma chave mestra temporária de desenvolvimento.
Para não acessar a Unipampa nem o Google, suba o mock (`pnpm mock`) e aponte o servidor para ele:

```bash
MOODLE_BASE_URL=http://127.0.0.1:4400/moodle GURI_BASE_URL=http://127.0.0.1:4400/guri/ \
  PERGAMUM_BASE_URL=http://127.0.0.1:4400/pergamum/ GOOGLE_BASE_URL=http://127.0.0.1:4400/google pnpm dev
```

| Comando | O que faz |
|---|---|
| `pnpm lint` | ESLint em todo o repositório |
| `pnpm typecheck` | `tsc --noEmit` em cada pacote |
| `pnpm test` | testes unitários e de integração (Vitest, contra o servidor mock) |
| `pnpm build` | build do front em `apps/web/dist` |
| `pnpm e2e` | testes E2E com agent-browser (veja abaixo) |
| `pnpm check:secrets` | secretlint nos arquivos do repositório |
| `pnpm mock` | sobe o servidor mock da Unipampa e do Google em `127.0.0.1:4400`, com dados fictícios |
| `pnpm smoke:google` | só auditoria, manual: lê a conta Google de um aluno do cofre e imprime apenas contagens e booleanos da Agenda, sem nenhum dado |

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
