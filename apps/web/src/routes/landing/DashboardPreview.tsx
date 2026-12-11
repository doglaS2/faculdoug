import { CalendarDays, Home } from 'lucide-react';
import { useState } from 'react';
import {
  demoCourses,
  demoDeadlinesByDay,
  demoHourGroups,
  demoHoursRequested,
  demoStudent,
  demoWeekCalendar,
  type DemoDeadlineChip,
} from './demo-data';

// Prévia do dashboard da landing (docs/designs/landing/landingpage.html, "RICH SAAS DASHBOARD PREVIEW"), só com
// recursos que o app tem (design.md §13.4 item 7): "Disciplinas da Grade" vira as cadeiras do semestre com
// frequência; "Progresso da Graduação" vira "Horas complementares"; "Horários da Semana" vira "Próximos prazos";
// o calendário fica. Saem notas, "Já feitas", "A cursar", progresso do curso, a busca e as views subjects e schedule.

function SegBar({ pct, colorClass }: { pct: number; colorClass: string }) {
  const filled = Math.round((pct / 100) * 12);
  return (
    <div className="seg-bar">
      {Array.from({ length: 12 }, (_, i) => (
        <span key={i} className={i < filled ? colorClass : 'bg-black/[0.08] dark:bg-white/[0.1]'} />
      ))}
    </div>
  );
}

const CHIP_TONE: Record<DemoDeadlineChip['tone'], { box: string; text: string }> = {
  lavender: { box: 'bg-[#0131CD]/10 border-[#0131CD]/25 dark:bg-[#0131CD]/30 dark:border-[#0131CD]/50', text: 'text-[#0131CD] dark:text-[#B9FC01]' },
  emerald: { box: 'bg-[#B9FC01]/35 border-[#0131CD]/20 dark:bg-[#B9FC01]/20 dark:border-[#B9FC01]/40', text: 'text-[#06123B] dark:text-[#B9FC01]' },
  amber: { box: 'bg-[#EEF3FF] border-[#D2DCF7] dark:bg-[#11225E] dark:border-[#1E3580]', text: 'text-[#06123B] dark:text-white' },
};

const CIRCUMFERENCE = 289;

export function DashboardPreview() {
  const [view, setView] = useState<'overview' | 'calendar'>('overview');
  const [activeDayId, setActiveDayId] = useState('seg');
  const totalHours = demoHourGroups.reduce((acc, g) => acc + g.aprovadas, 0);
  const currentDay = demoWeekCalendar.find((d) => d.id === activeDayId)!;
  const showOverviewCards = view === 'overview';

  // Arcos do anel: cada grupo ocupa a sua fração das horas aprovadas.
  let offset = 0;
  const arcs = demoHourGroups.map((g) => {
    const len = Math.max(0, (g.aprovadas / totalHours) * CIRCUMFERENCE - 8);
    const arc = { stroke: g.stroke, dash: `${Math.round(len)} ${CIRCUMFERENCE}`, offset: -Math.round(offset) };
    offset += (g.aprovadas / totalHours) * CIRCUMFERENCE;
    return arc;
  });

  return (
    <div id="visao-geral" data-preview-frame className="relative z-10 max-w-6xl mx-auto w-full px-3 sm:px-6 mt-10 sm:mt-14 scroll-mt-10">
      <div className="rounded-2xl sm:rounded-3xl bg-white dark:bg-[#040B24] border border-[#D2DCF7] dark:border-[#1E3580] shadow-2xl shadow-[#0131CD]/15 dark:shadow-black/60 overflow-hidden flex flex-col md:flex-row transition-colors">
        {/* Slim Sidebar Rail fiel à Home real */}
        <aside className="bg-white dark:bg-[#060F30] text-[#41517D] dark:text-[#9EB2E8] md:w-16 px-3.5 py-2.5 md:px-3 md:py-5 flex md:flex-col items-center justify-between md:justify-start gap-3 md:gap-4 border-b md:border-b-0 md:border-r border-[#D2DCF7] dark:border-[#1E3580] shrink-0">
          <div
            className="w-8 h-8 md:w-9 md:h-9 rounded-full bg-[#0131CD] text-white text-xs md:text-sm font-bold flex items-center justify-center shrink-0"
            title={demoStudent.firstName}
          >
            {demoStudent.firstName.charAt(0)}
          </div>

          <div className="flex md:flex-col items-center gap-1.5" role="tablist" aria-label="Seções do painel">
            <button
              type="button"
              role="tab"
              aria-selected={view === 'overview'}
              aria-label="Visão Geral"
              data-dash-view="overview"
              title="Visão Geral"
              onClick={() => setView('overview')}
              className={`dash-nav-btn ${
                view === 'overview'
                  ? 'bg-gradient-to-br from-[#0131CD]/14 to-[#B9FC01]/45 text-[#0131CD] ring-1 ring-[#0131CD]/25 dark:from-[#B9FC01] dark:to-[#B9FC01] dark:text-[#040B24] dark:ring-[#B9FC01]'
                  : 'hover:bg-[#EEF3FF] dark:hover:bg-white/10'
              } h-9 px-3 md:p-0 md:w-10 md:h-10 rounded-xl flex items-center justify-center gap-1.5 transition-[transform,opacity,background-color,border-color,color,box-shadow]`}
            >
              <Home className="w-4 h-4 shrink-0" />
              <span className="md:hidden text-xs font-medium whitespace-nowrap">Visão Geral</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'calendar'}
              aria-label="Calendário Acadêmico"
              data-dash-view="calendar"
              title="Calendário Acadêmico"
              onClick={() => setView('calendar')}
              className={`dash-nav-btn ${
                view === 'calendar'
                  ? 'bg-gradient-to-br from-[#0131CD]/14 to-[#B9FC01]/45 text-[#0131CD] ring-1 ring-[#0131CD]/25 dark:from-[#B9FC01] dark:to-[#B9FC01] dark:text-[#040B24] dark:ring-[#B9FC01]'
                  : 'hover:bg-[#EEF3FF] dark:hover:bg-white/10'
              } h-9 px-3 md:p-0 md:w-10 md:h-10 rounded-xl flex items-center justify-center gap-1.5 transition-[transform,opacity,background-color,border-color,color,box-shadow]`}
            >
              <CalendarDays className="w-4 h-4 shrink-0" />
              <span className="md:hidden text-xs font-medium whitespace-nowrap">Calendário</span>
            </button>
          </div>
        </aside>

        {/* Main Dashboard Workspace */}
        <div className="flex-1 min-w-0 p-3.5 sm:p-6 bg-[#F6F9FF] dark:bg-[#040B24] text-[#06123B] dark:text-white">
          {/* Top Workspace Bar */}
          <div className="mb-4 sm:mb-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg sm:text-xl font-bold tracking-tight">Bom dia, {demoStudent.firstName}</h2>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 sm:py-1.5 rounded-xl bg-[#B9FC01] text-[#0131CD] font-mono text-[11px] font-bold shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-[#0131CD]" />
                Sync ativo
              </span>
            </div>
            <p className="text-xs text-[#41517D] dark:text-[#9EB2E8] mt-0.5">Resumo completo do seu semestre · GURI + Moodle</p>
          </div>

          {/* Bento Grid inside Dashboard */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 sm:gap-4">
            {showOverviewCards && (
              <>
                {/* CARD 1: Cadeiras do semestre com frequência */}
                <div
                  id="dash-card-subjects"
                  data-preview-card="cadeiras"
                  className="lg:col-span-7 min-w-0 rounded-2xl bg-white dark:bg-[#0A1642] border border-[#D2DCF7] dark:border-[#1E3580] p-3.5 sm:p-5 shadow-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3 sm:mb-4">
                    <h3 className="text-sm font-bold tracking-tight">Cadeiras do semestre</h3>
                    <span className="text-[11px] font-mono text-neutral-400">{demoCourses.length} cadeiras</span>
                  </div>

                  {/* Column Headers */}
                  <div className="hidden sm:grid sm:grid-cols-12 text-[11px] font-medium text-neutral-400 pb-2 border-b border-black/[0.06] dark:border-white/[0.07]">
                    <span className="col-span-5">Cadeira</span>
                    <span className="col-span-4">Frequência</span>
                    <span className="col-span-3 text-right">Status</span>
                  </div>

                  <div id="subjects-list" className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                    {demoCourses.map((item) => (
                      <div
                        key={item.name}
                        className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2.5 gap-y-2 py-3 sm:grid-cols-12 sm:items-center sm:gap-2 sm:py-2.5"
                      >
                        <div className="min-w-0 sm:col-span-5">
                          <p className="text-xs sm:text-sm font-semibold truncate">{item.name}</p>
                          <p className="text-[11px] text-neutral-400 truncate">
                            {item.faltas} faltas · {item.aulasLancadas} aulas lançadas
                          </p>
                        </div>
                        <div className="justify-self-end sm:col-span-3 sm:order-3 sm:text-right">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold whitespace-nowrap bg-black/[0.04] dark:bg-white/[0.07]">
                            {item.status}
                          </span>
                        </div>
                        <div className="col-span-2 flex items-center gap-2 sm:col-span-4 sm:order-2">
                          <div className="flex-1 min-w-0">
                            <SegBar pct={item.frequencia} colorClass={item.color} />
                          </div>
                          <span className="text-[11px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400 w-8 text-right shrink-0">
                            {item.frequencia}%
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* CARD 2: Horas complementares (aprovadas por grupo) */}
                <div
                  id="dash-card-progress"
                  data-preview-card="horas"
                  className="lg:col-span-5 min-w-0 rounded-2xl bg-white dark:bg-[#0A1642] border border-[#D2DCF7] dark:border-[#1E3580] p-3.5 sm:p-5 shadow-xs flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <h3 className="text-sm font-bold tracking-tight">Horas complementares</h3>
                    <span className="text-[11px] font-mono text-neutral-400 shrink-0">{demoHourGroups.length} grupos</span>
                  </div>

                  <div className="flex items-center gap-3.5 sm:gap-5 my-1">
                    {/* Multi-color SVG Donut Ring */}
                    <div className="relative w-24 h-24 sm:w-28 sm:h-28 shrink-0">
                      <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
                        <circle cx="60" cy="60" r="46" fill="none" stroke="currentColor" className="text-black/[0.06] dark:text-white/[0.08]" strokeWidth="11" />
                        {arcs.map((a) => (
                          <circle
                            key={a.stroke}
                            cx="60"
                            cy="60"
                            r="46"
                            fill="none"
                            stroke={a.stroke}
                            strokeWidth="11"
                            strokeLinecap="round"
                            strokeDasharray={a.dash}
                            strokeDashoffset={a.offset}
                          />
                        ))}
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                        <span className="text-lg sm:text-xl font-extrabold tracking-tight tabular-nums">{totalHours} h</span>
                        <span className="text-[10px] text-neutral-400">aprovadas</span>
                      </div>
                    </div>

                    {/* Breakdown Legend */}
                    <div className="flex-1 min-w-0 space-y-2 text-xs">
                      {demoHourGroups.map((g) => (
                        <div key={g.grupo} className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 min-w-0 text-neutral-600 dark:text-neutral-300">
                            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${g.dot}`} />
                            <span className="truncate">{g.grupo}</span>
                          </span>
                          <span className="font-bold font-mono tabular-nums shrink-0">{g.aprovadas} h</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Bottom Mini Pill */}
                  <div className="mt-3 pt-3 border-t border-black/[0.06] dark:border-white/[0.07] flex items-center justify-between gap-2 text-xs">
                    <span className="text-neutral-500 dark:text-neutral-400 truncate">Horas solicitadas (GURI)</span>
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-mono font-semibold tabular-nums shrink-0">
                      {demoHoursRequested} h
                    </span>
                  </div>
                </div>

                {/* CARD 3: Próximos prazos */}
                <div
                  id="dash-card-schedule"
                  data-preview-card="prazos"
                  className="lg:col-span-6 min-w-0 rounded-2xl bg-white dark:bg-[#0A1642] border border-[#D2DCF7] dark:border-[#1E3580] p-3.5 sm:p-5 shadow-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold tracking-tight">Próximos prazos</h3>
                      <p className="text-[11px] text-neutral-400">Tarefas do Moodle desta semana</p>
                    </div>
                    <span className="text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-md bg-[#B9FC01] text-[#0131CD] shrink-0">
                      Moodle
                    </span>
                  </div>

                  <div className="flex flex-col gap-2 sm:grid sm:grid-cols-5 sm:gap-2 sm:text-center">
                    {demoDeadlinesByDay.map((day) => (
                      <div
                        key={day.label}
                        className={
                          day.items.length === 0
                            ? 'hidden sm:block sm:space-y-1.5'
                            : 'flex items-start gap-2.5 sm:block sm:space-y-1.5'
                        }
                      >
                        <span className="block w-9 pt-2 text-left text-[11px] font-semibold text-neutral-400 shrink-0 sm:w-auto sm:pt-0 sm:text-center">
                          {day.label}
                        </span>
                        <div className="flex-1 min-w-0 space-y-1.5">
                          {day.items.map((item) => (
                            <div
                              key={item.title}
                              className={`flex items-center justify-between gap-2 px-2.5 py-2 sm:block sm:p-2 rounded-xl border text-left ${CHIP_TONE[item.tone].box}`}
                            >
                              <p className={`text-xs sm:text-[11px] font-bold truncate min-w-0 ${CHIP_TONE[item.tone].text}`} title={item.title}>
                                {item.short}
                                <span className="font-normal text-neutral-600 dark:text-neutral-300 sm:hidden"> · {item.title}</span>
                              </p>
                              <p className="text-[11px] sm:text-[10px] font-mono tabular-nums shrink-0 text-neutral-500 dark:text-neutral-400">
                                {item.time}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* CARD 4: Calendário com o que cada cadeira tem em cada dia */}
            <div
              id="dash-card-calendar"
              data-preview-card="calendario"
              className={`${view === 'calendar' ? 'lg:col-span-12' : 'lg:col-span-6'} min-w-0 rounded-2xl bg-white dark:bg-[#0A1642] border border-[#D2DCF7] dark:border-[#1E3580] p-3.5 sm:p-5 shadow-xs`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold tracking-tight">Calendário da Semana</h3>
                  <p className="text-[11px] text-neutral-400">Clique em um dia para ver o que cada cadeira tem</p>
                </div>
                <span
                  id="cal-pending-badge"
                  className="text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-md bg-[#B9FC01] text-[#0131CD] shrink-0 whitespace-nowrap"
                >
                  Prazos + anotações
                </span>
              </div>

              {/* Day selector strip */}
              <div id="calendar-days" className="grid grid-cols-5 gap-1.5 mb-3">
                {demoWeekCalendar.map((day) => {
                  const isActive = day.id === activeDayId;
                  const pendingCount = day.events.filter((e) => !e.done).length;
                  return (
                    <button
                      key={day.id}
                      type="button"
                      onClick={() => setActiveDayId(day.id)}
                      className={
                        'min-w-0 py-2 px-1 rounded-xl border text-center transition-[transform,opacity,background-color,border-color,color,box-shadow] ' +
                        (isActive
                          ? 'bg-[#0131CD] text-white border-[#0131CD] shadow-md shadow-[#0131CD]/25'
                          : 'bg-[#EEF3FF] dark:bg-[#11225E] border-[#D2DCF7] dark:border-[#1E3580] hover:border-[#0131CD]/50')
                      }
                    >
                      <span className={`block text-[10px] font-semibold ${isActive ? 'text-lavender-100' : 'text-neutral-400'}`}>{day.label}</span>
                      <span className="block text-sm font-bold">{day.num}</span>
                      <span
                        className={`mt-0.5 inline-block w-1.5 h-1.5 rounded-full ${
                          pendingCount > 0 ? (isActive ? 'bg-[#B9FC01]' : 'bg-[#0131CD] dark:bg-[#B9FC01]') : 'bg-emerald-400'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>

              {/* Day events list */}
              <ul id="calendar-events" className="space-y-2">
                {currentDay.events.map((ev) => (
                  <li
                    key={ev.id}
                    className={
                      'flex items-center justify-between gap-3 p-2.5 rounded-xl border transition-[transform,opacity,background-color,border-color,color,box-shadow] ' +
                      (ev.done
                        ? 'bg-black/[0.015] dark:bg-white/[0.015] border-black/[0.04] dark:border-white/[0.04] opacity-60'
                        : 'bg-black/[0.025] dark:bg-white/[0.04] border-black/[0.06] dark:border-white/[0.08] hover:border-lavender-500/40')
                    }
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 ${
                          ev.done ? 'bg-lavender-600 border-lavender-600 text-white' : 'border-black/25 dark:border-white/30 text-transparent'
                        }`}
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      </span>
                      <div className="min-w-0">
                        <p className={`text-xs font-semibold truncate ${ev.done ? 'line-through text-neutral-400' : ''}`}>{ev.title}</p>
                        <p className="text-[11px] text-neutral-400 truncate">
                          {ev.subject} · {ev.time}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`font-mono text-[10px] px-2 py-0.5 rounded-md shrink-0 ${
                        ev.tag === 'Moodle'
                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      {ev.tag}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
