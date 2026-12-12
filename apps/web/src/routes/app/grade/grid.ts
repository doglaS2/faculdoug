// Grade montada a partir da Integralização do aluno e do currículo casado (design.md §6.3 de
// add-multi-course-curricula). Caixas, nomes do GURI e semestres vêm de `/api/academic`; pré-requisitos,
// vagas de CCCG, áreas de ES, nomes do PPC e atalhos vêm de `@faculdoug/core` (`curricula/`).
import {
  findCurriculum,
  gradeCodes,
  type AcademicComponent,
  type AcademicRecordResponse,
  type AreaMeta,
  type Curriculum,
  type CurriculumMatch,
} from '@faculdoug/core';

export interface GridBox {
  id: string;
  code: string | null;
  name: string;
  sem: number;
  area: string;
  prereqs: string[];
  component: AcademicComponent | null;
}

export interface Grid {
  boxes: GridBox[];
  semesters: number[];
  areas: Record<string, AreaMeta>;
  showAreaFilters: boolean;
  byId: Map<string, GridBox>;
  dependentsMap: Map<string, string[]>;
  shortcuts: { id: string; label: string }[];
  showOffer: boolean;
}

export interface Edge {
  from: string;
  to: string;
  kind: 'prereq' | 'blocks' | 'ambient';
}

/** Legenda por categoria do GURI, nas cores aprovadas, para os cursos sem áreas próprias. */
export const CATEGORY_AREAS: Record<'obrigatoria' | 'estagio' | 'tcc' | 'undef', AreaMeta> = {
  obrigatoria: { label: 'Componentes obrigatórios', short: 'Obrigatórias', color: 'var(--area-comp)' },
  estagio: { label: 'Estágio obrigatório', short: 'Estágio', color: 'var(--area-prof)' },
  tcc: { label: 'Trabalho de Conclusão de Curso', short: 'TCC', color: 'var(--area-es)' },
  undef: { label: 'Não Definido', short: 'CCCGs', color: 'var(--area-undef)' },
};

/** `findCurriculum(data.course, gradeCodes(data.components))`; `null` sem `data`. */
export function matchCurriculum(data: AcademicRecordResponse | undefined): CurriculumMatch | null {
  return data ? findCurriculum(data.course, gradeCodes(data.components)) : null;
}

export function buildGrid(components: AcademicComponent[], curriculum: Curriculum | null): Grid {
  // 1. Componentes da grade: o critério de `gradeCodes`, na ordem da resposta.
  const codes = new Set(gradeCodes(components));
  const own = new Map((curriculum?.components ?? []).map((c, i) => [c.code, { ...c, index: i }]));
  const listed: { box: GridBox; rank: number }[] = [];
  for (const [i, c] of components.entries()) {
    if (!codes.delete(c.code)) continue;
    const known = own.get(c.code);
    const area = !curriculum ? 'undef' : curriculum.areas ? (known?.area ?? 'undef') : c.kind;
    listed.push({
      // Ordem no semestre: primeiro as do currículo (ordem do anexo), depois as outras (ordem da resposta).
      rank: known ? known.index : own.size + i,
      box: { id: c.code, code: c.code, name: known?.name ?? c.name, sem: c.idealSem!, area, prereqs: [], component: c },
    });
  }
  const boxCodes = new Set(listed.map((l) => l.box.id));
  for (const { box } of listed) box.prereqs = (own.get(box.id)?.prereqs ?? []).filter((p) => boxCodes.has(p));
  listed.sort((a, b) => a.box.sem - b.box.sem || a.rank - b.rank);

  // 5. Vagas de CCCG: só com currículo e com ao menos uma caixa; ficam por último no semestre.
  const boxes = listed.map((l) => l.box);
  if (curriculum && boxes.length > 0) {
    const perSem = new Map<number, number>();
    for (const sem of curriculum.cccgSlots) {
      const n = (perSem.get(sem) ?? 0) + 1;
      perSem.set(sem, n);
      boxes.push({ id: `cccg-${sem}-${n}`, code: null, name: 'CCCGs', sem, area: 'undef', prereqs: [], component: null });
    }
    boxes.sort((a, b) => a.sem - b.sem);
  }

  // 7. Colunas de 1 até o maior semestre, sem pular.
  const maxSem = Math.max(0, ...boxes.map((b) => b.sem));
  const semesters = Array.from({ length: maxSem }, (_, i) => i + 1);

  // 8. Legenda e filtros.
  let areas: Record<string, AreaMeta>;
  if (curriculum?.areas) areas = curriculum.areas;
  else if (curriculum) {
    const used = new Set(boxes.map((b) => b.area));
    areas = Object.fromEntries(Object.entries(CATEGORY_AREAS).filter(([key]) => used.has(key)));
  } else areas = { undef: CATEGORY_AREAS.undef };

  // 9. Mapas.
  const byId = new Map(boxes.map((b) => [b.id, b]));
  const dependentsMap = new Map<string, string[]>();
  for (const b of boxes) {
    for (const p of b.prereqs) {
      if (!dependentsMap.has(p)) dependentsMap.set(p, []);
      dependentsMap.get(p)!.push(b.id);
    }
  }

  return {
    boxes,
    semesters,
    areas,
    showAreaFilters: curriculum !== null,
    byId,
    dependentsMap,
    // 10. Atalhos cujo código é uma caixa, na ordem do anexo.
    shortcuts: (curriculum?.shortcuts ?? []).filter((s) => boxCodes.has(s.code)).map((s) => ({ id: s.code, label: s.label })),
    // 11. Oferta Ímpar/Par só no curso que a declara (ES).
    showOffer: curriculum?.offerByParity ?? false,
  };
}

/**
 * Seleção e filtro válidos para a grade atual. Depois de um novo sync, a cadeira selecionada pode ter saído
 * da grade e a área filtrada pode não existir mais (ou o curso não ter filtros); nesses casos volta ao neutro.
 */
export function reconcileSelection(
  grid: Grid,
  selectedId: string | null,
  areaFilter: string,
): { selectedId: string | null; areaFilter: string } {
  return {
    selectedId: selectedId !== null && !grid.byId.has(selectedId) ? null : selectedId,
    areaFilter:
      areaFilter !== 'all' && (!grid.showAreaFilters || !Object.hasOwn(grid.areas, areaFilter)) ? 'all' : areaFilter,
  };
}

/** Pré-requisitos (em cadeia, para trás) e o que a cadeira tranca (em cascata, para frente). */
export function getChain(
  grid: Grid,
  selectedId: string | null,
): { ancestors: Set<string>; descendants: Set<string>; edges: Edge[] } {
  const ancestors = new Set<string>();
  const descendants = new Set<string>();
  const edges: Edge[] = [];
  if (!selectedId || !grid.byId.has(selectedId)) return { ancestors, descendants, edges };

  const seenEdge = new Set<string>();
  const upQueue = [selectedId];
  while (upQueue.length) {
    const cur = upQueue.shift()!;
    const node = grid.byId.get(cur);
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
    for (const d of grid.dependentsMap.get(cur) ?? []) {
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
