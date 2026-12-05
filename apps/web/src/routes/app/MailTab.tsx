import type { MailListResponse, MailSummary } from '@faculdoug/core';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, ChevronDown, ListFilter, PenLine, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import { markMailRead, type MailListFilters } from '@/lib/api';
import { featureScopeWarning } from '@/lib/google';
import { categoryBadge, courseChips, MAIL_FILTERS, mailShortDate, type MailFilterId } from '@/lib/mail';
import { useGoogleStatus, useMailMessage, useMailMessages } from '@/lib/queries';
import { Composer, type ComposeMode } from './Composer';
import { INBOX_BTN, INBOX_BTN_PRIMARY } from './InboxPage';
import { MailReader } from './MailReader';
import { RulesSheet } from './RulesSheet';

// Aba E-mail (design §12.4 da change add-google-workspace-integration): filtros, lista e leitura. Em ≥ 1024 px,
// duas colunas (lista de 420 px e leitura); abaixo disso a leitura abre por cima, com "Voltar".

/** Debounce da busca (design §12.4: 250 ms). */
function useDebounced(value: string, ms: number): string {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

const CHIP = 'focus-ring inline-flex h-8 max-w-full shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[999px] px-3 text-[13px] font-semibold transition-colors';
const chipStyle = (active: boolean) =>
  active ? { backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' } : { backgroundColor: 'var(--surface-2)', color: 'var(--text)' };

export default function MailTab() {
  const { data: status } = useGoogleStatus();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('id');
  const [filter, setFilter] = useState<MailFilterId>('todas');
  /** Subfiltro de Professores: `undefined` = todas as cadeiras; `null` = "Sem cadeira". */
  const [course, setCourse] = useState<number | null | undefined>(undefined);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [rulesOpen, setRulesOpen] = useState(false);
  const [compose, setCompose] = useState<ComposeMode | null>(null);
  const q = useDebounced(search.trim(), 250);

  const scopeWarning = featureScopeWarning(status, 'email');
  const allowed = status?.connected === true && status.grantedFeatures.includes('email');
  const filters: MailListFilters = { category: filter === 'todas' ? undefined : filter, unread: unreadOnly || undefined, q: q || undefined };
  const { data, isPending, isError } = useMailMessages(filters, allowed);
  const detail = useMailMessage(allowed ? selectedId : null);

  const chips = useMemo(() => (filter === 'professores' && data ? courseChips(data.messages) : []), [filter, data]);
  const messages = useMemo(() => {
    const all = data?.messages ?? [];
    return filter === 'professores' && course !== undefined ? all.filter((m) => m.courseId === course) : all;
  }, [data, filter, course]);

  // Abrir uma não lida marca como lida no Gmail e na lista, de forma otimista (design §7.2.1): uma tentativa por
  // abertura. Uma falha não tenta de novo sozinha (a lista refeita volta com a mensagem não lida); abrir outra
  // mensagem e voltar tenta outra vez.
  const marked = useRef(new Set<string>());
  useEffect(() => {
    marked.current.clear();
  }, [selectedId]);
  const selectedSummary: Pick<MailSummary, 'id' | 'unread'> | undefined = data?.messages.find((m) => m.id === selectedId) ?? detail.data;
  const openUnreadId = selectedSummary?.unread ? selectedSummary.id : null;
  useEffect(() => {
    if (openUnreadId === null || marked.current.has(openUnreadId)) return;
    const id = openUnreadId;
    marked.current.add(id);
    queryClient.setQueriesData<MailListResponse>({ queryKey: ['mail', 'messages'] }, (old) =>
      old && old.messages.some((m) => m.id === id && m.unread)
        ? { messages: old.messages.map((m) => (m.id === id ? { ...m, unread: false } : m)), counts: { ...old.counts, naoLidas: Math.max(0, old.counts.naoLidas - 1) } }
        : old,
    );
    void markMailRead(id)
      .catch(() => undefined)
      .finally(() => void queryClient.invalidateQueries({ queryKey: ['mail', 'messages'] }));
  }, [openUnreadId, queryClient]);

  const open = (id: string | null) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (id) next.set('id', id);
        else next.delete('id');
        return next;
      },
      { replace: false },
    );

  if (scopeWarning || (status && !allowed)) {
    return (
      <div data-mail-scope role="status" className="glass-surface flex flex-wrap items-center justify-between gap-3 rounded-[14px] px-4 py-3">
        <p className="flex items-start gap-2 text-[14px]" style={{ color: 'var(--text)' }}>
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--warning)' }} aria-hidden />
          <span>{scopeWarning ?? 'Reconecte sua conta Google em Configurações para liberar o E-mail.'}</span>
        </p>
        <Link
          to="/app/configuracoes"
          className="focus-ring inline-flex h-9 items-center rounded-[999px] px-4 text-[13px] font-semibold"
          style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
        >
          Reconectar
        </Link>
      </div>
    );
  }

  const activeFilterMeta = MAIL_FILTERS.find((f) => f.id === filter) ?? MAIL_FILTERS[0]!;
  const countOf = (id: MailFilterId) => (data ? (id === 'todas' ? data.counts.todas : data.counts[id]) : null);
  const activeCount = countOf(activeFilterMeta.id);

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Desktop (>=640px): toolbar em painel único. Mobile (<640px): busca limpa + linha compacta de filtros, sem caixa pesada e sem nada cortado fora da tela. */}
      <div data-mail-toolbar className="space-y-2.5 sm:glass-surface sm:space-y-3 sm:rounded-[14px] sm:p-3.5">
        {/* Mobile: busca full-width limpa */}
        <div className="sm:hidden">
          <label
            className="glass-surface flex h-11 w-full items-center gap-2.5 rounded-[999px] px-4"
            style={{ color: 'var(--text)' }}
          >
            <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden />
            <input
              type="search"
              aria-label="Buscar e-mails"
              placeholder="Buscar e-mails..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-full w-full bg-transparent text-[16px] outline-none"
              style={{ color: 'var(--text)' }}
            />
          </label>
        </div>

        {/* Mobile: barra enxuta (Categoria ▾ | Não lidas | Regras) — cabe 100% dentro de 390px sem cortar texto */}
        <div className="flex items-center justify-between gap-2 sm:hidden">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                data-mail-mobile-category
                title="Filtrar por categoria"
                className="glass-surface focus-ring inline-flex h-9 min-w-0 max-w-[48%] items-center gap-1.5 rounded-[999px] px-3 text-[12.5px] font-semibold"
                style={{ color: 'var(--text)' }}
              >
                <span className="truncate">{activeFilterMeta.label}</span>
                {activeCount !== null ? (
                  <span
                    className="shrink-0 rounded-[999px] px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
                  >
                    {activeCount}
                  </span>
                ) : null}
                <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-65" aria-hidden />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="w-60 rounded-[14px] border-0 p-1.5 shadow-2xl"
              style={{
                backgroundColor: 'var(--surface)',
                color: 'var(--text)',
                boxShadow: '0 20px 50px -12px rgba(0,0,0,0.38), 0 0 0 1px var(--border)',
              }}
            >
              {MAIL_FILTERS.map((f) => {
                const active = filter === f.id;
                const n = countOf(f.id);
                return (
                  <DropdownMenuItem
                    key={f.id}
                    onSelect={() => {
                      setFilter(f.id);
                      setCourse(undefined);
                    }}
                    className="flex items-center justify-between gap-3 rounded-[9px] px-3 py-2 text-[13px] font-medium"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {active ? <Check className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--primary)' }} /> : <span className="h-3.5 w-3.5 shrink-0" />}
                      <span className="truncate">{f.label}</span>
                    </span>
                    {n !== null ? (
                      <span className="shrink-0 text-[12px] font-semibold tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        {n}
                      </span>
                    ) : null}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              aria-pressed={unreadOnly}
              onClick={() => setUnreadOnly((v) => !v)}
              className="focus-ring inline-flex h-9 items-center gap-1.5 rounded-[999px] px-3 text-[12.5px] font-semibold transition-colors"
              style={
                unreadOnly
                  ? { backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }
                  : { backgroundColor: 'var(--surface)', color: 'var(--text)', boxShadow: '0 0 0 1px var(--border)' }
              }
            >
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: unreadOnly ? 'var(--primary-fg)' : 'var(--primary)' }}
              />
              <span>Não lidas</span>
            </button>
            <button
              type="button"
              onClick={() => setRulesOpen(true)}
              aria-label="Regras"
              className="focus-ring inline-flex h-9 items-center gap-1.5 rounded-[999px] px-3 text-[12.5px] font-semibold transition-opacity active:opacity-80"
              style={{ backgroundColor: 'var(--surface)', color: 'var(--text)', boxShadow: '0 0 0 1px var(--border)' }}
            >
              <ListFilter className="h-3.5 w-3.5" aria-hidden />
              <span>Regras</span>
            </button>
          </div>
        </div>

        {/* Desktop (>=640px): chips por categoria */}
        <div className="hidden sm:flex sm:flex-wrap sm:items-center sm:gap-2" role="group" aria-label="Filtrar por categoria">
          {MAIL_FILTERS.map((f) => {
            const active = filter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                data-mail-filter={f.id}
                aria-pressed={active}
                onClick={() => {
                  setFilter(f.id);
                  setCourse(undefined);
                }}
                className={CHIP}
                style={chipStyle(active)}
              >
                {f.label}
                <span data-mail-count className="tabular-nums opacity-80">
                  {data ? (f.id === 'todas' ? data.counts.todas : data.counts[f.id]) : ''}
                </span>
              </button>
            );
          })}
        </div>

        {chips.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2" role="group" aria-label="Filtrar por cadeira" data-mail-courses>
            {chips.map((c) => {
              const active = course === c.courseId;
              return (
                <button
                  key={c.courseId ?? 'none'}
                  type="button"
                  data-mail-course={c.courseId ?? 'none'}
                  aria-pressed={active}
                  onClick={() => setCourse(active ? undefined : c.courseId)}
                  className={CHIP}
                  style={chipStyle(active)}
                >
                  <span className="truncate">{c.label}</span>
                  <span className="shrink-0 tabular-nums opacity-80">{c.count}</span>
                </button>
              );
            })}
          </div>
        ) : null}

        {/* Desktop (>=640px): busca + Só não lidas + Regras + Escrever */}
        <div className="hidden sm:flex sm:flex-wrap sm:items-center sm:gap-3">
          <label className="flex min-w-[220px] flex-1 items-center gap-2 rounded-[10px] px-3" style={{ backgroundColor: 'var(--surface-2)' }}>
            <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden />
            <input
              type="search"
              data-mail-search
              aria-label="Buscar e-mails"
              placeholder="Buscar por assunto, remetente ou texto"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 w-full bg-transparent text-[14px] outline-none"
              style={{ color: 'var(--text)' }}
            />
          </label>
          <label className="flex items-center gap-2 text-[13px] font-medium" style={{ color: 'var(--text)' }}>
            <Switch data-mail-unread-only checked={unreadOnly} onCheckedChange={setUnreadOnly} aria-label="Só não lidas" />
            Só não lidas
          </label>
          <button
            type="button"
            data-mail-rules-open
            onClick={() => setRulesOpen(true)}
            className={INBOX_BTN}
            style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
          >
            <ListFilter className="h-4 w-4" aria-hidden />
            Regras
          </button>
          <button
            type="button"
            data-mail-compose
            onClick={() => setCompose({ kind: 'new' })}
            className={INBOX_BTN_PRIMARY}
            style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
          >
            <PenLine className="h-4 w-4" aria-hidden />
            Escrever
          </button>
        </div>
      </div>

      {/* Mobile: botão flutuante Escrever no alcance do polegar, acima da dock */}
      {!selectedId && !compose ? (
        <button
          type="button"
          data-mail-mobile-compose
          onClick={() => setCompose({ kind: 'new' })}
          className="glass-btn-primary focus-ring fixed right-4 bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+76px)] z-20 inline-flex h-12 items-center gap-2 rounded-[999px] px-4 text-[14px] font-semibold transition-transform active:scale-95 sm:hidden"
        >
          <PenLine className="h-4 w-4" aria-hidden />
          <span>Escrever</span>
        </button>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[420px_minmax(0,1fr)]">
        <section aria-label="Lista de e-mails" data-mail-list className="glass-surface mb-14 overflow-hidden rounded-[16px] sm:mb-0 lg:rounded-[14px]">
          {isPending ? (
            <div aria-busy="true" className="h-64 animate-pulse" />
          ) : isError ? (
            <p className="p-5 text-[14px]" style={{ color: 'var(--text)' }}>
              Não consegui carregar os e-mails. Tente de novo em instantes.
            </p>
          ) : messages.length === 0 ? (
            <p data-mail-empty className="p-5 text-[14px]" style={{ color: 'var(--text-muted)' }}>
              Nenhum e-mail aqui.
            </p>
          ) : (
            <ul className="lg:max-h-[calc(100vh-260px)] lg:min-h-[240px] lg:overflow-y-auto">
              {messages.map((m) => (
                <li key={m.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--border)' }}>
                  <MailItem m={m} selected={m.id === selectedId} onOpen={() => open(m.id)} />
                </li>
              ))}
            </ul>
          )}
        </section>

        <section
          aria-label="Leitura"
          className={
            selectedId
              ? 'fixed inset-0 z-40 h-[100dvh] overflow-y-auto overscroll-contain bg-bg p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] lg:static lg:z-auto lg:h-auto lg:overflow-visible lg:bg-transparent lg:p-0'
              : 'hidden lg:block'
          }
        >
          {selectedId ? (
            <MailReader key={selectedId} query={detail} onBack={() => open(null)} onReply={(kind, original) => setCompose({ kind, original })} />
          ) : (
            <div className="glass-surface flex h-full min-h-[240px] items-center justify-center rounded-[14px] p-6 text-[14px]" style={{ color: 'var(--text-muted)' }}>
              Escolha um e-mail para ler.
            </div>
          )}
        </section>
      </div>

      <RulesSheet open={rulesOpen} onOpenChange={setRulesOpen} />
      {compose ? <Composer mode={compose} selfEmail={status?.email ?? null} onClose={() => setCompose(null)} /> : null}
    </div>
  );
}

function MailItem({ m, selected, onOpen }: { m: MailSummary; selected: boolean; onOpen: () => void }) {
  return (
    <button
      type="button"
      data-mail-item={m.id}
      aria-current={selected ? 'true' : undefined}
      onClick={onOpen}
      className="focus-ring flex w-full items-start gap-3 px-4 py-3 text-left transition-colors"
      style={{ backgroundColor: selected ? 'var(--surface-2)' : 'transparent', color: 'var(--text)' }}
    >
      <span className="mt-1.5 flex h-2 w-2 shrink-0 items-center justify-center" aria-hidden={!m.unread}>
        {m.unread ? <span data-unread className="h-2 w-2 rounded-full" style={{ backgroundColor: 'var(--primary)' }} /> : null}
        {m.unread ? <span className="sr-only">Não lido</span> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-3">
          <span data-mail-from className={`truncate text-[14px] ${m.unread ? 'font-bold' : 'font-medium'}`}>
            {m.fromName}
          </span>
          <span className="shrink-0 text-[12px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
            {mailShortDate(m.date)}
          </span>
        </span>
        <span data-mail-subject className={`block truncate text-[13px] ${m.unread ? 'font-semibold' : ''}`}>
          {m.subject || '(sem assunto)'}
        </span>
        <span className="block truncate text-[12px]" style={{ color: 'var(--text-muted)' }}>
          {m.snippet}
        </span>
        <span
          data-mail-badge
          className="mt-1.5 inline-flex rounded-[999px] px-2 py-0.5 text-[11px] font-semibold"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
        >
          {categoryBadge(m)}
        </span>
      </span>
    </button>
  );
}
