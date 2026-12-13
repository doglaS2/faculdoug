import { classifyHourGroup, type AcademicAttempt, type AcademicComponent, type AcademicTotal, type Curriculum } from '@faculdoug/core';
import { ArrowUpRight, Award, CheckCircle2, Hourglass, X, XCircle } from 'lucide-react';
import { useState } from 'react';
import { usePauseCloud } from '@/components/app/CloudBackdrop';
import { HtmlDialog, HtmlDialogClose, HtmlDialogDescription, HtmlDialogTitle } from '@/components/app/HtmlDialog';
import { NumberTicker } from '@/components/magicui/number-ticker';
import {
  mapHourCategories,
  mapHourRequests,
  statusKind,
  summarizeHours,
  type HourRequestItem,
  type HourTone,
} from '@/lib/hours';
import { useAcademic, useHours } from '@/lib/queries';
import { matchCurriculum } from './grade/grid';

// Horas copiado de docs/designs/horas/horas.html (design.md §13.4, emenda F5.6), com as adaptações de §13.4
// item 1 ("Horas"): ícone sempre Award, cards sem seleção, sem os chips de filtro e sem categoria e semestre por
// solicitação. A moldura fica no AppShell.

export const GURI_HOURS_URL = 'https://guri.unipampa.edu.br/pta/aproveitamento';

function toneVar(tone: HourTone): string {
  if (tone === 'success') return 'var(--success)';
  if (tone === 'primary') return 'var(--primary)';
  if (tone === 'accent2') return 'var(--accent-2)';
  if (tone === 'warning') return 'var(--warning)';
  return 'var(--text-muted)';
}

function statusTone(status: string): string {
  const kind = statusKind(status);
  if (kind === 'Deferido') return 'var(--success)';
  if (kind === 'Em análise') return 'var(--warning)';
  return 'var(--danger)';
}

function statusIcon(status: string) {
  const kind = statusKind(status);
  if (kind === 'Deferido') return CheckCircle2;
  if (kind === 'Em análise') return Hourglass;
  return XCircle;
}

// ---------- Blocos do histórico acadêmico (design §8.2 de add-academic-record), acima do conteúdo do .html ----------

type AcademicTotalKey = NonNullable<AcademicTotal['key']>;

const GRADUATION_ROWS: readonly [AcademicTotalKey, string][] = [
  ['acg', 'Atividades complementares (ACG)'],
  ['acee', 'Extensão – Unipampa Cidadã (ACEE)'],
  ['cccg', 'Cadeiras complementares (CCCG)'],
  ['obrigatorias', 'Cadeiras obrigatórias'],
  ['tcc', 'TCC'],
  ['estagio', 'Estágio obrigatório'],
];

const pctOf = (completed: number, required: number) => (required <= 0 ? 100 : Math.min(100, Math.round((completed / required) * 100)));
const formatGrade = (grade: number) => `Média ${grade.toFixed(2).replace('.', ',')}`;

function GraduationProgress({ totals }: { totals: AcademicTotal[] }) {
  const byKey = new Map(totals.filter((t) => t.key !== null).map((t) => [t.key!, t]));
  // ACEE soma todos os totais `acee` (Unipampa Cidadã e, em alguns cursos, Unipampa na Comunidade; design §6.7
  // de add-multi-course-curricula).
  const acee = totals.filter((t) => t.key === 'acee');
  const rows = GRADUATION_ROWS.flatMap(([key, label]): { key: AcademicTotalKey; label: string; required: number; completed: number }[] => {
    if (key === 'acee') {
      if (acee.length === 0) return [];
      return [
        {
          key,
          label: acee.length > 1 ? 'Extensão – Unipampa Cidadã e na Comunidade (ACEE)' : label,
          required: acee.reduce((acc, t) => acc + t.required, 0),
          completed: acee.reduce((acc, t) => acc + t.completed, 0),
        },
      ];
    }
    const t = byKey.get(key);
    return t ? [{ ...t, key, label }] : [];
  });
  const acev = byKey.get('acev');
  const required = rows.reduce((acc, r) => acc + r.required, 0);
  const completed = rows.reduce((acc, r) => acc + r.completed, 0);
  return (
    <section data-graduation aria-labelledby="graduation-title" className="glass-surface space-y-4 rounded-[14px] p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="graduation-title" className="text-[18px] font-semibold" style={{ color: 'var(--text)' }}>
          Pra se formar
        </h2>
        {rows.length > 0 ? (
          <p data-graduation-total className="text-[14px] font-semibold tabular-nums" style={{ color: 'var(--text)' }}>
            {completed} / {required} h · Faltam {Math.max(0, required - completed)} h para se formar
          </p>
        ) : null}
      </div>
      {rows.length === 0 ? (
        <p className="text-[14px]" style={{ color: 'var(--text-muted)' }}>
          Sincronize o GURI para ver o que falta para se formar.
        </p>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => {
            const missing = Math.max(0, r.required - r.completed);
            const pct = pctOf(r.completed, r.required);
            return (
              <li key={r.key} data-graduation-row={r.key} className="space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-[13px]">
                  <span className="font-semibold" style={{ color: 'var(--text)' }}>
                    {r.label}
                  </span>
                  <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    <span data-graduation-hours>
                      {r.completed} / {r.required} h
                    </span>
                    {' · '}
                    <span data-graduation-missing style={{ color: missing === 0 ? 'var(--success)' : undefined }}>
                      {missing === 0 ? 'Concluído' : `Faltam ${missing} h`}
                    </span>
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-[999px]" style={{ backgroundColor: 'var(--surface-2)' }}>
                  <div
                    className="h-full rounded-[999px]"
                    data-graduation-progress={pct}
                    style={{ width: `${pct}%`, backgroundColor: missing === 0 ? 'var(--success)' : 'var(--primary)' }}
                  />
                </div>
              </li>
            );
          })}
          {acev ? (
            <li data-graduation-row="acev" className="text-[12px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
              Extensão nas cadeiras obrigatórias (ACEV): {acev.completed} / {acev.required} h
            </li>
          ) : null}
        </ul>
      )}
    </section>
  );
}

const CCCG_STATUS: Record<AcademicComponent['status'], { label: string; color: string }> = {
  cursando: { label: 'Cursando', color: 'var(--accent-2)' },
  concluida: { label: 'Aprovada', color: 'var(--success)' },
  reprovada: { label: 'Reprovada', color: 'var(--danger)' },
  nao_cursada: { label: 'Não cursada', color: 'var(--text-muted)' },
};

/** Ordem de §6 dentro do ano: 1º semestre, período especial, 2º semestre. */
const PERIOD_RANK: Record<number, number> = { 1: 0, 0: 1, 2: 2 };
const latestOf = (c: AcademicComponent): AcademicAttempt | undefined => c.attempts[c.attempts.length - 1];

/** Em curso primeiro; depois da tentativa mais recente para a mais antiga; sem tentativa, no fim na ordem do relatório. */
function orderCccgs(components: AcademicComponent[]): AcademicComponent[] {
  const key = (c: AcademicComponent) => {
    const a = latestOf(c);
    return a ? a.termYear * 10 + (PERIOD_RANK[a.termPeriod] ?? 1) : -Infinity;
  };
  return components
    .map((c, i) => ({ c, i }))
    .sort((x, y) => {
      const cursando = Number(y.c.status === 'cursando') - Number(x.c.status === 'cursando');
      if (cursando !== 0) return cursando;
      const kx = key(x.c);
      const ky = key(y.c);
      return kx === ky ? x.i - y.i : ky - kx;
    })
    .map(({ c }) => c);
}

function CccgList({ components }: { components: AcademicComponent[] }) {
  const cccgs = orderCccgs(components.filter((c) => c.kind === 'cccg'));
  return (
    <section data-cccg-list aria-labelledby="cccg-title" className="glass-surface space-y-3 rounded-[14px] p-5">
      <h2 id="cccg-title" className="text-[18px] font-semibold" style={{ color: 'var(--text)' }}>
        Cadeiras complementares (CCCG)
      </h2>
      {cccgs.length === 0 ? (
        <p className="text-[14px]" style={{ color: 'var(--text-muted)' }}>
          Nenhuma CCCG cursada ainda. Elas aparecem aqui quando a matrícula entra no GURI.
        </p>
      ) : (
        <ul className="space-y-2.5">
          {cccgs.map((c) => {
            const latest = latestOf(c);
            const period =
              latest && latest.courseSemester !== null
                ? `${latest.courseSemester}º semestre · ${latest.termYear}/${latest.termPeriod}`
                : c.termLabel;
            const st = CCCG_STATUS[c.status];
            return (
              <li
                key={c.code}
                data-cccg={c.code}
                className="flex flex-col justify-between gap-2 rounded-[12px] p-3.5 sm:flex-row sm:items-center"
                style={{ backgroundColor: 'var(--surface-2)' }}
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
                    {c.name}
                  </p>
                  <p className="text-[12px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {c.code} · {c.ch} h
                    {period ? (
                      <>
                        {' · '}
                        <span data-cccg-period>{period}</span>
                      </>
                    ) : null}
                    {latest && latest.grade !== null ? ` · ${formatGrade(latest.grade)}` : ''}
                  </p>
                </div>
                <span
                  data-cccg-status
                  className="self-start rounded-[999px] px-3 py-1 text-[12px] font-semibold sm:self-center"
                  style={{ backgroundColor: 'var(--surface)', color: st.color }}
                >
                  {st.label}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Grupos de ACG do PPC; o mínimo e a nota do grupo III vêm do currículo do curso (design §6.7 de add-multi-course-curricula). */
const ACG_GROUPS: readonly { id: 'I' | 'II' | 'III' | 'IV'; label: string }[] = [
  { id: 'I', label: 'I – Ensino' },
  { id: 'II', label: 'II – Pesquisa' },
  { id: 'III', label: 'III – Extensão' },
  { id: 'IV', label: 'IV – Culturais, sociais e de gestão' },
];

/** Horas com vírgula decimal (`7.5` vira `7,5`). */
const fmt = (n: number) => String(n).replace('.', ',');

/**
 * Horas aprovadas por grupo do PPC; grupos ACEE ficam fora e o que não casar vai para "Outros grupos"
 * (`others` nulo quando nenhum grupo ficou de fora).
 */
function acgByGroup(groups: { grupo: string; chAprovada: number }[]): { approved: Map<string, number>; others: number | null } {
  const approved = new Map(ACG_GROUPS.map((g) => [g.id, 0]));
  let others: number | null = null;
  for (const g of groups) {
    const cls = classifyHourGroup(g.grupo);
    if (cls === 'acee') continue;
    if (cls !== null) approved.set(cls, approved.get(cls)! + g.chAprovada);
    else others = (others ?? 0) + g.chAprovada;
  }
  return { approved, others };
}

function AcgGroups({
  groups,
  curriculum,
  acgRequired,
}: {
  groups: { grupo: string; chAprovada: number }[];
  curriculum: Curriculum;
  acgRequired: number | null;
}) {
  const { approved, others } = acgByGroup(groups);
  const min = curriculum.acgMinimum;
  return (
    <section data-acg-groups aria-labelledby="acg-groups-title" className="glass-surface space-y-3 rounded-[14px] p-5">
      <h2 id="acg-groups-title" className="text-[18px] font-semibold" style={{ color: 'var(--text)' }}>
        ACG por grupo
      </h2>
      <ul className="space-y-2">
        {ACG_GROUPS.map((g) => {
          const groupMin = g.id === 'III' ? 0 : min;
          const note = g.id === 'III' ? curriculum.acgGroupIIINote : null;
          return (
            <li key={g.id} data-acg-group={g.id} className="flex flex-wrap items-baseline justify-between gap-2 text-[13px]">
              <span className="font-semibold" style={{ color: 'var(--text)' }}>
                <span data-acg-group-label>{g.label}</span>
                {note ? (
                  <span className="font-normal" style={{ color: 'var(--text-muted)' }}>
                    {' '}
                    ({note})
                  </span>
                ) : null}
              </span>
              <span data-acg-group-hours className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                {groupMin > 0 ? `${approved.get(g.id)} / ${fmt(groupMin)} h` : `${approved.get(g.id)} h`}
              </span>
            </li>
          );
        })}
        {others !== null ? (
          <li data-acg-group="outros" className="flex flex-wrap items-baseline justify-between gap-2 text-[13px]">
            <span className="font-semibold" style={{ color: 'var(--text)' }}>
              <span data-acg-group-label>Outros grupos</span>
            </span>
            <span data-acg-group-hours className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {others} h
            </span>
          </li>
        ) : null}
      </ul>
      <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
        {acgRequired !== null
          ? `Mínimo de ${fmt(min)} h nos grupos I, II e IV. O resto, até ${acgRequired} h, vale de qualquer grupo. Horas da Unipampa Cidadã não contam como ACG.`
          : `Mínimo de ${fmt(min)} h nos grupos I, II e IV. Horas da Unipampa Cidadã não contam como ACG.`}
      </p>
    </section>
  );
}

function AcgHowTo() {
  return (
    <details data-acg-howto className="glass-surface rounded-[14px] p-5">
      <summary className="focus-ring cursor-pointer text-[16px] font-semibold" style={{ color: 'var(--text)' }}>
        Como pedir ACG
      </summary>
      <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-[13px]" style={{ color: 'var(--text)' }}>
        <li>Guarde o certificado ou comprovante com a carga horária.</li>
        <li>Preencha o Formulário de Solicitação de ACG do curso.</li>
        <li>Entregue na Secretaria Acadêmica dentro do prazo do calendário acadêmico.</li>
        <li>O coordenador de ACG avalia, e as horas aparecem aqui depois da próxima sincronização.</li>
      </ol>
    </details>
  );
}

/** Horas ACG/ACEE (design.md §8.5 e §13.4). */
export default function HoursPage() {
  const { data } = useHours();
  const academic = useAcademic();
  const [selected, setSelected] = useState<HourRequestItem | null>(null);
  usePauseCloud(selected !== null);

  const categories = data ? mapHourCategories(data) : [];
  const requests = data ? mapHourRequests(data) : [];
  const { totalApproved } = summarizeHours(categories);
  // "ACG por grupo" só para um curso reconhecido, com o mínimo do PPC dele (design §6.7 de add-multi-course-curricula).
  const curriculum = matchCurriculum(academic.data)?.curriculum ?? null;
  const acgRequired = academic.data?.totals.find((t) => t.key === 'acg')?.required ?? null;

  return (
    <main className="enter-fade mx-auto w-full max-w-[1200px] flex-1 space-y-6 px-4 py-4 lg:px-8">
      <GraduationProgress totals={academic.data?.totals ?? []} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <CccgList components={academic.data?.components ?? []} />
        <div className="space-y-6">
          {/* Sem /api/hours ainda, nada de "0 / 36 h" falso. */}
          {data && curriculum ? <AcgGroups groups={data.groups} curriculum={curriculum} acgRequired={acgRequired} /> : null}
          <AcgHowTo />
        </div>
      </div>
      <section
        className="rounded-[18px] p-6 flex flex-col justify-between gap-6 md:flex-row md:items-center"
        style={{ background: 'var(--hero-tint)', boxShadow: 'var(--glass-card-shadow)' }}
      >
        <div className="space-y-3 flex-1">
          <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
            Horas complementares lidas do GURI.
          </p>
          {data ? (
            <div className="flex flex-wrap items-baseline gap-3" data-hours-total>
              <span
                className="text-[40px] sm:text-[48px] font-bold leading-none tracking-tight tabular-nums"
                style={{ color: 'var(--text)' }}
              >
                <NumberTicker value={totalApproved} /> h
              </span>
              <span className="text-[15px] font-medium" style={{ color: 'var(--text-muted)' }}>
                aprovadas
              </span>
            </div>
          ) : (
            <div aria-busy="true" className="h-12 w-48 animate-pulse rounded-[12px]" style={{ backgroundColor: 'var(--surface-2)' }} />
          )}
        </div>

        <a
          href={GURI_HOURS_URL}
          target="_blank"
          rel="noopener noreferrer"
          data-guri-hours-link
          className="primary-cta focus-ring inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-[12px] px-5 text-[14px] font-semibold"
        >
          <span>Lançar horas no GURI</span>
          <ArrowUpRight className="h-4 w-4" />
        </a>
      </section>

      <section aria-label="Categorias de horas">
        <div id="categories-grid" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {categories.map((cat) => {
            const tone = toneVar(cat.tone);
            return (
              <div key={cat.id} data-hour-group={cat.id} className="cat-card glass-surface flex flex-col justify-between gap-4 rounded-[14px] p-5 text-left">
                <div className="flex w-full items-center justify-between gap-2">
                  <span
                    className="cat-icon flex h-10 w-10 items-center justify-center rounded-[10px]"
                    style={{ backgroundColor: 'var(--surface-2)', color: tone }}
                  >
                    <Award className="h-5 w-5" />
                  </span>
                </div>
                <div className="space-y-1">
                  <p className="text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
                    {cat.name}
                  </p>
                  <p className="text-[24px] font-bold leading-none tabular-nums" style={{ color: 'var(--text)' }} data-hour-approved>
                    <NumberTicker value={cat.approvedHours} /> h
                  </p>
                  <p className="text-[12px]" style={{ color: 'var(--text-muted)' }} data-hour-requested>
                    {cat.requestedHours} h solicitadas
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[18px] font-semibold" style={{ color: 'var(--text)' }}>
            Solicitações
          </h2>
        </div>
        <div id="requests-list" className="space-y-2.5">
          {data && requests.length === 0 ? (
            <div className="glass-surface rounded-[14px] p-8 text-center text-[14px]" style={{ color: 'var(--text-muted)' }}>
              Nenhuma solicitação registrada.
            </div>
          ) : (
            requests.map((r) => {
              const StatusIcon = statusIcon(r.status);
              return (
                <button
                  key={r.code}
                  type="button"
                  data-hour-request={r.code}
                  onClick={() => setSelected(r)}
                  className="cat-card glass-surface focus-ring flex w-full flex-col justify-between gap-3 rounded-[14px] p-4 text-left sm:flex-row sm:items-center"
                >
                  <div className="flex min-w-0 items-start gap-3.5">
                    <span
                      data-request-code
                      className="shrink-0 rounded-[10px] px-2.5 py-1.5 text-[12px] font-semibold tabular-nums"
                      style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)' }}
                    >
                      #{r.code}
                    </span>
                    <div className="min-w-0 space-y-0.5">
                      <p data-request-title className="truncate text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
                        {r.title}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    <span
                      data-request-hours
                      className="rounded-[999px] px-3 py-1 text-[12px] font-semibold tabular-nums"
                      style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
                    >
                      {r.approvedHours} h / {r.requestedHours} h
                    </span>
                    <span
                      data-request-status
                      className="inline-flex items-center gap-1 rounded-[999px] px-3 py-1 text-[12px] font-semibold"
                      style={{ backgroundColor: 'var(--surface-2)', color: statusTone(r.status) }}
                    >
                      <StatusIcon className="h-3.5 w-3.5" />
                      <span>{r.status}</span>
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </section>

      <HtmlDialog
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        backdropClassName="popup-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
        panelClassName="popup-card relative w-full max-w-md rounded-[20px] p-6 space-y-5"
        panelStyle={{ color: 'var(--text)' }}
        contentProps={{ 'data-request-dialog': selected?.code ?? '' }}
        blurFrame
      >
        <HtmlDialogClose
          aria-label="Fechar detalhes"
          className="focus-ring cursor-pointer absolute right-5 top-5 z-30 flex h-9 w-9 items-center justify-center rounded-[999px]"
          style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
        >
          <X className="h-4 w-4" />
        </HtmlDialogClose>
        <div className="pr-10 space-y-1">
          <span
            className="inline-block rounded-[999px] px-2.5 py-0.5 text-[12px] font-semibold tabular-nums"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
          >
            #{selected?.code}
          </span>
          <HtmlDialogTitle className="text-[19px] font-semibold leading-snug">{selected?.title}</HtmlDialogTitle>
          <HtmlDialogDescription className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
            Código #{selected?.code}
          </HtmlDialogDescription>
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <div className="rounded-[12px] p-3" style={{ backgroundColor: 'var(--surface-2)' }}>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Carga
            </p>
            <p className="text-[16px] font-semibold tabular-nums">{selected?.requestedHours} h</p>
          </div>
          <div className="rounded-[12px] p-3" style={{ backgroundColor: 'var(--surface-2)' }}>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Aprovada
            </p>
            <p className="text-[16px] font-semibold tabular-nums">{selected?.approvedHours} h</p>
          </div>
          <div className="rounded-[12px] p-3" style={{ backgroundColor: 'var(--surface-2)' }}>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Status
            </p>
            <p className="text-[14px] font-semibold" style={{ color: selected ? statusTone(selected.status) : undefined }}>
              {selected?.status}
            </p>
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <a
            href={GURI_HOURS_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setSelected(null)}
            className="primary-cta focus-ring inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] px-4 text-[13px] font-semibold sm:h-10 sm:min-h-0"
          >
            <span>Abrir no GURI</span>
            <ArrowUpRight className="h-4 w-4" />
          </a>
        </div>
      </HtmlDialog>
    </main>
  );
}
