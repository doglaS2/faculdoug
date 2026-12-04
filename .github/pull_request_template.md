<!--
Obrigado por contribuir! Abra o PR para a branch `dev`; PRs para a `main` só vêm da `dev`.
Use um título no formato Conventional Commits, por exemplo: `feat(web): mostrar a média na cadeira`.
-->

## O que muda

<!-- Descreva a mudança em poucas linhas e o motivo dela. Se resolve uma issue, escreva "Fecha #123". -->

## Tipo

- [ ] Correção de bug (`fix`)
- [ ] Funcionalidade nova (`feat`)
- [ ] Documentação (`docs`)
- [ ] Testes (`test`)
- [ ] Refatoração, sem mudar comportamento (`refactor`)
- [ ] Outro (`chore`, `ci`, `build`)

## Como testei

<!-- Comandos que você rodou e o resultado. Se mexeu em tela, diga o que conferiu no navegador. -->

## Screenshots

<!-- Se mexeu em tela, coloque antes e depois, no tema claro e no escuro. Use só dados fictícios do mock. -->

## Checklist

- [ ] O PR é para a `dev`.
- [ ] `pnpm lint`, `pnpm typecheck` e `pnpm test` passam.
- [ ] Comportamento novo ou corrigido tem teste.
- [ ] Mudança de tela foi conferida com `pnpm e2e` no spec afetado.
- [ ] Nenhum dado real (matrícula, senha, e-mail, token, nome de colega) em código, teste, screenshot ou log.
- [ ] Nenhum teste acessa o Moodle, o GURI ou o Google reais; tudo usa o mock.
- [ ] Se mudou como instalar ou configurar, atualizei o `docs/guia-de-configuracao.md`.
