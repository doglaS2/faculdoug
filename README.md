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
a sua senha, como conectar a conta Google, como rodar numa VPS e como desenvolver e testar.

## Contribuindo

A `main` é a versão estável. O desenvolvimento acontece na `dev`: abra o seu PR para a `dev`.

Issues e pull requests são bem-vindos. Antes de abrir um PR, rode `pnpm lint`, `pnpm typecheck` e
`pnpm test`. Os testes nunca acessam o Moodle, o GURI ou o Google reais: tudo roda contra um servidor
mock com dados fictícios. Veja a seção "Desenvolvimento" do guia.

## Licença

MIT. Veja [LICENSE](LICENSE).
