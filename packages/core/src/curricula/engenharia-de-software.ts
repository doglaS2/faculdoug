// Engenharia de Software: Anexo A de design.md (add-multi-course-curricula).
// Fonte: PPC 2018, atualização 18.4.4 (abril de 2025), https://dspace.unipampa.edu.br/bitstream/riu/100/16/PPC%20Engenharia%20Software%20.pdf
// Pré-requisito fica fora quando não pôde ser lido com certeza no PPC (design §2.2).
import type { AreaMeta, Curriculum } from './types';

/** Os cinco eixos aprovados da grade de ES (design §6.1). */
export const ES_AREAS: Record<string, AreaMeta> = {
  math: { label: 'Fundamentos da Matemática', short: 'Matemática', color: 'var(--area-math)' },
  comp: { label: 'Fundamentos da Computação', short: 'Computação', color: 'var(--area-comp)' },
  es: { label: 'Engenharia de Software', short: 'Eng. de Software', color: 'var(--area-es)' },
  prof: { label: 'Contexto Profissional', short: 'Contexto Prof.', color: 'var(--area-prof)' },
  undef: { label: 'Não Definido', short: 'CCCGs', color: 'var(--area-undef)' },
};

export const ENGENHARIA_DE_SOFTWARE: Curriculum = {
  slug: 'engenharia-de-software',
  displayName: 'Engenharia de Software',
  emec: '1103689',
  areas: ES_AREAS,
  components: [
    { code: 'AL0324', name: 'Lógica Matemática', area: 'math', prereqs: [] },
    { code: 'AL0325', name: 'Matemática Discreta', area: 'math', prereqs: [] },
    { code: 'AL0323', name: 'Algoritmos e Programação', area: 'comp', prereqs: [] },
    { code: 'AL0326', name: 'Resolução de Problemas I', area: 'es', prereqs: [] },
    { code: 'AL0327', name: 'Banco de Dados', area: 'comp', prereqs: [] },
    { code: 'AL0330', name: 'Programação Orientada a Objetos', area: 'comp', prereqs: ['AL0323'] },
    { code: 'AL0331', name: 'Resolução de Problemas II', area: 'comp', prereqs: ['AL0323'] },
    { code: 'AL0329', name: 'Interação Humano-Computador', area: 'es', prereqs: [] },
    { code: 'AL0328', name: 'Computação e Sociedade', area: 'prof', prereqs: [] },
    { code: 'AL0333', name: 'Arquitetura e Organização de Computadores', area: 'comp', prereqs: [] },
    { code: 'AL0334', name: 'Estruturas de Dados', area: 'comp', prereqs: ['AL0323'] },
    { code: 'AL0336', name: 'Linguagens Formais', area: 'comp', prereqs: [] },
    { code: 'AL0332', name: 'Análise e Projeto de Software', area: 'es', prereqs: [] },
    { code: 'AL0337', name: 'Resolução de Problemas III', area: 'es', prereqs: ['AL0323'] },
    { code: 'AL0335', name: 'Inovação e Criatividade', area: 'prof', prereqs: [] },
    { code: 'AL0022', name: 'Probabilidade e Estatística', area: 'math', prereqs: [] },
    { code: 'AL0338', name: 'Análise e Projeto de Algoritmos', area: 'comp', prereqs: ['AL0334'] },
    { code: 'AL0341', name: 'Sistemas Operacionais', area: 'comp', prereqs: [] },
    { code: 'AL0340', name: 'Processo e Qualidade de Software', area: 'es', prereqs: [] },
    { code: 'AL0343', name: 'Resolução de Problemas IV', area: 'es', prereqs: ['AL0330', 'AL0332'] },
    { code: 'AL0342', name: 'Verificação e Validação', area: 'es', prereqs: [] },
    { code: 'AL0344', name: 'Redes de Computadores', area: 'comp', prereqs: [] },
    { code: 'AL0345', name: 'Medição e Análise', area: 'es', prereqs: [] },
    {
      code: 'AL0346',
      name: 'Resolução de Problemas V',
      area: 'es',
      prereqs: ['AL0326', 'AL0330', 'AL0332', 'AL0331'],
    },
    { code: 'AL0104', name: 'Administração e Empreendedorismo', area: 'prof', prereqs: [] },
    { code: 'AL0339', name: 'Metodologia da Pesquisa Acadêmica', area: 'es', prereqs: [] },
    {
      code: 'AL0347',
      name: 'Resolução de Problemas VI',
      area: 'es',
      prereqs: ['AL0326', 'AL0330', 'AL0332', 'AL0331'],
    },
    { code: 'AL0125', name: 'Engenharia Econômica', area: 'prof', prereqs: [] },
    { code: 'AL0348', name: 'Ética e Legislação em Computação', area: 'prof', prereqs: [] },
    { code: 'AL0350', name: 'Trabalho de Conclusão de Curso I', area: 'es', prereqs: ['AL0339'] },
    { code: 'AL0349', name: 'Teoria da Computação', area: 'comp', prereqs: ['AL0325'] },
    { code: 'AL0351', name: 'Trabalho de Conclusão de Curso II', area: 'es', prereqs: ['AL0350'] },
    { code: 'AL0352', name: 'Estágio Obrigatório', area: 'prof', prereqs: [] },
  ],
  cccgSlots: [5, 6, 7, 8],
  shortcuts: [
    { code: 'AL0330', label: 'Testar POO' },
    { code: 'AL0334', label: 'Testar Estruturas' },
    { code: 'AL0326', label: 'Testar RP I' },
  ],
  acgMinimum: 36,
  acgGroupIIINote: 'não obrigatório: a Unipampa Cidadã já cobre',
  offerByParity: true,
};
