# Change: Atualizar a VPS sozinha depois do merge na main

## Why

Hoje, depois de cada merge na `main`, alguém precisa entrar na VM por SSH e rodar `bash /opt/faculdoug/deploy/vps/update.sh` como o usuário `faculdoug`. O aprovador quer que a VPS passe a rodar a `main` sozinha, sem passo manual, mantendo o fluxo que ele definiu: PRs entram na `dev`, ele testa a `dev` localmente e só ele leva a `dev` para a `main`, com a CI verde nos dois merges.

Estado atual:

- `update.sh` faz `git pull --ff-only`, `pnpm install --frozen-lockfile`, `pnpm build` e `sudo systemctl restart faculdoug`. Não confere a CI, não checa a saúde do app depois do restart e não volta para a versão anterior se algo falhar (`deploy/vps/update.sh:5-12`).
- A CI roda em `push` para `main` e `dev` e em todo PR. O job obrigatório é `checks`, e `source-branch` só checa algo em PR para a `main` (`.github/workflows/checks.yml:3-6`, `:12-26`, `:29-41`).
- O repositório é público. A API do GitHub responde check runs de commits públicos sem token.
- A NSG da VM só libera SSH a partir do IP de casa, e a VM já busca o código com uma deploy key só de leitura (`~/.ssh/faculdoug_deploy`, remoto `git@github.com:doglaS2/faculdoug.git`).
- `/api/health` responde `{ ok: true, app: 'faculdoug', version }` (`apps/server/src/routes/health.ts:4-6`) e exige o header `X-Faculdoug: 1`.

## What Changes

- **Busca pela própria VM:** um timer systemd novo roda a cada 5 minutos um script em Node que busca a `main` com a deploy key de hoje.
- **CI verde antes de qualquer mudança:** o commit novo só é implantado se a API pública do GitHub mostrar o check run `checks` concluído com sucesso e nenhum check run com falha. CI em andamento espera o próximo ciclo. CI vermelha nunca é implantada.
- **Saúde e volta automática:** depois do restart, o script espera `/api/health` responder `ok`. Se o install, o build, o restart ou a saúde falharem, ele volta ao commit anterior, refaz install e build, reinicia e confere a saúde de novo.
- **Sem repetição de falha:** um commit que falhou fica registrado e não é tentado de novo até a `main` andar para outro commit.
- **Arquivos:** `deploy/vps/auto-deploy.ts`, `faculdoug-deploy.service` e `faculdoug-deploy.timer`, com testes.
- **Guia:** a seção da VPS ganha "Atualização automática": como ativar, como ver o log, como forçar uma checagem e como tentar de novo um commit que falhou.
- **Operação:** depois do merge, ativar o timer na VM com o aprovador.

## Non-Goals

- **GitHub entrando na VM:** nenhum workflow com SSH, chave da VM em secret ou porta nova na NSG.
- **Implantar a `dev`:** a `dev` continua rodando só no computador do aprovador.
- **Aviso no app ou por e-mail quando a implantação falhar:** a falha fica no journal e no estado `failed` da unidade.
- **Migrations ou rollback de banco:** o app não tem migration de rollback. A volta automática troca só o código.
- **Implantação sem pausa:** o app fica fora do ar durante o restart, como hoje.
- **Token do GitHub na VM.**

## Evidence And Scope

| Evidência | Status | Implicação |
|---|---|---|
| `deploy/vps/update.sh:5-12` faz pull, install, build e restart, sem CI, sem saúde e sem volta | VERIFIED | o script novo reaproveita os mesmos passos e acrescenta o que falta |
| `.github/workflows/checks.yml:3-6` roda em `push` para `main` | VERIFIED | o commit de merge na `main` ganha check runs próprios |
| `checks.yml:12` job `checks` | VERIFIED | é o check run exigido |
| `apps/server/src/routes/health.ts:4-6` | VERIFIED | a saúde é `200` com `ok: true` |
| VM: `/usr/bin/node` v24.23.0, `curl`, `jq`, `git`, `pnpm`; o usuário `faculdoug` tem `sudo` sem senha; `~/.ssh/config` usa a deploy key para `github.com` | verificado na VM em 04/12/2026 | o script roda como `faculdoug`, sem dependência nova |
| `pnpm-workspace.yaml:5-7` só deixa `better-sqlite3` e `esbuild` rodarem scripts de build | VERIFIED | uma dependência nova não roda script de instalação na VM sem entrar nessa lista por PR |
| A VM tem 887 MB de RAM e swap de 2 GB | verificado na VM em 04/12/2026 | o build continua cabendo, como no `update.sh` |
| Limite da API sem token: 60 requisições por hora por IP | documentação do GitHub | o script só consulta a API quando há commit novo |

## Impact

- **Specs:** nova capability `vps-auto-deploy`.
- **Código:** `deploy/vps/auto-deploy.ts`, `faculdoug-deploy.service` e `faculdoug-deploy.timer` (novos); `scripts/auto-deploy.test.ts` (novo); `scripts/deploy.test.ts`; `docs/guia-de-configuracao.md` e `scripts/guia.test.ts`.
- **App:** nenhuma mudança em `apps/` ou `packages/`.
- **Banco:** nenhuma migration.
- **Operação:** a primeira atualização para este commit é manual, com `update.sh`. Depois dela, instalar e ativar o timer na VM.
