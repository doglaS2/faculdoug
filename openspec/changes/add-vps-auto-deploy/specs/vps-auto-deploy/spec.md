## ADDED Requirements

### Requirement: Pull-Based Deploy Of Main

A VM SHALL buscar a `main` a cada 5 minutos com a deploy key só de leitura e SHALL implantar um commit novo só por fast-forward a partir do commit atual. Nenhum acesso do GitHub à VM MUST ser necessário (`design.md` §2.1, §3).

#### Scenario: VM em dia

- **GIVEN** `origin/main` igual ao `HEAD` da VM
- **WHEN** o ciclo roda
- **THEN** nenhum comando de implantação roda, nada é logado e o código de saída é 0

#### Scenario: Árvore com mudanças locais

- **GIVEN** um commit novo na `main` e `git status --porcelain` não vazio
- **WHEN** o ciclo roda
- **THEN** nada é implantado, o log diz "árvore com mudanças locais, nada foi implantado" e o código de saída é 1

#### Scenario: Main que não avança do commit atual

- **GIVEN** um `origin/main` que não descende do `HEAD` da VM
- **WHEN** o ciclo roda
- **THEN** nada é implantado e o código de saída é 1

### Requirement: Green CI Gate

Um commit novo SHALL ser implantado só quando a API pública do GitHub mostrar o check run `checks` concluído e nenhum check run com conclusão fora de `success`, `skipped` e `neutral`. CI pendente, CI vermelha ou API indisponível MUST NOT mudar nada na VM (`design.md` §2.1 item 6).

#### Scenario: CI pendente

- **GIVEN** um commit novo sem check run `checks`, ou com algum check run `in_progress`
- **WHEN** o ciclo roda
- **THEN** nada é implantado, o log diz "esperando a CI de <sha curto>" e o código de saída é 0

#### Scenario: CI vermelha

- **GIVEN** um commit novo com um check run `failure`
- **WHEN** o ciclo roda
- **THEN** nada é implantado, `failedSha` não é gravado e o código de saída é 0

#### Scenario: API indisponível

- **WHEN** a API responde 403 ou a rede falha
- **THEN** nada é implantado, o log não contém o corpo da resposta e o código de saída é 0

#### Scenario: CI verde

- **GIVEN** `checks` com `success` e `source-branch` com `skipped`
- **WHEN** o ciclo roda
- **THEN** a implantação roda `git merge --ff-only`, `pnpm install --frozen-lockfile`, `pnpm build` e `sudo systemctl restart faculdoug`, nessa ordem

### Requirement: Health Check And Automatic Rollback

Depois do restart, o app SHALL responder `/api/health` com 200 e `ok: true` em até 90 s. Se o install, o build, o restart ou a saúde falharem, o ciclo SHALL voltar ao commit anterior, refazer install, build e restart, conferir a saúde e gravar o commit que falhou. Uma implantação interrompida SHALL ser desfeita no ciclo seguinte. Um commit que falhou MUST NOT ser tentado de novo enquanto for o mesmo `origin/main` (`design.md` §2.1 itens 0, 7 e 8, §2.2, §2.3).

#### Scenario: Implantação saudável

- **GIVEN** CI verde e saúde ok depois do restart
- **WHEN** o ciclo termina
- **THEN** o log diz "implantado <sha curto>", o estado fica sem `failedSha` e o código de saída é 0

#### Scenario: Build falha

- **GIVEN** CI verde e `pnpm build` falhando
- **WHEN** o ciclo roda
- **THEN** ele roda `git reset --hard <prev>`, install, build, restart e saúde, grava `failedSha` com o passo `build` e sai com código 1

#### Scenario: App não fica saudável

- **GIVEN** `/api/health` sem `ok: true` por 90 s depois do restart
- **WHEN** o prazo acaba
- **THEN** o ciclo volta para `prev` e grava `failedSha` com o passo `health`

#### Scenario: Volta também falha

- **GIVEN** uma implantação que falhou e uma volta que também falha
- **WHEN** o ciclo termina
- **THEN** o log diz "A VOLTA FALHOU", `failedSha` fica gravado e o código de saída é 1

#### Scenario: Commit que já falhou

- **GIVEN** `failedSha` igual ao `origin/main`
- **WHEN** o ciclo roda
- **THEN** a API não é consultada, nada é implantado, o log mostra a falha registrada e o código de saída é 1

#### Scenario: Implantação interrompida

- **GIVEN** o estado com `inProgress` de uma rodada que morreu no meio
- **WHEN** o ciclo seguinte roda
- **THEN** ele volta para `inProgress.prev` antes de buscar a `main`, grava `failedSha` com o passo `interrupted` e sai com código 1

### Requirement: Auto-Deploy Documentation

O guia de configuração SHALL ter, dentro de "Rodar numa VPS (opcional)", a subseção "Atualização automática", com ativação, acompanhamento, checagem forçada, como tentar de novo um commit que falhou e o aviso de que tudo o que entra na `main` vai para a VPS (`design.md` §4).

#### Scenario: Subseção presente

- **WHEN** o guia é lido
- **THEN** a seção da VPS contém "Atualização automática", `sudo systemctl enable --now faculdoug-deploy.timer` e `sudo rm /var/lib/faculdoug-deploy/state.json`
