# Change: Construir o faculdoug — central local do aluno Unipampa (GURI + Moodle)

## Why

O aluno da Unipampa usa dois sistemas sem integração:

- **GURI** guarda frequência, cadeiras por semestre e horas ACG/ACEE.
- **Moodle** guarda conteúdos, tarefas, prazos e entregas.

Os dois usam o mesmo login, mas falham juntos em três pontos:

- não avisam quando um prazo vai vencer, quando surge tarefa nova ou quando o professor comenta;
- não separam o semestre atual dos anteriores: o filtro "em andamento" do Moodle mantém cadeiras de 2024 e 2025;
- não mostram as faltas ao lado das tarefas.

A sondagem de 26/11/2026, feita com o login real e só com leitura, confirmou que dá para ler tudo isso por sessão web. O serviço mobile do Moodle está desligado (`enablemobilewebservice: 0`).

## What Changes

Projeto novo (repositório vazio). Sete fases, executadas e auditadas uma por vez:

- **Fase 0 — Fundação:**
  - monorepo TypeScript;
  - sistema visual com tema claro e escuro;
  - shell da aplicação;
  - tela de login animada;
  - servidor local seguro;
  - credencial no chaveiro do sistema;
  - login validado no Moodle;
  - servidor mock da Unipampa para testes.
- **Fase 1 — Moodle:**
  - sincronização a cada 30 minutos;
  - cadeiras separadas por semestre, a partir da categoria;
  - prazos, conteúdos, status e feedback das tarefas, notificações internas;
  - telas Início ("Olá, {nome}"), Cadeiras, Detalhe da cadeira, Calendário e Notificações;
  - serviço de inicialização automática no Windows e no Linux.
- **Fase 2 — GURI:**
  - frequência por cadeira (presenças, faltas e justificadas), histórico de cadeiras e horas ACG/ACEE;
  - semestre atual lido do GURI;
  - vínculo GURI↔Moodle, automático com opção manual;
  - alertas de falta nova e de frequência em risco.
- **Fase 3 — Anotações:** mural de post-its arrastáveis, com cadeira e data opcionais, que aparecem no Calendário e, até a Fase 4, no Detalhe da cadeira (a partir da Fase 5, só no mural). A partir da Fase 5, os post-its com data aparecem também no Início, onde podem ser marcados como feitos.
- **Fase 4 — Entrega de trabalho:** envio de arquivo para tarefa do Moodle pelo próprio app, com confirmação explícita e verificação do resultado.
- **Fase 5 — Port dos designs do aprovador:**
  - landing e login (modal) portados do HTML pronto do aprovador, com dados fictícios e só recursos reais na prévia;
  - telas Início, Cadeiras, Calendário, Horas e Anotações portadas do código pronto, ligadas aos dados reais;
  - sidebar fixa e recolhível no desktop, fundo animado em todas as telas e post-its marcáveis como feitos no Início (emenda F5.9);
  - paleta violeta dos designs nos dois temas.
- **Fase 6 — WhatsApp + Android:**
  - lembretes no WhatsApp pessoal via Baileys, usando um número secundário do aluno;
  - app Android (Capacitor) com sincronização ao abrir e lembretes locais agendados.
- **Teste final de aceitação:** E2E completo no modo mock mais smoke real, só leitura, ao fim da Fase 5. A Fase 6 está adiada por decisão do aprovador e só roda com ordem explícita dele.

## Non-Goals

- Automatizar matrícula, trancamento ou solicitação no GURI. O app só leva ao link do GURI.
- Responder questionário (quiz) ou enviar texto online pelo app. Esses casos abrem no Moodle.
- iOS, servidor hospedado, contas de vários usuários na mesma instalação.
- Notas e médias do GURI e boletim de notas do Moodle. Só a nota que aparece no feedback da tarefa entra.
- Projetar o limite de faltas a partir da carga horária. A relação entre aulas lançadas e horas é desconhecida, então o app mostra a frequência até agora.
- Uso de qualquer marca ou logo da Unipampa.

## Evidence And Scope

| Evidence | Status | Implication |
|---|---|---|
| `tool_mobile_get_public_config` → `enablemobilewebservice: 0` | VERIFIED | Sessão web + `/lib/ajax/service.php`; sem token |
| `token.php` → `invalidlogin` com credencial válida no login web | VERIFIED | Rota de token descartada |
| Login web: `logintoken` + `MoodleSession` + `"sesskey"` no HTML pós-login | VERIFIED | Base do `MoodleClient.login` |
| AJAX OK: cursos por classificação, eventos de ação, calendário, notificações popup, `core_courseformat_get_state`, `core_course_get_updates_since` | VERIFIED | Fontes da Fase 1 |
| AJAX `servicenotavailable`: `core_course_get_contents`, `mod_assign_get_submission_status`, `gradereport_user_get_grade_items` | VERIFIED | Status e feedback de tarefa via HTML de `mod/assign/view.php` |
| `inprogress` = 17 de 28 cursos (inclui 2024/2025); `coursecategory` = `N. SEMESTRE - YYYY` | VERIFIED | Semestre derivado da categoria, nunca da classificação do Moodle |
| Formulário `editsubmission`: `files_filemanager`, `sesskey`, `_qf__mod_assign_submission_form`, repositório `upload` | VERIFIED | Entrega por emulação de formulário é viável |
| Parâmetros de `repository_ajax.php` | INFERRED | Spike de leitura no início da Fase 4 |
| GURI: POST `ptl/sistema/login` → corpo `Location:...pta/painel`; ISO-8859-1; título do painel também "GURI - Login" | VERIFIED | Detectar sessão pelo formulário de login, não pelo título |
| GURI `/pta/diario/` e `/pta/diario/visualizar/<id>` com presença por `img alt` | VERIFIED | Parser de frequência |
| GURI `/pta/painel/meusHorarios/` com ano/semestre atuais selecionados | VERIFIED | Fonte do semestre atual |
| Códigos GURI (`AL0347`) ≠ códigos Moodle (`447686-`); nomes às vezes divergem (`RP VI 2026.2`) | VERIFIED | Vínculo automático por nome + manual |
| Licenças de shadcn/ui, Magic UI, Motion Primitives, Origin UI, dnd-kit, Lenis, cobe (MIT), Paper Shaders (Apache-2.0), GSAP (no-charge) | VERIFIED | Lista de bibliotecas permitidas |
| Aceternity proíbe redistribuir fonte; React Bits (MIT + Commons Clause) permite distribuir como parte do app e proíbe redistribuir os componentes isolados | VERIFIED (LICENSE.md do React Bits relido em 2026-11-27) | Aceternity proibida; React Bits permitido dentro do app, com o aviso de licença |

## Impact

- Affected capabilities (todas novas): `local-runtime`, `visual-system`, `moodle-integration`, `guri-integration`, `academic-dashboard`, `in-app-notifications`, `student-notes`, `assignment-submission`, `landing-page`, `whatsapp-reminders`, `android-app`.
- Affected code: repositório inteiro (greenfield).
- Database/access-policy impact: SQLite local por usuário, em diretório de dados do sistema operacional, fora do repositório.
- Operational impact: serviço de usuário opcional para iniciar o servidor no logon (tarefa agendada no Windows, `systemd --user` no Linux). Nenhum deploy.
- Security: credencial institucional no chaveiro do SO; API local presa a 127.0.0.1, com validação de Host e Origin; credencial do WhatsApp em diretório de dados fora do repositório.
