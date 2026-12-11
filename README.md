# faculdoug

faculdoug junta, num lugar só, o que o aluno da Unipampa usa no **GURI** e no **Moodle**. Você vê
frequência, prazos, entregas, horas complementares e a grade curricular numa tela só, sem trocar de aba.
Cada aluno clona o repositório e roda o app na própria máquina. Não existe servidor hospedado, e os
seus dados ficam com você.

> **Aviso:** projeto independente de um aluno. **Não é um sistema oficial da Unipampa.**

![Página inicial do faculdoug](docs/screenshots/landing.png)

## O que ele faz

- **Início:** o prazo mais próximo, a frequência de cada cadeira, as horas complementares e a semana.
- **Cadeiras:** conteúdos, tarefas e frequência de cada cadeira, com entrega de trabalhos direto pelo app.
- **Calendário e anotações:** prazos do Moodle e as suas anotações, por dia.
- **Grade curricular:** o que você já cursou, o que está cursando e o que cada cadeira tranca.
- **Notificações:** avisos de prazos e novidades do Moodle.
- **Conta Google (opcional):** e-mail, agenda e chat da Unipampa dentro do app.
- **VPS (opcional):** rodar numa máquina na nuvem, para abrir pelo celular e por outro computador.

![Início](docs/screenshots/inicio.png)

![Grade curricular](docs/screenshots/grade.png)

As telas acima usam dados fictícios.

## Como rodar

Você precisa do [Node.js 24](https://nodejs.org/) e do [pnpm 10](https://pnpm.io/).

```bash
git clone --branch main https://github.com/doglaS2/faculdoug.git
cd faculdoug
pnpm install
pnpm build
pnpm start
```

O app abre em `http://127.0.0.1:4317`. Entre com a sua matrícula e a sua senha da Unipampa.

O [guia de configuração](docs/guia-de-configuracao.md) explica todo o resto: onde ficam os seus dados e
o que fica guardado, como conectar a conta Google, como rodar numa VPS e como desenvolver e testar.

## Contribuindo

Issues e pull requests são bem-vindos. A `main` é a versão estável e o desenvolvimento acontece na `dev`.

1. Faça um fork e crie uma branch a partir da `dev`.
2. Antes de abrir o PR, rode `pnpm lint`, `pnpm typecheck` e `pnpm test`. Os testes nunca acessam o Moodle, o
   GURI ou o Google reais: tudo roda contra um servidor mock com dados fictícios.
3. Abra o PR para a `dev`, com título no formato [Conventional Commits](https://www.conventionalcommits.org/pt-br/)
   (por exemplo, `fix(web): corrigir o filtro da grade`), e preencha o
   [modelo de PR](.github/pull_request_template.md), que aparece sozinho ao abrir.
4. A CI roda os mesmos testes no PR. Com ela verde, o mantenedor revisa e faz o merge na `dev`, e depois leva a
   `dev` para a `main`.

Veja a seção "Desenvolvimento" do guia para rodar o mock e os testes E2E.

## Licença

MIT. Veja [LICENSE](LICENSE).
