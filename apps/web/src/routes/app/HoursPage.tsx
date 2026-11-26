import { ExternalLink } from 'lucide-react';
import { StaggerItem } from '@/components/app/Stagger';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { aggregateHourGroups } from '@/lib/format';
import { useHours } from '@/lib/queries';

type GroupTotal = ReturnType<typeof aggregateHourGroups>[number];

export const GURI_HOURS_URL = 'https://guri.unipampa.edu.br/pta/aproveitamento';

/** Progresso aprovado/meta, de 0 a 100. */
export const targetProgress = (aprovada: number, meta: number): number =>
  meta > 0 ? Math.min(100, Math.round((aprovada / meta) * 100)) : 0;

function GroupCard({ g, target, index }: { g: GroupTotal; target: number | undefined; index: number }) {
  const hasTarget = target !== undefined && target > 0;
  const progress = hasTarget ? targetProgress(g.chAprovada, target) : 0;
  return (
    <StaggerItem
      index={index}
      data-hour-group={g.grupo}
      className="flex flex-col gap-3 rounded-card border border-border bg-surface p-5 shadow-card"
    >
      <div>
        <h2 className="font-semibold text-text">{g.grupo}</h2>
        <p className="text-xs text-text-muted">{g.periodos.join(' · ')}</p>
      </div>
      <p className="text-2xl font-semibold text-text tabular-nums" data-hour-approved>
        {hasTarget ? `${g.chAprovada} h aprovadas de ${target} h` : `${g.chAprovada} h aprovadas`}
      </p>
      <p className="text-sm text-text-muted tabular-nums" data-hour-requested>
        {g.chSolicitada} h solicitadas
      </p>
      {hasTarget ? (
        <div className="flex items-center gap-3">
          <Progress
            value={progress}
            aria-label={`Progresso da meta de ${g.grupo}`}
            data-hour-progress={progress}
            className="h-2 bg-surface-2 [&_[data-slot=progress-indicator]]:bg-brand-accent"
          />
          <span className="text-xs font-medium text-text-muted tabular-nums">{progress}%</span>
        </div>
      ) : null}
    </StaggerItem>
  );
}

/** Horas ACG/ACEE (design.md §8.5, Fase 2). */
export default function HoursPage() {
  const { data } = useHours();
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-text-muted">Horas complementares lidas do GURI. As metas ficam em Configurações.</p>
        <a
          href={GURI_HOURS_URL}
          target="_blank"
          rel="noopener noreferrer"
          data-guri-hours-link
          className="inline-flex items-center gap-1 text-sm font-medium text-text underline-offset-4 hover:underline"
        >
          Lançar horas no GURI
          <ExternalLink className="size-3.5" aria-hidden />
        </a>
      </div>

      {!data ? (
        <Skeleton className="h-40 rounded-card" />
      ) : (
        <>
          <section aria-label="Grupos">
            {data.groups.length === 0 ? (
              <p className="text-sm text-text-muted">Nenhum grupo de horas no GURI ainda.</p>
            ) : (
              <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {aggregateHourGroups(data.groups).map((g, i) => (
                  <GroupCard key={g.grupo} g={g} target={data.targets[g.grupo]} index={i} />
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="solicitacoes">
            <h2 id="solicitacoes" className="mb-3 text-lg font-semibold text-text">
              Solicitações
            </h2>
            {data.requests.length === 0 ? (
              <p className="text-sm text-text-muted">Nenhuma solicitação.</p>
            ) : (
              <div className="overflow-x-auto rounded-card border border-border bg-surface">
                <table className="w-full text-left text-sm" data-hour-requests>
                  <thead>
                    <tr className="border-b border-border text-xs text-text-muted">
                      <th scope="col" className="px-4 py-2 font-medium">Código</th>
                      <th scope="col" className="px-4 py-2 font-medium">Título</th>
                      <th scope="col" className="px-4 py-2 font-medium">Carga</th>
                      <th scope="col" className="px-4 py-2 font-medium">Status</th>
                      <th scope="col" className="px-4 py-2 font-medium">Carga aprovada</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.requests.map((r) => (
                      <tr key={r.codigo} className="border-b border-border last:border-0" data-hour-request={r.codigo}>
                        <td className="px-4 py-2 text-text tabular-nums">{r.codigo}</td>
                        <td className="px-4 py-2 text-text">{r.titulo}</td>
                        <td className="px-4 py-2 whitespace-nowrap text-text tabular-nums">{r.cargaSolicitada} h</td>
                        <td className="px-4 py-2 text-text">{r.status}</td>
                        <td className="px-4 py-2 whitespace-nowrap text-text tabular-nums">
                          {r.cargaAprovada === null ? '—' : `${r.cargaAprovada} h`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
