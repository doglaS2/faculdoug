# Project Context

## Purpose
faculdoug é uma aplicação **local** (cada aluno clona o repositório e roda na própria máquina) que centraliza os dois sistemas acadêmicos da Unipampa:
- **GURI** (`https://guri.unipampa.edu.br`): diário de classe (frequência), cadeiras por semestre, horas ACG/ACEE, horários.
- **Moodle** (`https://moodle.unipampa.edu.br/moodle/`): cadeiras, conteúdos, tarefas, prazos, notificações e envio de trabalhos.

O objetivo é o aluno ver num só lugar, com visual bonito e claro: o que vence primeiro, as cadeiras do semestre atual separadas das anteriores, faltas por cadeira, novidades e lembretes, anotações pessoais, e entregar trabalho sem abrir o Moodle.

Não é sistema oficial da Unipampa. Não há servidor hospedado.

## Tech Stack
- TypeScript (strict) em tudo; Node.js 24 LTS; pnpm 10 workspaces.
- `packages/core`: clientes Moodle/GURI, parsers, regras de semestre e diff — TS puro, sem dependência exclusiva de Node.
- `apps/server`: Hono + @hono/node-server, SQLite (better-sqlite3 via `DbAdapter`, SQL cru, sem ORM), agendador de sincronização; roda com `tsx` (sem build de servidor).
- `apps/web`: Vite + React 19 + Tailwind CSS v4 + shadcn/ui + Magic UI + Motion; a partir da Fase 5, landing e login portados dos designs do aprovador (sem GSAP, ScrollTrigger e Lenis).
- `apps/mobile` (Fase 6): Capacitor, somente Android.
- Testes: Vitest; E2E com agent-browser (CLI no WSL, rede espelhada) + axe-core. Playwright é proibido.

## Project Conventions

### Code Style
ESLint (flat config, typescript-eslint) + Prettier. Nomes de código em inglês; textos de interface em português do Brasil (tratamento "você").

### Architecture Patterns
Core puro e portátil; servidor local fino; toda chamada de dados do front passa por um único módulo `apps/web/src/lib/api.ts`. Detalhes em `openspec/changes/build-faculdoug-app/design.md`.

### Testing Strategy
Unit e integração com Vitest contra servidor mock (`packages/mock-unipampa`) com fixtures fictícias; E2E com agent-browser (WSL) contra o modo mock; smoke real read-only (`pnpm smoke:live`) só em auditoria.

### Git Workflow
`main` + uma branch por fase. Conventional Commits. Merge só após auditoria PASS.

## Domain Context
- "Cadeira" = disciplina (componente curricular). Semestre: "1. SEMESTRE - 2026", "2. SEMESTRE - 2026".
- ACG/ACEE = atividades complementares de graduação / atividades curriculares de extensão, com carga horária.
- Frequência mínima exigida: 75%.

## Important Constraints
- Credenciais só no chaveiro do sistema operacional (ou só em memória quando não houver chaveiro). Nunca em arquivo.
- Testes automáticos jamais escrevem no Moodle/GURI reais.
- Educado com os servidores da universidade: requisições sequenciais, pausa mínima, sincronização a cada 30 minutos.
- Windows e Linux suportados.

## External Dependencies
- Moodle Unipampa: sessão web + `/lib/ajax/service.php` (o serviço mobile está desligado: `enablemobilewebservice: 0`).
- GURI: HTML renderizado no servidor, ISO-8859-1, login via POST `ptl/sistema/login`.
- WhatsApp (Fase 6): Baileys (não oficial) com número secundário do aluno.
