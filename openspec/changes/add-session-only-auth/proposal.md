## Why

O faculdoug guarda a senha institucional do aluno para entrar sozinho no Moodle e no GURI quando a sessão expira (`apps/server/src/credentials.ts:64-72`, `packages/core/src/moodle/client.ts:99-107`, `packages/core/src/guri/client.ts:67-75`). Na VPS ela fica num cofre cifrado cuja chave mora na mesma máquina. O professor responsável condicionou a hospedagem na VM do campus a parar de guardar senhas e guardar só sessões. Esta change faz isso na instalação atual (um aluno, VPS), primeiro passo antes da change multiusuário.

## What Changes

- O login usa a senha uma vez, entra no Moodle **e** no GURI e a descarta. O servidor guarda só os cookies de sessão, cifrados no mesmo cofre de hoje.
- As sessões são restauradas depois de reinício ou deploy, sem senha.
- Não existe mais re-login automático. Sessão expirada pausa a fonte com o novo código `session_expired`, cria aviso no sino e banner com "Entrar de novo". **BREAKING** para quem dependia do re-login silencioso.
- Falha de transporte (5xx, HTML no lugar de JSON) deixa de ser confundida com sessão expirada.
- O login informa o resultado por sistema e aceita entrar com um dos dois fora do ar, avisando o aluno.
- A entrega de trabalho com sessão expirada pede a senha dentro do próprio diálogo e continua com o mesmo arquivo.
- Novo botão "Sair", que encerra as sessões e mantém os dados.
- A rota `POST /api/sync/resume` sai; captcha passa a pedir login de novo.
- A senha antiga guardada é apagada na primeira inicialização.
- `smoke:live` passa a usar a sessão salva, sem senha.

## Non-Goals

- Multiusuário, conta do app, termos de uso, administrador, chave mestra, cliente Google Web (change seguinte, multiusuário).
- Remover o chaveiro do sistema e o modo `memory` (a change multiusuário remove).
- Backup de dados.

## Evidence And Scope

| Evidência | Status | Implicação |
|---|---|---|
| Moodle: sessão parada expira em 14400 s; `GET /moodle/my/` só com o cookie devolve `sesskey` e `userId` iguais aos do login; `logout.php` encerra só aquela sessão (VPS, 2026-12-10) | VERIFIED | Restaurar sem senha é possível; o sync de 30 min mantém a sessão |
| GURI: sessão parada viva em 300 min; jar serializado restaurado num cliente novo funciona; `ptl/sistema/logout` não invalidou a sessão numa medição | VERIFIED | Keep-alive do sync basta; o logout do GURI é melhor esforço |
| Sessões vivas por 18 h com uso a cada 30 min; sessões concorrentes aceitas | VERIFIED | Sem keep-alive extra |
| Cookies só em memória (`packages/core/src/http/fetch-client.ts:38`; `http/types.ts:22-25`) | VERIFIED | Exportar e importar o jar é novo |
| `POST /api/session` só entra no Moodle (`apps/server/src/routes/session.ts:31`) | VERIFIED | O login passa a entrar nos dois |
| `SessionExpired` não pausa (`packages/core/src/sync/engine.ts:55`, `:79-84`) | VERIFIED | Novo `AuthCode` |
| `ajax()` trata corpo não-JSON como sessão expirada (`packages/core/src/moodle/client.ts:74-81`) | VERIFIED | Sem re-login isso viraria pausa; passa a ser falha de transporte |

## Impact

- Capability nova: `unipampa-session`.
- Código: `packages/core` (http, moodle, guri, sync, errors, notificações, api-types), `apps/server` (credentials, context, scheduler, rotas session/sync/assignments, smoke-live), `apps/web` (login, banners, entrega, configurações, api), `packages/mock-unipampa`, docs.
- Banco: nenhuma migração.
- Operação: sai pelo deploy automático, sem mudança de unidade systemd. O operador entra uma vez depois do deploy.
