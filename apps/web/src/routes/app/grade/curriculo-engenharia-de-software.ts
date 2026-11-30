// Grade curricular de Engenharia de Software, copiada como está de docs/designs/grade-curricular/grade_curricular.html
// (design.md §13.4 item 11). Dados fixos no cliente, sem chamada à API, porque a grade não muda. Limitação: só
// existe a grade deste curso; outros cursos ficam para uma mudança futura.

export type AreaId = 'math' | 'comp' | 'es' | 'prof' | 'undef';

export const AREAS: Record<AreaId, { label: string; short: string; color: string }> = {
  math: { label: 'Fundamentos da Matemática', short: 'Matemática', color: 'var(--area-math)' },
  comp: { label: 'Fundamentos da Computação', short: 'Computação', color: 'var(--area-comp)' },
  es: { label: 'Engenharia de Software', short: 'Eng. de Software', color: 'var(--area-es)' },
  prof: { label: 'Contexto Profissional', short: 'Contexto Prof.', color: 'var(--area-prof)' },
  undef: { label: 'Não Definido', short: 'CCCGs', color: 'var(--area-undef)' },
};

export interface CurriculumCourse {
  id: string;
  name: string;
  sem: number;
  area: AreaId;
  prereqs: string[];
}

export const COURSES: CurriculumCourse[] = [
  // 1º Semestre (Ímpar)
  { id: 'lm', name: 'Lógica Matemática', sem: 1, area: 'math', prereqs: [] },
  { id: 'md', name: 'Matemática Discreta', sem: 1, area: 'math', prereqs: [] },
  { id: 'ap', name: 'Algoritmos e Programação', sem: 1, area: 'comp', prereqs: [] },
  { id: 'rp1', name: 'Resolução de Problemas I', sem: 1, area: 'es', prereqs: [] },
  // 2º Semestre (Par)
  { id: 'bd', name: 'Banco de Dados', sem: 2, area: 'comp', prereqs: [] },
  { id: 'poo', name: 'Programação Orientada a Objetos', sem: 2, area: 'comp', prereqs: ['ap'] },
  { id: 'rp2', name: 'Resolução de Problemas II', sem: 2, area: 'es', prereqs: [] },
  { id: 'ihc', name: 'Interação Humano-Computador', sem: 2, area: 'es', prereqs: [] },
  { id: 'cs', name: 'Computação e Sociedade', sem: 2, area: 'prof', prereqs: [] },
  // 3º Semestre (Ímpar)
  { id: 'aoc', name: 'Arquitetura e Organização de Computadores', sem: 3, area: 'comp', prereqs: [] },
  { id: 'ed', name: 'Estruturas de Dados', sem: 3, area: 'comp', prereqs: ['poo'] },
  { id: 'lf', name: 'Linguagens Formais', sem: 3, area: 'comp', prereqs: [] },
  { id: 'aps', name: 'Análise e Projeto de Software', sem: 3, area: 'es', prereqs: ['poo'] },
  { id: 'rp3', name: 'Resolução de Problemas III', sem: 3, area: 'es', prereqs: ['rp1'] },
  { id: 'ic', name: 'Inovação e Criatividade', sem: 3, area: 'prof', prereqs: [] },
  // 4º Semestre (Par)
  { id: 'pe', name: 'Probabilidade e Estatística', sem: 4, area: 'math', prereqs: [] },
  { id: 'apa', name: 'Análise e Projeto de Algoritmo', sem: 4, area: 'comp', prereqs: ['ed'] },
  { id: 'so', name: 'Sistemas Operacionais', sem: 4, area: 'comp', prereqs: [] },
  { id: 'pqs', name: 'Processo e Qualidade de Software', sem: 4, area: 'es', prereqs: [] },
  { id: 'rp4', name: 'Resolução de Problemas IV', sem: 4, area: 'es', prereqs: ['rp2', 'aps'] },
  { id: 'vv', name: 'Verificação e Validação', sem: 4, area: 'es', prereqs: [] },
  // 5º Semestre (Ímpar)
  { id: 'rc', name: 'Redes de Computadores', sem: 5, area: 'comp', prereqs: [] },
  { id: 'ma', name: 'Medição e Análise', sem: 5, area: 'es', prereqs: [] },
  { id: 'rp5', name: 'Resolução de Problemas V', sem: 5, area: 'es', prereqs: ['rp1', 'rp2', 'poo', 'aps'] },
  { id: 'ae', name: 'Administração e Empreendedorismo', sem: 5, area: 'prof', prereqs: [] },
  { id: 'cccg5', name: 'CCCGs', sem: 5, area: 'undef', prereqs: [] },
  // 6º Semestre (Par)
  { id: 'mpa', name: 'Metodologia da Pesquisa Acadêmica', sem: 6, area: 'es', prereqs: [] },
  { id: 'rp6', name: 'Resolução de Problemas VI', sem: 6, area: 'es', prereqs: ['rp1', 'rp2', 'poo', 'aps'] },
  { id: 'cccg6', name: 'CCCGs', sem: 6, area: 'undef', prereqs: [] },
  // 7º Semestre (Ímpar)
  { id: 'ee', name: 'Engenharia Econômica', sem: 7, area: 'prof', prereqs: [] },
  { id: 'el', name: 'Ética e Legislação', sem: 7, area: 'prof', prereqs: [] },
  { id: 'tcc1', name: 'Trabalho de Conclusão de Curso I', sem: 7, area: 'es', prereqs: [] },
  { id: 'cccg7', name: 'CCCGs', sem: 7, area: 'undef', prereqs: [] },
  // 8º Semestre (Par)
  { id: 'tc', name: 'Teoria da Computação', sem: 8, area: 'comp', prereqs: ['md'] },
  { id: 'tcc2', name: 'Trabalho de Conclusão de Curso II', sem: 8, area: 'es', prereqs: ['tcc1'] },
  { id: 'cccg8', name: 'CCCGs', sem: 8, area: 'undef', prereqs: [] },
  // 9º Semestre (Ímpar)
  { id: 'eo', name: 'Estágio Obrigatório', sem: 9, area: 'prof', prereqs: [] },
];

export const byId = new Map(COURSES.map((c) => [c.id, c]));

export const dependentsMap = new Map<string, string[]>();
for (const c of COURSES) {
  for (const p of c.prereqs) {
    if (!dependentsMap.has(p)) dependentsMap.set(p, []);
    dependentsMap.get(p)!.push(c.id);
  }
}

export interface Edge {
  from: string;
  to: string;
  kind: 'prereq' | 'blocks' | 'ambient';
}

/** Pré-requisitos (em cadeia, para trás) e o que a cadeira tranca (em cascata, para frente), como no .html. */
export function getChain(selectedId: string | null): {
  ancestors: Set<string>;
  descendants: Set<string>;
  edges: Edge[];
} {
  const ancestors = new Set<string>();
  const descendants = new Set<string>();
  const edges: Edge[] = [];
  if (!selectedId || !byId.has(selectedId)) return { ancestors, descendants, edges };

  const seenEdge = new Set<string>();
  const upQueue = [selectedId];
  while (upQueue.length) {
    const cur = upQueue.shift()!;
    const node = byId.get(cur);
    if (!node) continue;
    for (const p of node.prereqs) {
      const ek = `${p}->${cur}:prereq`;
      if (!seenEdge.has(ek)) {
        seenEdge.add(ek);
        edges.push({ from: p, to: cur, kind: 'prereq' });
      }
      if (!ancestors.has(p)) {
        ancestors.add(p);
        upQueue.push(p);
      }
    }
  }

  const downQueue = [selectedId];
  while (downQueue.length) {
    const cur = downQueue.shift()!;
    for (const d of dependentsMap.get(cur) ?? []) {
      const ek = `${cur}->${d}:blocks`;
      if (!seenEdge.has(ek)) {
        seenEdge.add(ek);
        edges.push({ from: cur, to: d, kind: 'blocks' });
      }
      if (!descendants.has(d)) {
        descendants.add(d);
        downQueue.push(d);
      }
    }
  }
  return { ancestors, descendants, edges };
}
