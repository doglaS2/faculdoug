import type { AcademicAttempt, AcademicComponent, AcademicTotal } from '@faculdoug/core';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Award, CheckCircle2, Hourglass, X, XCircle } from 'lucide-react';
import { useState } from 'react';
import { usePauseCloud } from '@/components/app/CloudBackdrop';
import { HtmlDialog, HtmlDialogClose, HtmlDialogDescription, HtmlDialogTitle } from '@/components/app/HtmlDialog';
import {
  categoryPct,
  mapHourCategories,
  mapHourRequests,
  statusKind,
  summarizeHours,
  type HourRequestItem,
  type HourTone,
} from '@/lib/hours';
import { getAcademic } from '@/lib/api';
import { useHours } from '@/lib/queries';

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
/** Sem acento e em minúsculas, para casar as palavras-chave dos grupos de ACG. */
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function GraduationProgress({ totals }: { totals: AcademicTotal[] }) {
  const byKey = new Map(totals.filter((t) => t.key !== null).map((t) => [t.key!, t]));
  const rows = GRADUATION_ROWS.flatMap(([key, label]) => {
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

/** Mínimos do PPC de Engenharia de Software (normas de ACG, art. 9). */
const ACG_GROUPS: readonly { id: string; label: string; min: number; note?: string; keywords: string[] }[] = [
  { id: 'I', label: 'I – Ensino', min: 36, keywords: ['ensino'] },
  { id: 'II', label: 'II – Pesquisa', min: 36, keywords: ['pesquisa'] },
  { id: 'III', label: 'III – Extensão', min: 0, note: 'não obrigatório: a Unipampa Cidadã já cobre', keywords: ['extensao'] },
  { id: 'IV', label: 'IV – Culturais, sociais e de gestão', min: 36, keywords: ['cultur', 'social', 'gestao'] },
];

/**
 * Horas aprovadas por grupo do PPC; grupos ACEE ficam fora e o que não casar vai para "Outros grupos"
 * (`others` nulo quando nenhum grupo ficou de fora).
 */
function acgByGroup(groups: { grupo: string; chAprovada: number }[]): { approved: Map<string, number>; others: number | null } {
  const approved = new Map(ACG_GROUPS.map((g) => [g.id, 0]));
  let others: number | null = null;
  for (const g of groups) {
    const name = plain(g.grupo);
    if (name.startsWith('acee')) continue;
    const match = ACG_GROUPS.find((def) => def.keywords.some((k) => name.includes(k)));
    if (match) approved.set(match.id, approved.get(match.id)! + g.chAprovada);
    else others = (others ?? 0) + g.chAprovada;
  }
  return { approved, others };
}

function AcgGroups({ groups }: { groups: { grupo: string; chAprovada: number }[] }) {
  const { approved, others } = acgByGroup(groups);
  return (
    <section data-acg-groups aria-labelledby="acg-groups-title" className="glass-surface space-y-3 rounded-[14px] p-5">
      <h2 id="acg-groups-title" className="text-[18px] font-semibold" style={{ color: 'var(--text)' }}>
        ACG por grupo
      </h2>
      <ul className="space-y-2">
        {ACG_GROUPS.map((g) => (
          <li key={g.id} data-acg-group={g.id} className="flex flex-wrap items-baseline justify-between gap-2 text-[13px]">
            <span className="font-semibold" style={{ color: 'var(--text)' }}>
              <span data-acg-group-label>{g.label}</span>
              {g.note ? (
                <span className="font-normal" style={{ color: 'var(--text-muted)' }}>
                  {' '}
                  ({g.note})
                </span>
              ) : null}
            </span>
            <span data-acg-group-hours className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {g.min > 0 ? `${approved.get(g.id)} / ${g.min} h` : `${approved.get(g.id)} h`}
            </span>
          </li>
        ))}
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
        Mínimo de 36 h nos grupos I, II e IV. O resto, até 360 h, vale de qualquer grupo. Horas da Unipampa Cidadã não
        contam como ACG.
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
  const academic = useQuery({ queryKey: ['academic'], queryFn: getAcademic });
  const [selected, setSelected] = useState<HourRequestItem | null>(null);
  usePauseCloud(selected !== null);

  const categories = data ? mapHourCategories(data) : [];
  const requests = data ? mapHourRequests(data) : [];
  const { totalApproved, totalGoal, overallPct } = summarizeHours(categories);

  return (
    <main className="enter-fade mx-auto w-full max-w-[1200px] flex-1 space-y-6 px-4 py-4 lg:px-8">
      <GraduationProgress totals={academic.data?.totals ?? []} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <CccgList components={academic.data?.components ?? []} />
        <div className="space-y-6">
          {/* Sem /api/hours ainda, nada de "0 / 36 h" falso. */}
          {data ? <AcgGroups groups={data.groups} /> : null}
          <AcgHowTo />
        </div>
      </div>
      <section
        className="rounded-[18px] p-6 flex flex-col justify-between gap-6 md:flex-row md:items-center"
        style={{ background: 'var(--hero-tint)', boxShadow: 'var(--glass-card-shadow)' }}
      >
        <div className="space-y-3 flex-1">
          <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
            Horas complementares lidas do GURI. As metas ficam em Configurações.
          </p>
          {data ? (
            <>
              <div className="flex flex-wrap items-baseline gap-3" data-hours-total>
                <span
                  className="text-[40px] sm:text-[48px] font-bold leading-none tracking-tight tabular-nums"
                  style={{ color: 'var(--text)' }}
                >
                  {totalApproved} h
                </span>
                <span className="text-[15px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  {totalGoal === null ? 'aprovadas' : `aprovadas de ${totalGoal} h · ${overallPct}% concluído`}
                </span>
              </div>
              {totalGoal !== null ? (
                <div
                  id="stacked-bar"
                  className="flex h-2.5 w-full max-w-lg overflow-hidden rounded-[999px]"
                  style={{ backgroundColor: 'var(--surface-2)' }}
                >
                  {categories
                    .filter((cat) => cat.goalHours !== undefined && cat.approvedHours > 0)
                    .map((cat) => (
                      <div
                        key={cat.id}
                        style={{ width: `${(cat.approvedHours / totalGoal) * 100}%`, backgroundColor: toneVar(cat.tone) }}
                        title={`${cat.name}: ${cat.approvedHours} h`}
                      />
                    ))}
                </div>
              ) : null}
            </>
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
            const pct = categoryPct(cat);
            return (
              <div key={cat.id} data-hour-group={cat.id} className="cat-card glass-surface flex flex-col justify-between gap-4 rounded-[14px] p-5 text-left">
                <div className="flex w-full items-center justify-between gap-2">
                  <span
                    className="cat-icon flex h-10 w-10 items-center justify-center rounded-[10px]"
                    style={{ backgroundColor: 'var(--surface-2)', color: tone }}
                  >
                    <Award className="h-5 w-5" />
                  </span>
                  {pct !== null ? (
                    <span
                      className="rounded-[999px] px-2.5 py-0.5 text-[12px] font-semibold tabular-nums"
                      style={{ backgroundColor: 'var(--surface-2)', color: tone }}
                    >
                      {pct}%
                    </span>
                  ) : null}
                </div>
                <div className="space-y-1">
                  <p className="text-[14px] font-semibold" style={{ color: 'var(--text)' }}>
                    {cat.name}
                  </p>
                  <p className="text-[24px] font-bold leading-none tabular-nums" style={{ color: 'var(--text)' }} data-hour-approved>
                    {cat.approvedHours} h
                  </p>
                  <p className="text-[12px]" style={{ color: 'var(--text-muted)' }} data-hour-requested>
                    {cat.requestedHours} h solicitadas{cat.goalHours !== undefined ? ` · meta ${cat.goalHours} h` : ''}
                  </p>
                </div>
                {pct !== null ? (
                  <div className="h-1.5 w-full overflow-hidden rounded-[999px]" style={{ backgroundColor: 'var(--surface-2)' }}>
                    <div className="h-full rounded-[999px]" data-hour-progress={pct} style={{ width: `${pct}%`, backgroundColor: tone }} />
                  </div>
                ) : null}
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
        <div className="grid grid-cols-3 gap-2.5">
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
            className="primary-cta focus-ring inline-flex h-10 items-center gap-1.5 rounded-[10px] px-4 text-[13px] font-semibold"
          >
            <span>Abrir no GURI</span>
            <ArrowUpRight className="h-4 w-4" />
          </a>
        </div>
      </HtmlDialog>
    </main>
  );
}
