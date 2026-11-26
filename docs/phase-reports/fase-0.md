# Relatório da Fase 0 — Fundação

- **Branch:** `fase-0-fundacao`, criada a partir de `main`. O commit `fbcc335` em `main` contém só `openspec/`, `AGENTS.md` e `.claude/PROJECT-PROFILE.md`.
- **Change:** `build-faculdoug-app`.
- **Fingerprint aprovado vigente:** `sha256:06037ce1967c8593b5120a33a5c0fb9281732e59cf22b53f688ecf344201e33b`.
  - Recalculei antes do commit final, com o resultado idêntico.
  - `npx openspec validate build-faculdoug-app --strict --no-interactive` responde "Change 'build-faculdoug-app' is valid".
- **Status:** tasks F0.1–F0.12 concluídas e gate verde. F0.G2 (critérios de aceite) fica para o auditor e o aprovador.

## Tasks concluídas

Executei na ordem prescrita: F0.1, F0.2, F0.3, F0.4, F0.5, F0.6, F0.10, F0.7, F0.8, F0.9, F0.11, F0.12.

| Task | Entrega principal | Verify |
|---|---|---|
| F0.1 | workspace pnpm, `package.json` raiz com os scripts, `tsconfig.base.json`, ESLint, Prettier, `.gitignore` de §15, secretlint, README, LICENSE MIT | `pnpm install`, `pnpm lint` e `pnpm typecheck` verdes no repositório vazio |
| F0.2 | `packages/core/src/http/` com `fetch-client.ts` (tough-cookie, redirects, retentativa) e `throttle.ts` | `fetch-client.test.ts` e `throttle.test.ts` contra servidor HTTP local, cobrindo os 8 itens do Verify |
| F0.3 | `db/adapter.ts` (fila com mutex de promise), `db/migrations.ts` (M1) e `apps/server/src/db-node.ts` | `migrations.test.ts`: aplica M1, `schema_version = 1`, não reaplica, fila sem intercalar; também `foreign_keys` e WAL |
| F0.4 | `packages/mock-unipampa` em `127.0.0.1:4400`; os 5 cenários; `/__scenario`, `/__reset`, `/__clock`; `/__axe.js` (entrou na F0.10) | `server.test.ts`: login válido e inválido nos dois sistemas, mais os cenários |
| F0.5 | `MoodleClient` (`login`, `ajax`, `page`, `withSession`) e `GuriClient` (`login`, `page`, detecção de sessão) | `moodle/client.test.ts` e `guri/client.test.ts` contra o mock |
| F0.6 | `apps/server`: config, segurança, chaveiro, `health`, `session` (GET/POST/DELETE), estático com fallback de SPA, instância única e `--open`; fixture `blank` | `apps/server/src/app.test.ts`, cobrindo todos os itens do Verify |
| F0.10 | `scripts/e2e.mjs`, `vitest.e2e.config.ts`, `global-setup.ts`, `fixture.ts` (beforeEach) e helper `ab.ts` com `snap`, `axe` e `record` | `pnpm e2e smoke` verde nas duas posições: com a fixture blank e, depois da F0.7, com o front real |
| F0.7 | `apps/web` (Vite, React 19, Tailwind v4), `tokens.ts`/`tokens.css`, `@theme`, Fontsource, script anti-flash; 20 componentes shadcn e 5 Magic UI | `tokens.test.ts` (32 casos) e E2E `theme.spec.ts` |
| F0.8 | `src/lib/api.ts`, rotas com guarda de sessão, shell de §8.4 com páginas vazias; stub `GET /api/sync/status` | E2E `shell.spec.ts`, mais o teste de rota do stub |
| F0.9 | Login de §8.5: `MeshGradient`, SplitText, cards flutuantes, mapeamento de erros, `?reauth=1` | E2E `login.spec.ts` |
| F0.11 | `pnpm smoke:live` no modo Fase 0, com saída por allowlist | `scripts/smoke-output.test.ts`: allowlist e tipos de valor, mais `runSmoke` contra o mock |
| F0.12 | README em pt-BR | o auditor lê e confere |

## Comandos e resultados

Gate completo, rodado no estado final da branch:

```
pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm e2e && pnpm check:secrets
```

O comando inteiro saiu com código 0.

| Comando | Resultado |
|---|---|
| `pnpm lint` | 0 erro, 0 aviso |
| `pnpm typecheck` | raiz, `core`, `mock-unipampa`, `server` e `web` sem erro |
| `pnpm test` | **9 arquivos, 136 testes, todos passaram**. Cobertura de `packages/core`: 100% de linhas e 97,45% de branches (mínimo: 85% e 80%) |
| `pnpm build` | `apps/web/dist` gerado; `LoginPage-*.js` sai em chunk separado do `index-*.js` |
| `pnpm e2e` | **4 specs, 23 testes, todos passaram**: `smoke` 4, `theme` 5, `shell` 6, `login` 8. O axe não acusou violação `serious` nem `critical` nas páginas testadas, nos dois temas e em 1440 e 390 px |
| `pnpm check:secrets` | secretlint sem achados |

Verificações manuais que fiz com o servidor real servindo a fixture blank (sem abrir navegador):
- **AC0.3:** `netstat -ano` mostrou `TCP 127.0.0.1:4317 … LISTENING` e nenhuma outra interface.
- **AC0.4:** `curl -H "Host: evil:4317" -H "X-Faculdoug: 1" http://127.0.0.1:4317/api/health` devolveu `403`.
- **AC0.6:** a segunda execução imprimiu `faculdoug já está rodando em http://127.0.0.1:4317` e saiu com código 0.
- **Sem front buildado:** imprimiu "Rode `pnpm build` primeiro." e saiu com código 1.
- **`pnpm smoke:live`** sem credencial no chaveiro imprimiu "Sem credencial no chaveiro. Faça login no app primeiro." e saiu com código 2, sem contatar Moodle nem GURI.

## Screenshots

Todos em `docs/phase-reports/fase-0/`:

- `smoke-light.png`, `smoke-dark.png`
- `shell-light.png`, `shell-dark.png` (1440 px); `shell-390-light.png`, `shell-390-dark.png` (390 px)
- `login-light.png`, `login-dark.png` (1440 px); `login-390-light.png`, `login-390-dark.png` (390 px)

Nos screenshots do shell aparece o aviso "Sem chaveiro do sistema: a senha será pedida sempre que o faculdoug iniciar.". É esperado: o E2E sobe o servidor com `FACULDOUG_CREDENTIALS=memory` (§10), e nesse modo `GET /api/session` informa `keyring: 'unavailable'`.

## Dependências

Todas estão dentro da lista fechada de §4, com a emenda aprovada (`@types/react@^19` e `@types/react-dom@^19` em `apps/web`). As versões abaixo são as fixadas ou resolvidas na instalação:

- **`@paper-design/shaders-react`:** versão exata `0.0.82`.
- **CLI do shadcn:** `pnpm dlx shadcn@latest`, que resolveu a versão **4.23.1**. O `init` usou `-t vite -b radix -p nova`; o CLI exige escolher um preset, e escolhi o "Nova", que usa Lucide e Geist, como a spec. As cores do preset não são usadas: `globals.css` aponta todos os nomes semânticos do shadcn para os tokens de §8.3.
- **Adicionadas pelo próprio CLI (exceção de §4):** `radix-ui`, `tw-animate-css`, `shadcn` (o CSS gerado importa `shadcn/tailwind.css`), `cn` e `@radix-ui/react-icons`.
  - `cn` é do repositório `shadcn-ui/cn`; o `button.tsx` e o `utils.ts` gerados importam dele.
  - `@radix-ui/react-icons` veio com o `bento-grid` do Magic UI.
- **`next-themes`:** o `sonner` o trouxe e eu o removi do `package.json`. O `sonner.tsx` lê o tema de `src/lib/theme.ts`, conforme §4.
- **Magic UI:** os 5 nomes existiam no registro (`animated-beam`, `bento-grid`, `iphone`, `safari`, `number-ticker`), sem nenhuma substituição. O CLI os gravou em `components/ui/`, e eu os movi para `components/magicui/`, como prescreve §3.
  - O `bento-grid` sobrescreveu o `button.tsx` do shadcn. Restaurei com `shadcn add button -o`.

## Desvios

Nenhum desvio de contrato, esquema, rota, token, texto prescrito ou ordem de fases. Seguem decisões tomadas dentro de §14 e pontos para o auditor:

1. **Admissão da change.** O perfil declara "Diretório de ciclo/aprovações: nenhum", então não há registro de aprovação em JSON. Tratei como aprovação a mensagem do aprovador nesta conversa, com o fingerprint. Recalculei o fingerprint sobre os arquivos do working tree antes de começar e antes dos commits.
   - **Armadilha:** os arquivos de `openspec/` usam CRLF. Um `sed -i` converteu o `tasks.md` para LF e mudou o fingerprint. Corrigi antes do commit e passei a marcar checkbox com um script que preserva CRLF.
2. **Arquivos auxiliares dentro das pastas prescritas** (§14, divisão de arquivos):
   - `packages/core/src/errors.ts`, `db/repositories/meta.ts` e `http/test-server.ts` (só para testes);
   - `apps/server/src/{app,context,dev}.ts` e `routes/{health,session,sync}.ts`;
   - `apps/server/scripts/smoke-output.ts`;
   - `apps/web/src/{lib/queries.ts,lib/theme.ts,router.tsx}`, `components/app/*` e `routes/app/EmptyPage.tsx`;
   - `apps/web/e2e/support/fixture.ts`, que é o `beforeEach` de §10, registrado em `setupFiles`;
   - `tsconfig.json` na raiz, que tipa os configs do Vitest e os specs E2E.
3. **Helpers E2E extras:** `wait(seletor|ms)` e a opção `snap(name, { settleMs })`. O `settleMs` espera a animação de entrada (SplitText de ~1,3 s) antes de cada captura.
4. **`FACULDOUG_PHASE`** tem padrão `'0'` em `vitest.e2e.config.ts`, para `pnpm e2e` funcionar sem variável manual. A partir da Fase 1, o executor precisa ajustar o padrão ou exportar a variável.
5. **`data-shader-speed`** já é exposto no `MeshGradient` nesta fase (com movimento reduzido, `speed: 0`). É requisito da F5.5 e aqui só antecipa o atributo.
6. **Scripts `service:install|uninstall|status`** existem no `package.json` desde a F0.1, como manda a task, mas apontam para `apps/server/scripts/service.ts`, que só será criado na F1.9.
7. **Partes do shell que dependem de rotas futuras:**
   - O sino mostra "Nenhuma notificação por enquanto." e o link "Ver todas"; a lista vem de `/api/notifications` (F1.6).
   - O botão "Sincronizar" chama `POST /api/sync`. Essa rota só existe na F1.5; até lá o botão mostra o toast "Não foi possível sincronizar agora.".
8. **Instância única:** o servidor consulta `GET /api/health` antes de tentar escutar e de novo em `EADDRINUSE`. O efeito é o de §7.6.
9. **Throttle:** o intervalo de 400 ms vale por chamada a `HttpClient.send`, e cada `send` inclui os redirects da mesma operação. A spec diz "entre o fim de uma requisição e o início da próxima". Se o auditor ler "requisição" como cada salto HTTP, este ponto vira finding. A primeira revisão apontou essa ambiguidade e eu não a resolvi sozinho.
10. **Não exercitado:** o caminho de saída 3 do `pnpm e2e` ("agent-browser não encontrado no WSL. Veja o README."). O agent-browser 0.14.0 está instalado no WSL, e não mexi na instalação do aprovador para simular a falta.

## PARKED

- **F0.7 — resolvido.** `react@19` e `react-dom@19` não publicam campo `types` (`npm view react@19 types` volta vazio), e §4 não listava `@types/react` nem `@types/react-dom`. Sem eles, o typecheck do web não passa.
  - Registrei PARKED e parei.
  - O aprovador emendou §4 (incluindo `@types/qrcode@^1` para a Fase 6) e aprovou o fingerprint `06037ce1…`.
  - Commitei a emenda (`bee3646`) e retomei.
- Nenhum PARKED pendente.

## Revisão adversarial

Rodei duas revisões com `readonly-checker` fresco, read-only.

**1ª revisão (F0.1–F0.6 e F0.10).** Sem BLOCKING; 1 MAJOR e 7 MINOR. Corrigi em `43c4959`:
- **MAJOR:** `DELETE /api/session` podia responder 204 sem apagar a credencial do chaveiro. Agora uma falha real do chaveiro é relançada. Testei o comportamento real do `@napi-rs/keyring` com uma entrada descartável: apagar uma entrada inexistente devolve `false`, sem lançar. Depois de uma queda para `memory`, a exclusão ainda é tentada, e um chaveiro inteiramente indisponível não trava o logout.
- **MINOR corrigidos:**
  - `wipeData` agora é serializado e reabre o banco quando falha no meio;
  - teste da ordem exata de §7.4;
  - teste de bind em `127.0.0.1` via `server.address()`;
  - teste de `foreign_keys` e WAL;
  - mock subido direto no `node` pelo globalSetup;
  - fixture de perfil com `<div id="page-header">`, como em tasks.md.
- **Não corrigido:** o throttle por salto (desvio 9), por ser ambíguo na spec.

**2ª revisão (F0.7–F0.9, F0.11 e as correções).** **PASS**, sem BLOCKING e sem MAJOR; 8 MINOR. Corrigi em `fbbf34b`:
- os avisos do shell agora mesclam `authProblem` por fonte (`session` e `sync/status`);
- `wipeData` sempre destrava o agendador, inclusive quando a reabertura falha;
- uma falha do chaveiro só é relançada depois de esquecer a sessão, limpar os cookies e zerar `authProblem`;
- o título enganoso de um teste foi renomeado;
- o vidro do login agora usa os valores de `glassPanel` de `tokens.ts`, os mesmos do teste de contraste;
- o README deixa de citar um botão que ainda não existe e menciona `XDG_DATA_HOME`;
- o login renderiza um `Hero` só, o que elimina o `h1` duplicado que fazia o `shell.spec` falhar no gate.

**Lacunas de cobertura E2E que ficam como estão** (a 2ª revisão listou; o Verify das tasks não as exige):
- largura de 248 px da sidebar;
- abertura da sheet "Mais";
- textos dos avisos persistentes no E2E;
- tema padrão `system` com `localStorage` vazio;
- ausência da flutuação dos cards com movimento reduzido.

## Correções da auditoria

A auditoria re-rodou os gates (verdes) e o checker independente deu PASS. Antes do merge, o auditor pediu duas correções e uma opcional. Fiz as três, cada uma com teste:

1. **`apps/server/src/credentials.ts`, `clear()`:** o erro de `deletePassword()` só é ignorado quando a leitura inicial do chaveiro falhou, ou seja, quando o chaveiro nunca esteve disponível. Se a leitura funcionou e depois `save()` caiu para `memory`, a falha na exclusão é relançada, e `DELETE /api/session` não responde 204 com a credencial viva.
   - Teste novo em `app.test.ts`: leitura ok, `setPassword` lança, `deletePassword` lança, e `DELETE /api/session` responde 500 (não 204).
   - Os testes anteriores seguem verdes: chaveiro totalmente indisponível não trava o logout, e a exclusão depois de cair para `memory` ainda acontece.
2. **`packages/core/src/http/fetch-client.ts`:** um redirect 307/308 para origem diferente da atual não reenvia método nem corpo; lança `HttpTransportError` com o novo `kind` `'unexpected_redirect'`.
   - Esse erro também não dispara a retentativa de GET.
   - Teste novo em `fetch-client.test.ts`, com dois servidores locais: um POST 307 e um GET 308 para a outra origem lançam `unexpected_redirect`; a outra origem recebe 0 requisições, e o GET não é repetido. O 307 na mesma origem segue funcionando (teste já existente).
3. **Opcional, `apps/server/src/context.ts`:** `wipeData` fecha o banco pela fila do adaptador, com `closeQueued()` em `db-node.ts`, que usa o novo `exclusive` de `createSerializedAdapter`. O fechamento espera as operações já enfileiradas.
   - Teste novo em `migrations.test.ts`: com uma transação em curso, `closeQueued()` só fecha depois do commit.
   - O teste de ordem do §7.4 passou a espiar `closeQueued()`.

**Decisão de auditoria registrada:** o throttle de 400 ms por chamada a `send()`, incluindo os redirects, está conforme. Não mudei nada nele; o desvio 9 acima fica resolvido.

**Gate depois das correções:** `pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm e2e && pnpm check:secrets` saiu com código 0.
- `pnpm test`: 9 arquivos e **139 testes**, todos passaram; cobertura do core em 100% de linhas e 97,57% de branches.
- `pnpm e2e`: 4 specs e **23 testes**, todos passaram.
- O fingerprint continua `sha256:06037ce1…`.

Para rodar o E2E, a porta 4317 precisou ficar livre. O aprovador encerrou a instância do login real do AC0.2, e a credencial segue no chaveiro.

## Critérios de aceite (F0.G2), para o auditor

| AC | Situação |
|---|---|
| AC0.1 | `pnpm start` com `apps/web/dist` buildado abre `http://127.0.0.1:4317` no navegador padrão. Não executei com `--open` para não abrir o navegador do aprovador. Os screenshots do login estão acima |
| AC0.2 | Depende do aprovador: fazer login uma vez no app com a matrícula real, para gravar a credencial no chaveiro do Windows. Depois disso, o auditor roda `pnpm smoke:live` |
| AC0.3, AC0.4, AC0.6 | Conferi manualmente (seção de comandos). O auditor re-roda |
| AC0.5 | Busca da senha real, feita pelo auditor em memória |

## Diff stat

`git diff --stat main..HEAD`:
- 135 arquivos alterados, 8769 inserções e 8 remoções, sem contar o `pnpm-lock.yaml`;
- `pnpm-lock.yaml`: 7697 inserções.

Commits da branch, em Conventional Commits e sem atribuição a ferramenta:

```
fbbf34b fix: address second review findings in wipe, banners, login glass and readme
5270ff6 feat(server): add smoke:live phase 0 mode with allowlisted output
abcd4df feat(web): add animated login screen with mesh gradient, split text and error mapping
a881b01 feat(web): add api module, session-guarded routes and app shell with sync status stub
fc1e324 feat(web): add vite react app with design tokens, themes, fonts, shadcn and magic ui components
43c4959 fix(server): fail logout on keyring delete errors and harden data wipe
bee3646 docs(openspec): allow react and qrcode type packages
05387f0 docs(openspec): mark F0.1-F0.6 and F0.10 as done
9571204 test(e2e): add agent-browser e2e runner, helpers, global setup and smoke spec
57a43fb feat(server): add loopback server with request guarding, keyring credentials and session routes
6612bf6 feat(core): add Moodle and GURI login clients with session detection and single re-login
9fc909a feat(mock): add mock-unipampa server with Moodle and GURI login and scenarios
537a7d5 feat(core): add serialized db adapter, migration runner and M1
fd68a89 feat(core): add fetch http client with cookie jar, redirects, retry and per-host throttle
92245a8 chore: bootstrap pnpm workspace, lint, typecheck and repo metadata
```

Sem push e sem merge. Nenhuma task fora da Fase 0 foi marcada.
