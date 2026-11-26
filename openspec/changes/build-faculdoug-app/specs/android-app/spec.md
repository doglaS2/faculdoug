## ADDED Requirements

### Requirement: Android Build From Shared Core

O sistema SHALL gerar um APK Android (Capacitor 7) a partir da mesma interface web, com `VITE_RUNTIME=mobile`, e SHALL executar no aparelho o mesmo `packages/core`, com `CapacitorHttpClient`, `CapacitorDbAdapter` e `SecureCredentialStore`.

#### Scenario: APK gerado

- **WHEN** o usuário roda `pnpm --filter mobile build:apk` com o JDK 21 e o Android SDK instalados
- **THEN** o APK de debug existe em `apps/mobile/android/app/build/outputs/apk/debug/`

#### Scenario: Login real no aparelho

- **GIVEN** o APK instalado no celular do aprovador
- **WHEN** ele faz login com a matrícula e a senha
- **THEN** o Início mostra as cadeiras e os prazos reais

### Requirement: Mobile Sync And Local Reminders

O app SHALL sincronizar ao abrir e ao retomar (se a última execução tiver mais de 15 minutos) e por pull-to-refresh. Após cada sincronização, o app SHALL reagendar notificações locais em `dueAt - 72h` e `dueAt - 24h` para cada prazo pendente futuro (máximo de 50) e SHALL disparar notificação local imediata para as notificações internas novas dos kinds `new_assignment`, `feedback`, `attendance_risk` e `new_absence`.

#### Scenario: Lembrete com app fechado

- **GIVEN** um prazo daqui a 30 h, sincronizado
- **WHEN** o app é fechado e passam 6 h
- **THEN** o Android exibe a notificação local do lembrete de 24 h, com até 15 minutos de tolerância

### Requirement: Mobile Scope Limits

O app Android MUST NOT conter a landing, o WhatsApp, o autostart ou a entrega de trabalho (`getSubmissionForm` devolve `supported:false` e a interface mostra só "Abrir no Moodle"). A rota `/` SHALL levar a `/login` ou a `/app`. O app SHALL pedir a permissão `POST_NOTIFICATIONS` no primeiro login.

#### Scenario: Abertura

- **GIVEN** nenhuma sessão salva
- **WHEN** o app abre
- **THEN** a tela de login aparece

#### Scenario: Sair no celular

- **GIVEN** lembretes locais agendados
- **WHEN** o usuário sai e apaga os dados
- **THEN** todos os agendamentos são cancelados, e o banco e a credencial são apagados

#### Scenario: Entrega indisponível no celular

- **WHEN** o usuário abre uma tarefa no app Android
- **THEN** aparece só "Abrir no Moodle", sem o botão "Entregar"
