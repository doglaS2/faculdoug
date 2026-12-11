// Termos de uso, versão 1 (design §8.3 e §19 da change add-multi-user-sessions). O texto é normativo: mudar qualquer
// parágrafo exige versão nova, e cada aluno aceita de novo antes de continuar.
export const TERMS_VERSION = '1';

export interface TermsParagraph {
  title: string | null;
  body: string;
}

export const TERMS_TEXT: readonly TermsParagraph[] = [
  {
    title: null,
    body: 'O faculdoug é um projeto de aluno, não é um sistema oficial da Unipampa. Ele junta num lugar só os seus dados do GURI, do Moodle e, se você quiser, do seu Google institucional.',
  },
  {
    title: 'Sua senha.',
    body: 'O faculdoug não guarda a sua senha. Ela é usada só no momento em que você entra, para abrir uma sessão no Moodle e no GURI, e é descartada logo depois. O que fica guardado são essas sessões, cifradas. Elas expiram sozinhas depois de algumas horas sem uso, e então o faculdoug pede que você entre de novo.',
  },
  {
    title: 'O que fica guardado.',
    body: 'Uma cópia dos seus dados acadêmicos (cadeiras, tarefas, prazos, frequência, histórico, horas complementares), as suas anotações e links, e, se você conectar o Google, uma cópia dos seus e-mails, conversas do Chat e eventos da Agenda. Esses dados ficam num arquivo só seu, separado dos outros alunos, num servidor mantido por um aluno. Outros alunos nunca veem os seus dados.',
  },
  {
    title: 'O administrador.',
    body: 'A área de administração mostra só a lista de matrículas cadastradas, com a data de cadastro e do último acesso, e permite excluir uma conta. Ela não mostra nenhum dado seu. Quem mantém o servidor tem acesso técnico à máquina e, por isso, poderia ler os arquivos guardados nela; as sessões do Moodle, do GURI e do Google ficam cifradas.',
  },
  {
    title: 'Exclusão.',
    body: 'Você pode apagar tudo a qualquer momento em Configurações, no botão "Sair e apagar dados". Se você ficar 180 dias sem entrar, a sua conta e todos os seus dados são apagados automaticamente. Dados apagados não podem ser recuperados.',
  },
  {
    title: 'Envio de trabalhos e mensagens.',
    body: 'O faculdoug só envia trabalhos no Moodle, e-mails ou mensagens no Chat quando você pede, na hora.',
  },
  {
    title: 'Mudanças.',
    body: 'Se estes termos mudarem, o faculdoug pede que você leia e aceite de novo antes de continuar.',
  },
];
