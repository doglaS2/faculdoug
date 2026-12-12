// Dado fixo por curso (design.md §6.1 de add-multi-course-curricula).

/** `color` é o nome de um token CSS do web (`var(--area-*)`). O core só carrega o texto. */
export interface AreaMeta {
  label: string;
  short: string;
  color: string;
}

export interface CurriculumComponent {
  code: string;
  name: string;
  area?: string;
  prereqs: string[];
}

export interface Curriculum {
  /** 'engenharia-de-software' etc. */
  slug: string;
  /** Texto do selo. */
  displayName: string;
  /** Código e-MEC do PPC vigente. */
  emec: string;
  /** null = legenda por categoria (design §6.3). */
  areas: Record<string, AreaMeta> | null;
  /** Ordem do anexo. */
  components: CurriculumComponent[];
  /** Um item por caixa CCCG, com o semestre. */
  cccgSlots: number[];
  shortcuts: { code: string; label: string }[];
  /** Mínimo nos grupos I, II e IV. */
  acgMinimum: number;
  acgGroupIIINote: string;
  /** true só em ES: a grade mostra "Ímpar/Par" e "Oferta Ímpar/Par" (design §6.4). */
  offerByParity: boolean;
}

export interface CurriculumMatch {
  curriculum: Curriculum;
  matchedBy: 'emec' | 'codes';
}
