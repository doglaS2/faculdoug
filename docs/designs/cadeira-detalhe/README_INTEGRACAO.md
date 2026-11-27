# FACULDOUG — Tela de Detalhe da Cadeira (`CadeiraDetalheScreen`)

## Contexto da Rota no Sistema
Esta tela representa a **visão interna de uma cadeira (disciplina) específica** dentro da seção **Cadeiras** (ex.: rota filha `/cadeiras/[id]`), acessada quando o estudante clica em qualquer disciplina listada na tela `CadeirasScreen`.

Ela unifica em um único lugar os dois sistemas da universidade para aquela disciplina:
- **Moodle**: cabeçalho da cadeira com link direto (`Abrir no Moodle`), cards de **Tarefas** (status de envio, prazo, tempo restante, arquivos anexados e ação `Entregar`) e módulos de **Conteúdo** (fóruns, planos de ensino, pastas, arquivos e notebooks, ocultando seções vazias por padrão).
- **GURI**: resumo de **Frequência** (anel percentual animado, status `Em dia` / `Atenção` / `Em risco`, contadores de aulas lançadas, presenças, justificadas e faltas, barra de margem sobre o mínimo de 75%) e histórico completo de aulas lançadas com filtro (`Todas`, `Presenças`, `Faltas`).

## Arquivos Inclusos neste Pacote
1. `CadeiraDetalheScreen.tsx` — Componente React 19 + Tailwind v4 + `shadcn/ui` + `lucide-react` + `motion/react` + `sonner`. **100% prop-driven** (sem `fetch` interno) e **sem cores hexadecimais hardcoded** (usa exclusivamente CSS variables de `tokens.css`).
2. `GlassSurface.tsx` — Componente de vidro refrativo (SVG displacement) usado na barra inferior flutuante no mobile (`< 1024px`).
3. `tokens.css` — Tokens de tema claro e escuro (`:root` e `html.dark`).
4. `cadeira_detalhe.html` — Protótipo interativo standalone para referência visual exata de espaçamento, tipografia (`Geist`), busca instantânea cross-seção, abas deslizantes e troca de tema escuro/claro.

## Props Principais (`CadeiraDetalheScreenProps`)
- `courseName`, `semesterLabel`, `moodleUrl`: identificação da cadeira aberta.
- `attendancePercent`, `attendanceStatus`, `totalClasses`, `presences`, `justified`, `absences`: resumo de frequência vindo do GURI.
- `tasks`: lista de `CourseTaskItem` (atividades sincronizadas do Moodle).
- `sections`: lista de `MoodleSectionItem` (tópicos/módulos e recursos do Moodle).
- `attendanceLog`: lista de `AttendanceRecordItem` (registros individuais de presença/falta do GURI).
- `onBack`: callback do botão `← Cadeiras` para retornar à listagem de cadeiras.
- `onOpenMoodle`, `onSubmitTask(taskId)`, `onSync`, `onThemeChange`, `onNavigate`: handlers de navegação e ação.
