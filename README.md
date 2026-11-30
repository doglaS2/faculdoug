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

## Onde ficam os seus dados

Todos os dados sincronizados (cadeiras, prazos, notificações, frequência) ficam num banco SQLite,
`faculdoug.db`, no diretório de dados do sistema operacional, **fora do repositório**:

| Sistema | Diretório padrão |
|---|---|
| Windows | `%LOCALAPPDATA%\faculdoug\Data` |
| Linux | `~/.local/share/faculdoug` (ou `$XDG_DATA_HOME/faculdoug`) |

Para usar outro diretório, defina a variável de ambiente `FACULDOUG_DATA_DIR` antes de `pnpm start`.

O botão "Sair e apagar dados", em Configurações, apaga o banco e a credencial.

## Onde fica a sua senha

A matrícula e a senha ficam **só no chaveiro do sistema operacional** (Gerenciador de Credenciais
no Windows; Secret Service, como o GNOME Keyring, no Linux), com o serviço `faculdoug` e a conta
`unipampa`. A senha nunca é gravada em arquivo, no banco, em log ou em variável de ambiente.

Se o chaveiro não estiver disponível (por exemplo, Linux sem Secret Service), a senha fica só na
memória do processo, e o app pede a senha de novo sempre que o faculdoug iniciar.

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
| `pnpm mock` | sobe o servidor mock da Unipampa em `127.0.0.1:4400`, com dados fictícios |

Nenhum teste automático acessa o Moodle ou o GURI reais.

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
