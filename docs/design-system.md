# Sistema de design do faculdoug

Este documento descreve o sistema visual do app como ele está implementado hoje. Quando este texto e o código divergirem, vale o código. Os arquivos citados existem no repositório e são a referência final.

## 1. Princípios

- O visual do app está no código: tokens em `apps/web/src/styles`, shell e componentes em `apps/web/src/components/app`. Mudança visual se faz ali, a partir do que já existe.
- Cor vem dos tokens (`tokens.ts`, seção 3.2) e das variáveis por tela de `design-screens.css`. Nenhuma cor nova entra por conta própria.
- O visual é vidro sobre um fundo de nuvens animadas, com dois temas: claro e escuro.
- Movimento existe para dar retorno a uma ação. Respeita `prefers-reduced-motion` sempre.
- Elemento sem dado na API fica de fora, sem placeholder nem dado de exemplo.
- O texto da interface é pt-BR, curto e direto.

## 2. Telas e onde ficam

| Rota | Página |
|---|---|
| `/` e `/sobre` | landing ScrollCraft, em `apps/web/src/routes/landing/` (`LandingPage.tsx` e componentes da pasta) |
| `/login` | `apps/web/src/routes/login/` (`LoginPage.tsx`, `LoginPanel.tsx`, `login.css`) |
| `/app/*` | páginas em `apps/web/src/routes/app/`, dentro do `AppShell` (seção 5.1) |

- Cada tela de `/app` com visual próprio tem um id em `screen.ts` e suas variáveis e overrides em `design-screens.css`, sob `[data-screen="<tela>"]`.
- `/app/tarefas` (quadro de tarefas, change add-task-board) não tem id em `screen.ts`: a aparência vem do design do usuário em `routes/app/tasks/tasks.css`, com tokens `--board-*` próprios em `:root` e `html.dark` (bandejas e menus abrem em portal). O quadro não pinta fundo: o CloudBackdrop aparece entre as colunas. A partir de 900 px as seis colunas cabem na largura; abaixo, uma coluna por vez com setas, pontos e deslize. O detalhe fica ao lado a partir de 1280 px, flutua por cima de 900 a 1279 px e abaixo abre no `HtmlDialog` (bandeja abaixo de 640 px).
- Telas sem id próprio (Biblioteca, Caixa de entrada) caem em `data-screen-fallback` e usam só os tokens, o vidro e os componentes atuais, sem cor nova.
- `docs/designs/` guarda só as licenças de código derivado (`LICENSE-react-bits.md`, seção 12, e `LICENSE-scrollcraft.md`, da landing) e o template da imagem de prévia de link (`og-image/og-image.html`, que gera `apps/web/public/og-image.png`).

## 3. Tokens

### 3.1 Onde ficam

| Arquivo | Papel |
|---|---|
| `apps/web/src/styles/tokens.ts` | Fonte da verdade dos valores: cores dos dois temas, variáveis de vidro, cores de post-it, pares de contraste. |
| `apps/web/src/styles/tokens.css` | Espelho idêntico, como variáveis CSS em `:root` e `.dark`. |
| `apps/web/src/styles/globals.css` | Mapeia os tokens no `@theme inline` do Tailwind v4 e define tipografia, raios e sombra. |
| `apps/web/src/styles/design-glass.css` | Classes de vidro globais, com as variáveis da paleta atual. |
| `apps/web/src/styles/design-screens.css` | Overrides por tela, sob `[data-screen="<tela>"]`. |
| `apps/web/src/styles/screen-fallback.css` | Regras de desempenho para rotas sem design próprio. Escrito à mão. |
| `apps/web/src/styles/tokens.test.ts` | Confere contraste, igualdade entre `tokens.ts` e `tokens.css`, ausência da paleta roxa antiga nas folhas de estilo e nos shaders, licença e guardas estruturais (nenhum input de data nativo, nenhuma transição `all`). |

Mudar um token exige mudar `tokens.ts` e `tokens.css` juntos. O teste falha se divergirem.

### 3.2 Cores por tema

O tema escuro usa a classe `.dark` no `<html>`. Paletas atualizadas no PR #62 (todos os pares obrigatórios em `>= 4.5:1` WCAG AA, validados por `tokens.test.ts`):

| Variável | Claro | Escuro |
|---|---|---|
| `--bg` | `#F6F9FF` | `#040B24` |
| `--surface` | `#FFFFFF` | `#0A1642` |
| `--surface-2` | `#EEF3FF` | `#11225E` |
| `--text` | `#06123B` | `#F4F7FF` |
| `--text-muted` | `#41517D` | `#9EB2E8` |
| `--border` | `#D2DCF7` | `#1E3580` |
| `--primary` | `#0131CD` | `#0131CD` |
| `--primary-fg` | `#FFFFFF` | `#FFFFFF` |
| `--accent` | `#B9FC01` | `#15295E` |
| `--accent-2` | `#0131CD` | `#B9FC01` |
| `--brand-rose` | `#B9FC01` | `#B9FC01` |
| `--success` | `#047857` | `#34D399` |
| `--warning` | `#A15100` | `#F5C26B` |
| `--danger` | `#BE123C` | `#FB7185` |
| `--ring` | `#0131CD` | `#B9FC01` |

Notas:

- `--accent` é o tom suave da marca. No Tailwind ele se chama `brand-accent`, porque no shadcn "accent" é o fundo de hover (`--color-accent` aponta para `--surface-2`).
- Os nomes semânticos do shadcn (`background`, `card`, `muted`, `popover`, `destructive`, `sidebar-*`) apontam todos para estes tokens, em `globals.css`.
- Variáveis próprias de uma tela (`--info`, `--warning-ring`, `--success-soft`, `--urgent-glow` e outras) ficam em `design-screens.css`, sob o `[data-screen]` da tela.
- A Biblioteca tem variáveis próprias `--lib-*` (lombadas, anel, segmentos) em `globals.css`, nos dois temas.

### 3.3 Vidro e tintas

Definidos em `tokens.ts` (`GLASS_TOKEN_NAMES`) e espelhados em `tokens.css`, nos dois temas:

- `--glass-bg`, `--glass-sidebar`, `--glass-btn`
- `--glass-btn-shadow`, `--glass-primary-shadow`, `--glass-card-shadow`
- `--glass-nav-active`, `--glass-nav-active-shadow`, `--glass-nav-hover`
- `--hero-tint`, `--card-warn-tint`, `--card-danger-tint`, `--card-ok-tint`
- `--scrim`: fundo escurecido atrás dos diálogos, igual nos dois temas (`rgba(8, 8, 16, 0.62)`)

Os valores globais são os de `tokens.ts` (por exemplo, `--glass-bg` é `rgba(255, 255, 255, 0.84)` no claro e `rgba(10, 22, 66, 0.74)` no escuro). As telas não sobrescrevem as variáveis de vidro. Em `design-screens.css`, sob o `[data-screen]` de cada tela, elas só redefinem tintas e cores próprias da tela (`--hero-tint`, `--card-*-tint`, `--success-soft`, `--info` e outras).

### 3.4 Raios, sombras e espaçamento

| Item | Valor | Onde |
|---|---|---|
| Raio de card | 14 px (`--radius-card`, `--radius-xl`) | `globals.css` |
| Raio de input e botão | 10 px (`--radius`, `--radius-sm`) | `globals.css` |
| Pill e cápsula | 999 px (`--radius-pill`) | `globals.css` |
| Sombra de card (claro) | `0 1px 2px rgb(17 20 57 / 0.06), 0 8px 24px rgb(17 20 57 / 0.06)` (`--elevation`) | `globals.css` |
| Sombra de card (escuro) | `0 0 0 1px var(--border)`, sem sombra projetada | `globals.css` |
| Sombra de vidro | `--glass-card-shadow` (com brilho interno) | `tokens.css` |

Nas telas de `/app`, vários raios e espaçamentos são classes arbitrárias do Tailwind (por exemplo `rounded-[14px]`, `rounded-[18px]` no agrupamento mobile do Início).

Espaçamento não tem escala própria. É a escala do Tailwind.

### 3.5 Tipografia

Fontes servidas localmente por Fontsource, sem requisição externa (importadas em `apps/web/src/main.tsx`):

| Família | Uso |
|---|---|
| Geist Variable | Interface inteira (`--font-sans`, `--font-heading`). |
| Instrument Serif (400 e itálico) | Declarada como `--font-serif`. Reservada para títulos de destaque. |
| Syne, JetBrains Mono | Só a landing (`/` e `/sobre`), importadas em `apps/web/src/routes/landing/landing.css`. |
| Inter, Syne, Plus Jakarta Sans, JetBrains Mono | Só `/login`, importadas em `apps/web/src/routes/login/login.css`. |

Escala de tamanhos (`globals.css`, `@theme inline`): 12, 14, 16, 18, 24, 32, 44, 64 e 88 px, de `text-xs` a `text-5xl`. As telas de `/app` também usam tamanhos arbitrários (por exemplo `text-[13px]`). Em campos de busca, o texto tem 16 px para o iOS não ampliar a página.

Seleção de texto usa `--accent` e `--accent-2`.

### 3.6 Cores de conteúdo

- Post-its: seis cores de papel por tema em `paperColors` (`tokens.ts`). O texto do papel é `#06123B` no claro e `#F4F7FF` no escuro (`paperText`), com contraste mínimo de 4.5:1 sobre todas as cores.
- Estado de frequência: `--success` (em dia), `--warning` (atenção), `--danger` (em risco), com os fundos suaves de cada tela.

## 4. Tema

- Escolha do usuário: Claro, Escuro ou Sistema, guardada em `localStorage['faculdoug-theme']`. O padrão é Sistema.
- `apps/web/index.html` aplica a classe `dark` com um script inline antes da primeira pintura. Não há flash.
- `apps/web/src/lib/theme.ts` expõe a leitura e a troca. O alternador fica na topbar do shell e em Configurações.
- A troca usa View Transitions, com uma onda circular a partir do botão (`apps/web/src/lib/theme-wave.ts`). A duração depende da tela (420, 460 ou 480 ms, em `screen.ts`).
- Sem suporte a View Transitions, ou com movimento reduzido, a troca é imediata.
- Durante a troca o `<html>` ganha `theme-switching`, que desliga transições e `backdrop-filter` (seção 10).

## 5. Layout

### 5.1 Shell do app

`apps/web/src/components/app/AppShell.tsx` envolve todas as rotas `/app/*`. Ele:

- aplica `<MotionConfig reducedMotion="user">`;
- marca o contêiner com `data-screen="<tela>"` (ou `data-screen-fallback` em rota sem design) e repete o atributo no `<body>`, porque pop-ups do Radix vão para o `<body>`;
- renderiza `CloudBackdrop` e `LiquidGlassFilters` uma vez;
- monta sidebar, topbar, avisos, navegação móvel e a área de conteúdo.

`apps/web/src/components/app/screen.ts` mapeia a rota para a tela (`screenOf`), a duração da onda de tema, a classe da coluna principal e os textos do botão Sincronizar.

`apps/web/src/components/app/nav.ts` define os títulos de página, os itens da barra móvel e as rotas do painel "Mais".

### 5.2 Sidebar em trilho (a partir de 1024 px)

- Fechada, é um trilho fixo de 72 px, com `.glass-sidebar`, altura da janela (`position: sticky; top: 0; height: 100dvh`). Não rola com a página.
- De cima para baixo: botão de abrir (`aria-label="Abrir menu"`, `aria-expanded`), avatar com a inicial e os itens Início, Tarefas, Cadeiras, Grade, Calendário, Caixa de entrada, Horas, Anotações, Biblioteca, Notificações (com contador de não lidas) e Configurações. Cada item tem `aria-label` e `title` iguais ao rótulo.
- Aberta, a sidebar completa de 248 px aparece por cima do conteúdo, com fundo sólido `--surface` e sem `backdrop-filter`. Abre em 280 ms (`cubic-bezier(0.22, 1, 0.36, 1)`) e fecha em 220 ms (`cubic-bezier(0.4, 0, 0.2, 1)`), só com `transform` e `opacity` (classes `.shell-drawer` e `.shell-drawer-inner` em `globals.css`).
- Atrás dela, uma camada a partir dos 72 px do trilho escurece o resto do app com `rgba(4, 11, 36, 0.36)`, sem desfoque (`.shell-backdrop`).
- Fecha pelo botão, pelo clique na camada, por `Esc` e ao navegar. O foco fica preso dentro enquanto aberta e volta ao botão ao fechar.
- O estado não é guardado. Toda carga começa fechada.
- Com movimento reduzido, abre e fecha sem deslizar.

O conteúdo de cada tela começa depois dos 72 px do trilho.

### 5.3 Topbar

Título da página, pill de sincronização (`SyncPill.tsx`), botão Sincronizar, alternador de tema e sino de notificações (`NotificationBell.tsx`). O `h1` da topbar fica oculto, exceto a saudação do Início.

Estados da pill:

- "Atualizado há {x}";
- spinner e "Sincronizando…";
- ícone de alerta em `--danger` e "Erro ao sincronizar", com a frase do erro em tooltip;
- nuvem cortada em `--warning` e "GURI fora do ar" (código `guri_unavailable`), com a frase de que o GURI costuma cair de madrugada e em alguns fins de semana.

O código do erro nunca aparece na tela: `apps/web/src/lib/sync-errors.ts` traduz cada `error_code` numa frase, e código desconhecido vira texto genérico. A bandeja Mais mostra o mesmo rótulo e a mesma frase. O card Sincronização das Configurações só mostra o estado de cada fonte; sincronizar fica na bandeja Mais e no topo.

### 5.4 Navegação móvel (abaixo de 1024 px)

- A sidebar some. Entra uma cápsula flutuante de vidro, com `meta-glass-pill`, fixa na base (`bottom: max(0.75rem, env(safe-area-inset-bottom))`), com no máximo 366 px de largura e 64 px de altura.
- Cinco slots: Início, Tarefas, Calendário, Anotações e Mais. Definidos em `BOTTOM_NAV_PATHS` (`nav.ts`). Cadeiras fica no Mais (`/app/tarefas` entrou no lugar dela, change add-task-board).
- "Mais" abre um painel flutuante (`MorePanel` em `AppShell.tsx`, classe `.more-panel` em `globals.css`, design aprovado em `docs/designs/inbox/mais-opcoes.html`). Ele cresce de dentro do slot Mais, com uma mola leve de 560 ms, e fecha encolhendo de volta em 220 ms. A barra de baixo continua à vista. Com movimento reduzido, o painel só esmaece.
- O painel é um bento de 3 colunas: Caixa de entrada em destaque, em `--accent`, com as conversas do Chat esperando e os e-mails não lidos (os números só aparecem com o Google conectado e a permissão dada), depois Notificações (com contador), Grade, Horas, Biblioteca, Cadeiras, Configurações e o bloco "Modo escuro" (interruptor claro/escuro e o botão "Automático", que segue o sistema). No cabeçalho ficam o estado da sincronização e o botão Sincronizar. As rotas são `MORE_NAV_PATHS`, e o slot Mais fica ativo quando a rota atual é uma delas.
- Bandejas do celular (o painel Mais e todo `HtmlDialog`, que vira bandeja abaixo de 640 px) não têm X visível. A alça é um botão "Fechar". Arrastar para baixo pela alça ou pelo cabeçalho (`data-sheet-drag`) fecha a bandeja quando passa de 30 % da altura ou quando o gesto é rápido, senão ela volta com mola. Tocar fora e `Esc` também fecham. O gesto fica em `sheet-drag.ts`, usa só pointer events e a propriedade `translate`, e nunca começa no conteúdo que rola.
- O indicador ativo desliza com mola (`useSpring`) e se deforma levemente com a velocidade. Há uma pílula de hover e um brilho (`bottom-nav-*` em `globals.css`).
- Com movimento reduzido, o indicador salta direto, sem mola.
- A coluna principal reserva `pb-[calc(6.5rem+env(safe-area-inset-bottom))]` para a cápsula não cobrir conteúdo.
- Início e Anotações têm regras mobile próprias em `globals.css` (listas agrupadas no Início, mural pontilhado e post-its quadrados em Anotações).

### 5.5 Avisos persistentes

`apps/web/src/components/app/ShellBanners.tsx` mostra, no topo, faixas com `role="alert"`, raio de 14 px e fundo `--surface`:

- sessão expirada ou senha recusada no Moodle ou no GURI, com o botão "Entrar de novo" (leva a `/login?reauth=1`);
- captcha pedido pelo GURI, com o botão "Entrar de novo";
- avisos da integração Google.

Notificações novas também aparecem em toast (`NotificationToaster.tsx`, sobre o `sonner`).

## 6. Fundo animado e vidro

### 6.1 CloudBackdrop

`apps/web/src/components/app/CloudBackdrop.tsx` desenha o shader de nuvens em WebGL, atrás do conteúdo, em todas as rotas `/app/*`.

- Ocupa a tela inteira (`fixed inset-0`), sem máscara.
- As cores são as da paleta atual: no claro, branco-lima com nuvens azul Klein e fios lima (`colLight`); no escuro, base azul-marinho com azul Klein e brilho lima (`colDark`). O teste em `tokens.test.ts` falha se o shader voltar a ter as cores roxas antigas.
- Resolução em 0.4 da escala. Pausa com a aba oculta, durante a onda de troca de tema e com pop-up aberto.
- Com movimento reduzido, desenha um quadro só e o `<canvas>` expõe `data-shader-speed="0"`. Em movimento normal expõe `"1"`.
- Não importa nada de `routes/landing/`. A landing tem o próprio fundo WebGL (Aurora e Fios, em `routes/landing/components/`), com o motor `scrollcraft` só no chunk dela.

### 6.2 Vidro

- `apps/web/src/components/app/Glass.tsx` aplica `.glass-surface` e o `borderRadius` do uso. Use-o em vez de montar o vidro à mão.
- Classes de vidro (em `design-glass.css`): `.glass-surface`, `.glass-sidebar`, `.glass-btn`, `.glass-btn-primary`, `.sidebar-nav-item`, `.sidebar-nav-active`, `.meta-glass-pill` e `.meta-glass-control`.
- `.glass-surface` global: fundo `var(--glass-bg)`, `--glass-card-shadow`, `backdrop-filter: blur(14px) saturate(150%)`, sem borda.
- `LiquidGlassFilters.tsx` monta os filtros SVG de deslocamento (`#meta-glass-dock`, `#meta-glass-btn`) e liga `html.svg-glass-ok` quando o navegador suporta. É código derivado do React Bits.
- Texto nunca fica direto sobre o shader. Fica sobre vidro ou sobre `--surface`.

## 7. Componentes

### 7.1 Primitivos

- `apps/web/src/components/ui/` tem os componentes do shadcn/ui (estilo `radix-nova`, `apps/web/components.json`): `alert-dialog`, `avatar`, `badge`, `button`, `card`, `dialog`, `dropdown-menu`, `input`, `label`, `popover`, `progress`, `scroll-area`, `select`, `separator`, `sheet`, `sidebar`, `skeleton`, `sonner`, `switch`, `tabs` e `tooltip`.
- `apps/web/src/components/magicui/` tem componentes do Magic UI. Estão em uso `number-ticker` (Início, Cadeira, Horas e Biblioteca) e `border-beam` (Início). `animated-beam`, `bento-grid`, `blur-fade`, `iphone` e `safari` estão no repositório sem uso.
- Ícones: `lucide-react`.
- Classes condicionais: `cn` em `apps/web/src/lib/utils.ts` (`clsx` e `tailwind-merge`).

Nas telas de `/app`, os primitivos do shadcn muitas vezes são só a base de comportamento (foco, Escape, portal), com a marcação e as classes da própria tela.

### 7.2 Componentes do app

| Componente | Quando usar |
|---|---|
| `Glass.tsx` | Qualquer card de vidro. Passe o raio do uso. |
| `HtmlDialog.tsx` | Pop-up com fundo e painel (`role="dialog"`). Dá foco, `Esc` e clique fora via Radix. Quem usa passa as classes do painel. Abaixo de 640 px vira bandeja arrastável (seção 5.4); marque o cabeçalho com `data-sheet-drag`. |
| `SubmissionDialog.tsx` | Fluxo de entrega de trabalho do Moodle. |
| `DatePicker.tsx` | Todo campo de data. Input `type="date"` nativo é proibido (há teste). |
| `GlassSelect.tsx` | Seletor no estilo de vidro de Configurações. |
| `DesignRing.tsx` | Anel de frequência animado (Início e Cadeiras). |
| `NotificationBell.tsx`, `NotificationItem.tsx`, `NotificationToaster.tsx` | Sino, item e toast de notificação. |
| `SyncPill.tsx` | Estado de sincronização. |
| `ShellBanners.tsx` | Avisos persistentes. |
| `RequireSession.tsx` | Guarda das rotas `/app/*`. |
| `AttachmentCard.tsx` | Anexo do Chat e do e-mail: imagem, áudio, vídeo e PDF abrem no app a partir de um `blob:`, todo anexo tem "Baixar", Drive vira link. No Chat (`variant="chat"`) a mídia aparece sem moldura e sem o nome na tela (nome no alt, aria-label e title) e "Baixar" fica num menu de três pontinhos; no e-mail o cartão segue completo e imagem, vídeo e PDF abrem num visualizador próprio (`preview="dialog"`: tela cheia no celular, janela grande no desktop, com "Abrir em nova aba" no PDF). |
| `RecorderBar.tsx` | Barra de gravação de áudio no lugar da área de texto dos compositores, com o tempo, "Cancelar" e "Parar". |

Hooks de apoio: `useRevealOnScroll.ts` (revelação de entrada), `useNoteActions.ts` (ações do mural) e `useOpenNotification.ts`.

### 7.3 DatePicker

- Campo no estilo dos campos do dialog, com a data em `dd/MM/yyyy` (ou "Escolha uma data") e o ícone `CalendarDays`.
- Abre um painel `.glass-surface` com raio 14 px, num `Popover` com portal, para não ser cortado pelo dialog.
- Cabeçalho "{mês} de {ano}" com botões "Mês anterior" e "Próximo mês". Grade de 6 semanas começando no domingo, células de 36 por 36 px.
- Estados: outro mês em `--text-muted` com opacidade 0.45; hoje com anel de 1.5 px em `--primary`; selecionado em círculo `--primary` com `--primary-fg`; hover com `--glass-nav-hover`.
- Rodapé com "Limpar" e "Hoje", em `--accent-2`.
- Lógica de calendário em `apps/web/src/lib/date-picker.ts`.

### 7.4 Diálogos e confirmações

- Ação destrutiva pede confirmação com `AlertDialog`: título em forma de pergunta ("Excluir esta anotação?"), botões "Cancelar" e o verbo da ação.
- Edição e formulários usam `HtmlDialog` ou `Dialog`.

### 7.5 Anotações

O mural usa `@dnd-kit` (`@dnd-kit/core` e `@dnd-kit/utilities`) para arrastar. O visual (post-its inclinados, fita, pilha) fica em `NotesPage.tsx` e em `design-screens.css`. O ângulo de cada nota é `((id * 37) % 7) - 3` graus, e as setas movem 16 px (64 px com Shift).

### 7.6 Carregando, vazio e erro

Estados de carregamento, vazio e erro usam os mesmos cards, tipografia e cores da tela:

- carregando: bloco `glass-surface animate-pulse` com `aria-busy="true"`, ou skeleton;
- vazio: texto curto no estilo do vazio da agenda ("Nenhuma cadeira no semestre atual.");
- erro: mensagem curta e botão "Tentar de novo".

## 8. Movimento

Regras:

1. Dentro de `/app`, animação vem de `motion/react`, dos keyframes CSS de `design-glass.css`, `design-screens.css` e `globals.css` e do `CloudBackdrop`.
2. Animação serve a micro-interação: hover, press, entrada de item, troca de aba, abertura de painel. Nada decorativo que roube atenção.
3. É proibida animação ligada ao scroll dentro de `/app`. A única exceção é a revelação de entrada por `IntersectionObserver` (`useRevealOnScroll.ts`, limiar 0, classe `.is-visible`). Com movimento reduzido, o conteúdo aparece direto.
4. Toda animação respeita `prefers-reduced-motion`. No React, `MotionConfig reducedMotion="user"` e `useReducedMotion`. No CSS, `@media (prefers-reduced-motion: reduce)`.
5. GSAP, ScrollTrigger, SplitText, Lenis e Paper Shaders não fazem parte do projeto. O script `pnpm --filter web check:chunks` (`apps/web/scripts/check-chunks.mjs`) falha se um chunk alcançável por `/app/*` importar a landing, `gsap`, `lenis`, `@paper-design` ou o motor `scrollcraft` da landing, e se o CSS da landing não sair num arquivo só.

Valores recorrentes:

- botão de vidro: `translateY(-1px)` no hover e `scale(0.98)` ao pressionar (`.glass-btn`);
- item de navegação: transição de 0.18 s em fundo, sombra e cor;
- sidebar aberta: 280 ms para abrir e 220 ms para fechar;
- cápsula móvel: mola com `stiffness: 420`, `damping: 31`;
- onda de troca de tema: 420 a 480 ms, conforme a tela;
- em dispositivo sem hover (`@media (hover: none)`), os levantamentos de hover são desligados.

## 9. Acessibilidade

- O alvo é nenhuma violação `serious` ou `critical` do axe em toda rota, nos dois temas. O E2E roda o axe (`axe-core` servido pelo mock) via o helper `axe` de `apps/web/e2e/support/ab.ts`.
- Exceção por decisão de projeto: nas telas de `/app`, a regra `color-contrast` fica desligada (`axe({ skipContrast: true })`). O motivo é que algumas combinações, principalmente texto sobre vidro e sobre o fundo de nuvens, não alcançam 4.5:1. As demais regras continuam valendo.
- Os tokens, esses sim, têm contraste verificado por teste (`CONTRAST_PAIRS` em `tokens.ts`): `text` sobre `bg`, `surface` e `surface-2`; `text-muted` sobre os mesmos fundos; `primary-fg` sobre `primary`; `accent-2` sobre `surface` e `accent`; `success`, `warning` e `danger` sobre `surface`; e `primary` sobre `surface` no claro. Mínimo de 4.5:1 nos dois temas.
- Todo controle é operável por teclado. O foco visível é global: `:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px }` em `globals.css`.
- Ícones sem texto têm `aria-label` (e `title` no trilho). Alvos de toque seguem o tamanho de cada tela.
- Diálogos usam Radix: foco preso, `Esc` fecha, foco volta ao gatilho.
- Avisos usam `role="alert"`. Estados de carregamento usam `aria-busy`.
- `touch-action: manipulation` no `<html>` evita atraso e zoom por toque duplo.
- Movimento reduzido: ver seção 8.

## 10. Desempenho do vidro

`backdrop-filter` sobre um fundo animado refaz o desfoque a cada quadro. Por isso:

- Em todas as telas com `data-screen`, `.glass-sidebar` fica sem `backdrop-filter`. O fundo dela é `var(--surface)`, exceto em Cadeiras e Calendário, que usam `var(--glass-sidebar)`.
- Em todas as telas com `data-screen` menos Anotações, `.glass-surface` usa `var(--glass-bg)` sem `backdrop-filter`. Anotações mantém o vidro global, com desfoque.
- As regras ficam em `design-screens.css`, sob o `[data-screen]` de cada tela.
- Durante a troca de tema (`html.theme-switching`), todas as transições são desligadas, animações são pausadas e o `backdrop-filter` é removido das superfícies.
- Rotas sem design próprio (hoje, a Caixa de entrada e a Biblioteca) recebem `data-screen-fallback`. `screen-fallback.css` repete essas regras: sidebar sólida e superfícies com `var(--glass-bg)`, sem desfoque sobre o fundo animado.
- O `CloudBackdrop` renderiza em escala reduzida e pausa quando a aba está oculta ou há pop-up aberto.
- A landing inteira, com o motor `scrollcraft`, fica num chunk separado, carregado por `React.lazy`. A folha dela só fica ligada enquanto a landing está montada (`useRouteStylesheet('html.sc-landing')`).

## 11. Como adicionar uma tela nova

1. Defina quais dados da API alimentam a tela. Elemento sem dado correspondente sai, sem placeholder.
2. Registre a tela:
   - se ela tiver visual próprio, acrescente o id em `ScreenId` e o caminho em `BY_PATH` (`apps/web/src/components/app/screen.ts`), além da duração da onda de tema, da classe da coluna principal e dos textos de sincronização;
   - acrescente o título em `PAGE_TITLES` (`nav.ts`) e o item na sidebar e no painel "Mais" (`AppShell.tsx` e `nav.ts`);
   - declare a rota em `apps/web/src/router.tsx` e crie a página em `apps/web/src/routes/app/`.
3. Use `Glass` para vidro, `HtmlDialog` para pop-ups e `DatePicker` para datas.
4. Valores de variável ou de classe de vidro diferentes dos globais vão em `design-screens.css`, sob `[data-screen="<tela>"]`.
5. Se a tela precisar de CSS próprio (mobile, listas), escreva-o em `globals.css` sob `[data-screen="<tela>"]`, com tokens, sem cor nova.
6. O `CloudBackdrop` já entra pelo shell, em tela inteira. A tela não monta canvas próprio.
7. Sem id próprio em `screen.ts`, a tela cai em `data-screen-fallback` e usa só tokens e componentes atuais. Não inventa cor.
8. Aplique as regras de desempenho (seção 10): sem `backdrop-filter` sobre o fundo animado em listas longas, sem animação ligada ao scroll.
9. Teste:
    - E2E com `data-*` de pronto (`[data-...]`), como em `apps/web/e2e/design-port.spec.ts`;
    - axe nos dois temas (com `skipContrast: true` nas telas de `/app`);
    - nenhum texto de exemplo na tela (`EXAMPLES` em `design-port.spec.ts`);
    - tema claro, tema escuro e 390 px de largura.
10. Arquivo derivado do React Bits leva o aviso de licença na primeira linha (seção 12).

## 12. Origem dos componentes e licenças

| Fonte | Licença | Situação |
|---|---|---|
| shadcn/ui | MIT | Em uso, em `components/ui/`. Mantenha o cabeçalho de licença que o CLI incluir. |
| Magic UI | MIT | Em uso, em `components/magicui/`. |
| `@dnd-kit` | MIT | Em uso, no mural de Anotações. |
| Motion (`motion/react`) | MIT | Em uso, para animação. |
| Radix UI e `lucide-react` | MIT e ISC | Em uso, base dos primitivos e dos ícones. |
| React Bits | MIT com Commons Clause | Em uso, nos filtros de vidro líquido e nos efeitos derivados. Ver abaixo. |
| Motion Primitives, Origin UI, cobe | MIT | Permitidos, mas hoje sem uso no código. |
| Paper Shaders | Apache-2.0 | Removido do projeto. |
| GSAP, Lenis | Gratuito (GSAP) e MIT | Removidos do projeto. |
| Aceternity UI | Proíbe redistribuir o fonte | Proibido. Nenhum código dele entra. |
| shadergradient | Não adotada | Proibido. |
| Profitize | n/a | Só inspiração. Nenhum código copiado. |

### Regra do React Bits (MIT + Commons Clause)

A licença permite usar, modificar e distribuir o código como parte de um app. Proíbe vender, sublicenciar ou redistribuir os componentes isolados. Por isso:

- código derivado fica dentro do app, nunca em pacote ou pasta só de componentes;
- todo arquivo derivado começa com a linha: `Derivado de React Bits (https://github.com/DavidHDev/react-bits), Copyright (c) 2026 David Haz, MIT + Commons Clause; ver LICENSE-react-bits.md`;
- o texto integral fica em `apps/web/src/components/app/LICENSE-react-bits.md` e em `docs/designs/LICENSE-react-bits.md`, idênticos;
- `tokens.test.ts` falha se algum arquivo de `apps/web/src` com `feDisplacementMap` não tiver o aviso na primeira linha, ou se as duas cópias da licença divergirem.

Arquivos que carregam o aviso hoje incluem `LiquidGlassFilters.tsx`, `design-glass.css` e `design-screens.css`. Ao adicionar um arquivo derivado, copie o aviso no formato do comentário do tipo de arquivo.

### Regra para código copiado

- Antes de copiar de qualquer biblioteca, confirme a licença e registre a fonte.
- Mantenha o cabeçalho de licença que o CLI ou o autor incluir.
- Biblioteca nova só entra com decisão explícita, e nunca as proibidas acima.

## 13. Referências no repositório

- Tokens: `apps/web/src/styles/tokens.ts`, `apps/web/src/styles/tokens.css`, `apps/web/src/styles/globals.css`
- Vidro e telas: `apps/web/src/styles/design-glass.css`, `apps/web/src/styles/design-screens.css`, `apps/web/src/styles/screen-fallback.css`
- Shell e componentes: `apps/web/src/components/app/`
- Primitivos: `apps/web/src/components/ui/`, `apps/web/src/components/magicui/`
- Tema: `apps/web/src/lib/theme.ts`, `apps/web/src/lib/theme-wave.ts`
- Licenças e template da imagem de prévia: `docs/designs/`
- Testes de design: `apps/web/src/styles/tokens.test.ts`, `apps/web/e2e/design-port.spec.ts`, `apps/web/e2e/support/ab.ts`
- Gate de chunks: `apps/web/scripts/check-chunks.mjs`
