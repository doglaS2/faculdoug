# Design: add-vps-auto-deploy

## 1. Fluxo

```
merge na main (só o aprovador)
  -> CI roda no push da main (checks.yml)
  -> faculdoug-deploy.timer, a cada 5 min, na VM
     -> auto-deploy.ts: git fetch origin main (deploy key só de leitura)
        -> nada novo: sai em silêncio
        -> commit novo: consulta check runs na API pública do GitHub
           -> CI em andamento: espera o próximo ciclo
           -> CI vermelha: não implanta, tenta de novo no próximo ciclo
           -> CI verde: ff, install, build, restart, saúde
              -> saúde ok: pronto
              -> falha: volta ao commit anterior, install, build, restart, saúde
```

A VM busca. O GitHub nunca entra na VM.

## 2. Script `deploy/vps/auto-deploy.ts`

- **Linguagem:** TypeScript só com sintaxe apagável (sem `enum`, `namespace` ou parameter properties), imports só de `node:*`. A VM roda o arquivo com `/usr/bin/node`, pelo type stripping nativo do Node 24, sem `tsx` e sem build. O Node lê o arquivo inteiro antes de executar, então o script pode atualizar o próprio arquivo: a versão nova vale no ciclo seguinte.
- **Testável:** o arquivo exporta `runOnce(deps)`, que recebe as dependências (`git`, `run`, `fetchJson`, `health`, `readState`, `writeState`, `log`, `sleep`, `now`). O ponto de entrada só roda quando o arquivo é executado direto, e monta as dependências reais com `node:child_process` (`execFileSync`, sem shell) e `fetch`.
- **Configuração:** por variável de ambiente, com default:
  - `FACULDOUG_DEPLOY_DIR` = `/opt/faculdoug`;
  - `FACULDOUG_DEPLOY_STATE` = `$STATE_DIRECTORY/state.json`;
  - `FACULDOUG_HEALTH_URL` = `http://127.0.0.1:4317/api/health`.
- **Repositório:** o `owner/repo` sai de `git remote get-url origin`, nas formas `git@github.com:owner/repo.git` e `https://github.com/owner/repo(.git)`. Fork funciona sem configuração. Remoto fora do GitHub encerra com erro.

### 2.1 Um ciclo (`runOnce`)

0. **Implantação interrompida:** se o estado tem `inProgress` (§2.3), uma rodada anterior morreu no meio, por reinício da VM, `kill` ou `TimeoutStartSec`. Loga "implantação de <sha curto> interrompida, voltando para <prev curto>", roda a volta do item 8 para `inProgress.prev`, grava `failedSha` = `inProgress.target` com o passo `interrupted` e sai com código 1. Vem antes de qualquer `git fetch`. O `git reset --hard` da volta descarta mudanças locais sem aviso; isso é aceito porque `/opt/faculdoug` é só de implantação.
1. `git fetch --quiet origin main`. `target` = `git rev-parse origin/main`, `head` = `git rev-parse HEAD`.
2. `target == head`: sai com código 0, sem log.
3. `state.failedSha == target`: loga "o commit <sha curto> falhou em <passo> em <at>, nada foi feito" e sai com código 1. Assim `systemctl status faculdoug-deploy` continua mostrando a falha até a `main` andar para outro commit. A API não é consultada.
4. `git status --porcelain` não vazio: loga "árvore com mudanças locais, nada foi implantado" e sai com código 1.
5. `git merge-base --is-ancestor HEAD target` falha: loga "a main não avança a partir do commit atual, nada foi implantado" e sai com código 1.
6. **CI:** `GET https://api.github.com/repos/<owner>/<repo>/commits/<target>/check-runs?per_page=100`, com `Accept: application/vnd.github+json` e `User-Agent: faculdoug-auto-deploy`, sem token. Classificação:
   - **vermelha:** algum check run concluído com `conclusion` fora de `success`, `skipped` e `neutral`. Loga "CI vermelha em <sha curto>, nada foi implantado" e sai com código 0. Não grava `failedSha`: se a CI for refeita e ficar verde, o ciclo seguinte implanta.
   - **pendente:** não existe check run `checks`, ou algum check run não está `completed`. Loga "esperando a CI de <sha curto>" e sai com código 0.
   - **verde:** o resto.
   - **erro:** rede, resposta não 200 (incluindo limite de requisições) ou corpo inválido. Loga "API do GitHub indisponível (<status>), tento de novo no próximo ciclo" e sai com código 0. O corpo da resposta nunca vai para o log.
7. **Implantação**, com `prev = head`. Antes do primeiro passo, grava `inProgress: { target, prev }` no estado. Depois, um passo por vez, parando no primeiro erro:
   1. `git merge --ff-only <target>`;
   2. `pnpm install --frozen-lockfile` (limite de 10 min);
   3. `pnpm build` (limite de 10 min);
   4. `sudo systemctl restart faculdoug`;
   5. saúde (§2.2).

   Sucesso: loga "implantado <sha curto>", grava estado sem `failedSha` e sem `inProgress` e sai com código 0.
8. **Volta automática**, quando algum passo do item 7 falha:
   1. loga "falhou em <passo> no <sha curto>, voltando para <prev curto>";
   2. `git reset --hard <prev>`, `pnpm install --frozen-lockfile`, `pnpm build`, `sudo systemctl restart faculdoug` e saúde;
   3. grava `{ failedSha: target, step, at, inProgress: null }`, com a volta ok ou não;
   4. sai com código 1. Com a volta ok, loga "voltei para <prev curto>". Com a volta falhando, loga "A VOLTA FALHOU em <passo>: o app pode estar fora do ar" e para, sem tentar outra coisa.

### 2.2 Saúde

`GET FACULDOUG_HEALTH_URL` com `X-Faculdoug: 1`, a cada 3 s, por até 90 s. Fica saudável com status 200 e corpo com `ok: true`. Esgotado o prazo, é falha no passo `health`.

### 2.3 Estado

- Um JSON em `FACULDOUG_DEPLOY_STATE`: `{ "failedSha": string | null, "step": string | null, "at": string, "inProgress": { "target": string, "prev": string } | null }`.
- `inProgress` só existe enquanto uma implantação ou uma volta está rodando. Se ele sobrar, a rodada morreu no meio, e o ciclo seguinte volta para `prev` (§2.1 item 0).
- Gravado num arquivo temporário na mesma pasta e trocado com `rename`, para nunca ficar pela metade.
- Arquivo ausente ou ilegível vale como estado vazio.
- Para tentar de novo um commit que falhou, apague o arquivo (guia, §4).

### 2.4 Log

Uma linha por evento, em português, na saída padrão, que o journal recolhe. Nunca escreve variável de ambiente, corpo de resposta, URL do proxy ou conteúdo de `/etc/faculdoug/env`. A saída de `pnpm` e `git` vai para o journal como já vai hoje no `update.sh` manual.

## 3. Unidades

`faculdoug-deploy.service`:

- `Type=oneshot`;
- `User=faculdoug`, o administrador dono de `/opt/faculdoug`, o mesmo usuário com que o `update.sh` roda hoje. Ele tem a deploy key em `~/.ssh` e `sudo` para o restart;
- `WorkingDirectory=/opt/faculdoug`;
- `ExecStart=/usr/bin/node /opt/faculdoug/deploy/vps/auto-deploy.ts`;
- `StateDirectory=faculdoug-deploy`, com `StateDirectoryMode=0700`;
- `TimeoutStartSec=60min`: o pior caso, com implantação e volta completas, soma cerca de 43 min (install e build de até 10 min cada, duas vezes, mais duas saúdes de 90 s). Se o systemd matar a rodada mesmo assim, o `inProgress` faz o ciclo seguinte voltar;
- sem `Environment=PATH`: `pnpm` é `/usr/bin/pnpm` (link para o corepack global), que já está no PATH padrão do systemd. D1.O confere isso antes de ativar o timer;
- sem `ProtectHome` e sem `NoNewPrivileges`: o script lê a deploy key em `~/.ssh` e usa `sudo` no restart.

`faculdoug-deploy.timer`:

- `OnBootSec=5min`;
- `OnUnitInactiveSec=5min`, contado do fim da rodada anterior, para uma implantação longa nunca encostar na próxima;
- `[Install] WantedBy=timers.target`.

O systemd nunca inicia uma unidade `oneshot` que já está rodando. Para forçar uma checagem: `sudo systemctl start faculdoug-deploy`.

Mudanças nas próprias unidades não são instaladas sozinhas: copiar para `/etc/systemd/system` e `daemon-reload` continuam manuais, como hoje.

O `update.sh` continua no repositório para a primeira instalação e para uso manual.

## 4. Guia: "Atualização automática"

Subseção nova no fim de "Rodar numa VPS (opcional)":

1. O que faz: a cada 5 minutos a VM confere a `main`, implanta o commit novo só com a CI verde, confere a saúde e volta ao commit anterior se algo falhar.
2. Como ativar: copiar `faculdoug-deploy.service` e `faculdoug-deploy.timer` para `/etc/systemd/system`, `sudo systemctl daemon-reload` e `sudo systemctl enable --now faculdoug-deploy.timer`.
3. Como acompanhar: `journalctl -u faculdoug-deploy` e `systemctl status faculdoug-deploy`.
4. Como forçar uma checagem: `sudo systemctl start faculdoug-deploy`.
5. Como tentar de novo um commit que falhou: `sudo rm /var/lib/faculdoug-deploy/state.json`.
6. Aviso: com o timer ativo, tudo o que entra na `main` vai para a VPS em até uns 10 minutos.

## 5. Segurança

- **Quem implanta:** só quem move a `main`. A proteção da `main` exige PR, os checks `checks` e `source-branch`, e só aceita PR vindo da `dev` do próprio repositório. O único colaborador é o aprovador.
- **De onde vem o commit:** do `git fetch` pela deploy key, por SSH. A API do GitHub só decide **se** implanta, nunca **o quê**. Uma resposta falsa da API, no pior caso, implanta um commit que já está na `main`.
- **Nada novo exposto:** sem token na VM, sem chave da VM no GitHub, sem porta nova na NSG. A deploy key continua só de leitura.
- **Risco que muda:** o código da `main` já roda como `faculdoug` no build quando o `update.sh` é usado. Agora isso acontece sem alguém olhando na hora. Mitigações:
  - só o aprovador faz merge na `main`, depois de testar a `dev` localmente;
  - `pnpm-workspace.yaml` só deixa `better-sqlite3` e `esbuild` rodarem scripts de instalação;
  - `--frozen-lockfile` instala só o que está no lockfile revisado.
- **Risco residual:** um PR malicioso que o aprovador aprove por engano roda na VM com `sudo`, como já rodaria no `update.sh`.

## 6. Falhas

| Situação | Comportamento |
|---|---|
| Sem rede ou GitHub fora do ar | `git fetch` ou a API falham, nada muda, tenta no próximo ciclo |
| Limite da API (60/h por IP) | o script só consulta a API com commit novo, no máximo 12 vezes por hora |
| CI vermelha | não implanta e confere de novo a cada ciclo |
| Build sem memória | falha no `build` e volta. O app antigo continua rodando até o restart, mas o `dist` da web pode ter mudado. A volta refaz o build antigo |
| App não sobe | falha em `health`, volta |
| Volta também falha | para, unidade `failed`, log "A VOLTA FALHOU". Não tenta de novo o mesmo commit |
| `update.sh` manual durante uma implantação | não use. Para forçar, use `sudo systemctl start faculdoug-deploy`, que o systemd serializa |
| VM reinicia, `kill` ou timeout no meio | `faculdoug.service` sobe com o código que estiver no disco. O timer roda de novo 5 min depois do boot, encontra `inProgress` e volta para `prev` (§2.1 item 0) |
| Commit que já falhou | o ciclo loga uma linha e sai com código 1 a cada 5 min, até a `main` andar ou o estado ser apagado |

## 7. Testes

- `scripts/auto-deploy.test.ts`, com dependências falsas que registram os comandos:
  - em dia: nenhum comando além de `fetch` e `rev-parse`, sem log;
  - `failedSha` igual ao `target`: não consulta a API, loga a falha registrada e sai com código 1;
  - `inProgress` no estado: volta para `inProgress.prev` antes de qualquer `fetch`, grava `failedSha` com o passo `interrupted` e sai com código 1;
  - `inProgress` gravado antes do `merge --ff-only` e removido no sucesso e no fim da volta;
  - volta do item 0 que falha: log "A VOLTA FALHOU", `failedSha` com o passo `interrupted`, código 1; `inProgress` que sobrou de uma volta interrompida: o ciclo repete a volta para o mesmo `prev`;
  - árvore suja e main que não é fast-forward: código 1, nenhum comando de implantação;
  - CI pendente (sem `checks`, ou um check run `in_progress`), vermelha (`failure`, `cancelled`, `timed_out`) e erro da API (403, rede): código 0, nenhum comando de implantação, sem `failedSha`;
  - CI verde com `source-branch` `skipped`: implanta;
  - sucesso: a ordem exata dos comandos, saúde consultada com `X-Faculdoug: 1` e estado gravado sem `failedSha`;
  - falha no `build`, no `restart` e na saúde: comandos de volta para `prev`, `failedSha` gravado com o passo, código 1;
  - volta que também falha: log "A VOLTA FALHOU" e código 1;
  - saúde: 200 sem `ok: true` não conta; prazo de 90 s com relógio falso;
  - `owner/repo` das formas SSH e HTTPS, e erro para remoto fora do GitHub;
  - estado ausente ou ilegível vale como vazio; a gravação usa arquivo temporário e `rename`;
  - o log nunca tem o corpo da resposta da API;
  - o arquivo carrega com `node` puro: `node deploy/vps/auto-deploy.ts`, com `FACULDOUG_DEPLOY_DIR` apontando para uma pasta temporária sem git, sai com código diferente de 0 e mensagem de erro, sem stack de sintaxe.
- `scripts/deploy.test.ts`: as diretivas das duas unidades novas (§3).
- `scripts/guia.test.ts`: a subseção "Atualização automática" existe dentro da seção da VPS, com o comando de ativação e o de tentar de novo.

## 8. Etapa e entrega

- Etapa única **D1** na branch `vps-auto-deploy`, a partir da `dev`, com PR para a `dev`.
- **D1.O (operação)**, com o aprovador, depois que a `dev` for para a `main`:
  1. atualizar a VM com `update.sh`, uma última vez à mão;
  2. conferir que `pnpm` responde no PATH do systemd como `faculdoug` e que `faculdoug.service` usa `FACULDOUG_PORT=4317`;
  3. instalar e ativar o timer (§4);
  4. `sudo systemctl start faculdoug-deploy` e conferir no journal que ele sai em silêncio com a VM em dia;
  5. no próximo merge real na `main`, conferir no journal a implantação e a saúde.
