import type { MailListResponse, MailSummary } from '@faculdoug/core';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ListFilter, PenLine, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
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

const CHIP = 'focus-ring inline-flex h-8 items-center gap-1.5 rounded-[999px] px-3 text-[13px] font-semibold transition-colors';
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

  return (
    <div className="space-y-4">
      <div data-mail-toolbar className="glass-surface space-y-3 rounded-[14px] p-3.5">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtrar por categoria">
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
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtrar por cadeira" data-mail-courses>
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
                  {c.label}
                  <span className="tabular-nums opacity-80">{c.count}</span>
                </button>
              );
            })}
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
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
          <button type="button" data-mail-rules-open onClick={() => setRulesOpen(true)} className={INBOX_BTN} style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}>
            <ListFilter className="h-4 w-4" aria-hidden />
            Regras
          </button>
          <button type="button" data-mail-compose onClick={() => setCompose({ kind: 'new' })} className={INBOX_BTN_PRIMARY} style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}>
            <PenLine className="h-4 w-4" aria-hidden />
            Escrever
          </button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[420px_minmax(0,1fr)]">
        <section aria-label="Lista de e-mails" data-mail-list className="glass-surface overflow-hidden rounded-[14px]">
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
            <ul className="max-h-[calc(100vh-260px)] min-h-[240px] overflow-y-auto">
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
          className={selectedId ? 'fixed inset-0 z-40 overflow-y-auto bg-bg p-4 lg:static lg:z-auto lg:overflow-visible lg:bg-transparent lg:p-0' : 'hidden lg:block'}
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
