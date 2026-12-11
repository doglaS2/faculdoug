# PROJECT PROFILE

## Identidade

- **Projeto:** faculdoug — aplicação local que centraliza GURI e Moodle da Unipampa para o aluno
- **Aprovador:** Douglas (dono do repositório)

## Git

- **Branch de produção:** main
  > Repositório criado na Fase 0 (`git init -b main`). Remoto: GitHub privado, criado pelo aprovador quando quiser.
- **Fluxo de entrega:** uma branch por fase (`fase-<n>-<slug>`); merge em `main` somente após veredito PASS do auditor e ordem do aprovador. PR quando o remoto existir.
- **Isolamento:** clone (repositório local único; sem worktree)

## Gates de qualidade

- **Lint:** pnpm lint
- **Tipos:** pnpm typecheck
- **Testes (unit/integração):** pnpm test
- **Build:** pnpm build
- **E2E:** pnpm e2e
- **Segredos:** pnpm check:secrets

## Ambientes

- **Produção acessível para verificação?** não (aplicação local). Verificação real = `pnpm smoke:live -- --user <matrícula> --key-stdin` contra Moodle/GURI reais, read-only, com as sessões salvas pelo app no cofre do aluno (sem senha) e a chave mestra pela entrada padrão.

## Inspeção de dados (read-only)

- **Ferramenta:** nenhuma (SQLite local do usuário; não inspecionar dados pessoais em auditoria)

## Especificação

- **Usa spec formal antes de implementar?** sim (OpenSpec, `npx openspec`)
- **Diretório de ciclo/aprovações:** nenhum

## Superfícies do sistema

- interface web local (React) · API local (Hono) · sincronização agendada · integrações externas (Moodle, GURI, WhatsApp) · app Android

## Ferramentas de verificação autorizadas

- **Para interface:** agent-browser dentro do WSL (rede espelhada) via `pnpm e2e`; screenshots salvos em `.e2e-screenshots/fase-<n>/` (fora do git)
- **Proibido:** Playwright (`@playwright/test`, Playwright MCP, `@axe-core/playwright`)
- **Proibidas:** qualquer ação de escrita no Moodle/GURI reais durante testes automáticos
- **Restrições:** entrega real de trabalho (Fase 4) só com o aprovador presente e autorizando a tarefa específica

## Dados de teste

- **Conta/ambiente de teste:** servidor mock local (`packages/mock-unipampa`) com dados fictícios
- **Destinatário de teste para efeitos externos:** número pessoal do aprovador (WhatsApp, Fase 6), informado por ele na tela de configuração
- **Regra de limpeza:** fixtures só com dados fictícios (aluno "ALUNO TESTE", matrícula "0000000000")

## Restrições próprias do projeto

- Senha, token, cookie de sessão ou dado pessoal real NUNCA vai para arquivo versionado, fixture, log ou relatório.
- Commits em Conventional Commits, sem atribuição a ferramenta de IA.
- Docker não é usado.
