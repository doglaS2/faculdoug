# Change: Rodar o faculdoug numa VPS (opcional)

## Why

Hoje o faculdoug só roda no computador do aluno, que precisa estar ligado e com o app aberto para que a sincronização aconteça e para que o aluno veja a tela. O aprovador quer abrir o app do iPhone e do PC a qualquer momento, sem app nem banco local, e sem depender de nada ligado em casa.

O código assume que o app roda na mesma máquina do navegador:

- O servidor só aceita os hosts `127.0.0.1:<porta>` e `localhost:<porta>`, e só aceita requisição mutante com `Origin` `http://127.0.0.1:<porta>` ou `http://localhost:<porta>` (`apps/server/src/security.ts:7-15`).
- As credenciais ficam no chaveiro do sistema (`@napi-rs/keyring`, `apps/server/src/credentials.ts:16` e `apps/server/src/google/credentials.ts:11`). Num Linux sem Secret Service, a leitura falha, o modo cai para `memory`, e a senha e a conta Google se perdem a cada reinício.
- A conexão Google abre um listener em `127.0.0.1` com porta aleatória e usa `http://127.0.0.1:<porta>` como `redirect_uri` (`apps/server/src/google/loopback.ts:91-95`). O Google redireciona o navegador do aluno para esse endereço, mas o servidor que escuta está em outra máquina.

Em 03/12/2026 criei uma VM na Azure for Students (Ubuntu 24.04, 2 vCPU, 1 GB, `northcentralus`) e testei o acesso:

- O GURI responde 200 a partir da VM.
- O Moodle (`moodle.unipampa.edu.br`, atrás de um balanceador AWS) responde 403 em qualquer caminho a partir do IP da Azure. Pelo check-host.net, o bloqueio varia por IP e não por país: um nó de São Paulo recebeu 403 e um de Osasco recebeu 200. Concluo que é reputação de IP de datacenter.
- Instalei o Tailscale na VM em modo userspace, com proxy SOCKS5 em `127.0.0.1:1055` e proxy HTTP em `127.0.0.1:1056`. Usei o iPhone do aprovador como exit node. Pelo proxy, `/moodle/login/index.php`, `/moodle/login/token.php` e `/moodle/webservice/rest/server.php` responderam 200, com saída pela operadora do aprovador. O resto da VM continua saindo pela Azure.

## What Changes

- **Acesso pela rede Tailscale:** o servidor continua escutando só em `127.0.0.1`. O `tailscale serve` publica o app em HTTPS só dentro da rede Tailscale do aluno. A nova configuração `FACULDOUG_PUBLIC_ORIGIN` acrescenta exatamente esse host e essa origem às listas aceitas.
- **Proxy só para o Moodle:** a nova configuração `MOODLE_PROXY_URL` faz todo o tráfego do Moodle sair por um proxy HTTP. GURI e Google continuam saindo direto.
- **Credenciais em arquivo cifrado:** com `FACULDOUG_CREDENTIALS=file`, a senha e as entradas Google ficam em arquivos cifrados com AES-256-GCM. A chave fica num arquivo separado, fora do diretório de dados.
- **Conexão Google colando o endereço:** quando `FACULDOUG_PUBLIC_ORIGIN` está definida, Configurações mostra um campo onde o aluno cola o endereço da página que não abriu depois de autorizar. O servidor conclui a conexão com o mesmo tratamento do callback de hoje.
- **Backup do banco:** um comando novo grava uma cópia consistente do banco por dia e mantém as 7 mais recentes.
- **Arquivos de implantação:** unidades systemd do app e do backup, e um script de atualização, em `deploy/vps/`.
- **README:** uma seção nova, "Rodar numa VPS (opcional)", que deixa claro que a VPS é opcional, como a conta Google.
- **Implantação real e mudança:** depois do merge, a implantação na VM, uma cópia única do banco local para a VPS e a remoção do app local, com o aprovador presente.

## Non-Goals

- **Acesso pela internet aberta:** o app não ganha login próprio. A fronteira de acesso é a rede Tailscale do aluno, e nenhuma porta do app é aberta na VM.
- **Outros usuários:** continua sendo um app de um aluno só.
- **Driblar o bloqueio do Moodle por outros meios:** nada de IPs de datacenter ainda não bloqueados nem proxies residenciais de terceiros.
- **Backup fora da VM:** o backup fica no disco da própria VM. Perder a VM perde também os backups. Moodle, GURI e Google são lidos de novo numa sincronização, mas post-its, notas e marcações locais se perdem.
- **Fila de sincronização quando o proxy cai:** com o iPhone desligado ou sem rede, a sincronização do Moodle falha como qualquer erro de rede e volta na próxima rodada.
- **Android e PWA.**
- **Mudar o modo local:** sem as configurações novas, o app se comporta como hoje.

## Evidence And Scope

| Evidência | Status | Implicação |
|---|---|---|
| `security.ts:7-15` só aceita host e origem locais | VERIFIED | precisa de uma origem pública configurável |
| `main.ts:58` escuta em `127.0.0.1` | VERIFIED | continua assim: o `tailscale serve` conecta em `127.0.0.1` |
| `credentials.ts:16` e `google/credentials.ts:11` usam `@napi-rs/keyring`, e caem para `memory` sem chaveiro | VERIFIED | precisa de um cofre que sobreviva ao reinício num Linux headless |
| `loopback.ts:95` usa `redirect_uri` `http://127.0.0.1:<porta>` | VERIFIED | o callback não chega ao servidor remoto sem um passo manual |
| `moodle/client.ts:26-28` aceita um `http` injetado | VERIFIED | o proxy entra só no cliente do Moodle |
| `fetch-client.ts:46` usa o `fetch` global | VERIFIED | precisa de um `fetch` injetável para usar o proxy |
| `undici@7.30.2` já está em `pnpm-lock.yaml` como dependência transitiva | VERIFIED | o `ProxyAgent` não baixa pacote novo |
| Moodle 403 a partir da Azure e 200 pelo proxy do iPhone | verificado em 03/12/2026 | o proxy resolve, mas depende do iPhone online |
| O iOS mantém o exit node ativo com a tela bloqueada por horas | UNKNOWN | um registro na VM mede isso desde 03/12/2026; não muda o código |
| O `tailscale serve` repassa o `Host` original ou `127.0.0.1:<porta>` | UNKNOWN | os dois funcionam: `127.0.0.1:<porta>` já é aceito, e o host público entra pela configuração nova |

## Impact

- **Specs:** nova capability `remote-hosting`.
- **Código:**
  - `apps/server`: `config.ts`, `security.ts`, `context.ts`, `credentials.ts`, `google/credentials.ts`, `google/loopback.ts`, `google/account.ts`, `routes/google.ts`, um módulo novo de cofre em arquivo e um módulo novo de backup;
  - `packages/core`: `http/fetch-client.ts` (opção `fetch`);
  - `apps/web`: `GoogleSection.tsx` e `lib/api.ts`;
  - `deploy/vps/` (novo) e `README.md`.
- **Dependência:** `undici` passa a ser dependência direta de `apps/server`, na versão que já está no lockfile.
- **Banco:** nenhuma migration.
- **Operação:** a implantação na VM e a remoção do app local acontecem depois do merge, com o aprovador presente.
