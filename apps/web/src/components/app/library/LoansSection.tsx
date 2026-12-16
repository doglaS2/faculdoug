// Seção "Empréstimos" de /app/biblioteca (design §16.6 da change add-push-notifications): porte literal do que está
// marcado com `data-loans-new` em docs/designs/biblioteca/emprestimos.html. Renova só a pedido do aluno, com
// confirmação.
import { localDate, type LibraryLoan } from '@faculdoug/core';
import { useQueryClient } from '@tanstack/react-query';
import { BookOpen, CircleAlert, CircleCheck, LogIn, RotateCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { HtmlAlertAction, HtmlAlertCancel, HtmlAlertDescription, HtmlAlertDialog, HtmlAlertTitle } from '@/components/app/HtmlDialog';
import { ApiError, getLibraryLoans, renewLibraryLoans } from '@/lib/api';
import { dayMonthIso, loansDueTomorrow, loanTag, renewResultLine, type LoanTag } from '@/lib/library';
import { queryKeys, useLibraryLoans } from '@/lib/queries';

const TAG_COLOR: Record<LoanTag, string> = {
  Atrasado: 'var(--danger)',
  Reservado: 'var(--text-muted)',
  'Vence amanhã': 'var(--warning)',
};

const RENEW_ERROR_TEXT: Record<string, string> = {
  not_renewable: 'Esse empréstimo não pode mais ser renovado. Atualize a página.',
  pergamum_unavailable: 'O Pergamum não respondeu. Nada foi renovado; tente mais tarde.',
  pergamum_renew_unknown: 'O Pergamum não confirmou a renovação. Confira a data na lista antes de tentar de novo.',
};

type ResultLine = { ok: boolean; text: string };

export function LoansSection() {
  const qc = useQueryClient();
  const loans = useLibraryLoans();
  const [params, setParams] = useSearchParams();
  const sectionRef = useRef<HTMLElement>(null);
  const [pending, setPending] = useState<LibraryLoan[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<ResultLine[] | null>(null);
  const today = localDate(Math.floor(Date.now() / 1000));

  // `?emprestimos` rola até a seção; `?emprestimos=renovar` também abre o diálogo com os que vencem amanhã. Lido uma
  // vez, quando a lista chega; o parâmetro sai da URL para um recarregamento não reabrir o diálogo.
  const deepLink = useRef(params.get('emprestimos'));
  useEffect(() => {
    if (deepLink.current === null || !loans.data) return;
    const mode = deepLink.current;
    deepLink.current = null;
    sectionRef.current?.scrollIntoView({ block: 'start' });
    if (mode === 'renovar') {
      const due = loansDueTomorrow(loans.data.loans, today);
      if (due.length > 0) setPending(due);
    }
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('emprestimos');
        return next;
      },
      { replace: true },
    );
  }, [loans.data, today, setParams]);

  const data = loans.data;
  const list = data?.status === 'ok' ? data.loans : [];
  const renewable = list.filter((l) => l.renewable);

  const confirm = async () => {
    if (!pending || busy) return;
    setBusy(true);
    const before = list;
    try {
      const res = await renewLibraryLoans(pending.map((l) => ({ codExemplar: l.codExemplar, codBibliotecaExemplar: l.codBibliotecaExemplar })));
      const after = await qc.fetchQuery({ queryKey: queryKeys.libraryLoans, queryFn: getLibraryLoans, staleTime: 0 });
      setResults(res.results.map((r) => ({ ok: r.ok, text: renewResultLine(r, before, after.loans) })));
    } catch (err) {
      const code = err instanceof ApiError ? err.code : null;
      if (code === 'pergamum_reconnect') await qc.invalidateQueries({ queryKey: queryKeys.libraryLoans });
      else toast(RENEW_ERROR_TEXT[code ?? ''] ?? 'Não foi possível renovar agora.');
    } finally {
      setBusy(false);
      setPending(null);
    }
  };

  if (!data) return null;

  return (
    <section ref={sectionRef} aria-labelledby="sec-loans" data-loans-section className="glass-surface space-y-5 rounded-[14px] p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-[10px]" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}>
            <BookOpen className="h-4 w-4" aria-hidden="true" />
          </span>
          <h2 id="sec-loans" className="text-[18px] font-semibold tracking-[-0.015em]">
            Empréstimos
          </h2>
        </div>
        {renewable.length > 1 && (
          <button
            type="button"
            data-loan-renew-all
            onClick={() => setPending(renewable)}
            className="focus-ring inline-flex h-10 items-center gap-2 rounded-[10px] px-4 text-[14px] font-semibold transition-opacity hover:opacity-90"
            style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
          >
            <RotateCw className="h-4 w-4" aria-hidden="true" />
            Renovar todos
          </button>
        )}
      </div>

      {data.status === 'ok' && list.length > 0 && (
        <div className="space-y-2.5">
          {list.map((loan) => {
            const tag = loanTag(loan, today);
            return (
              <div
                key={`${loan.codBibliotecaExemplar}-${loan.codExemplar}`}
                data-loan
                className="flex flex-col gap-3 rounded-[12px] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                style={{ backgroundColor: 'var(--surface-2)' }}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                    <span className="truncate text-[14px] font-semibold">{loan.title}</span>
                    {tag && (
                      <span className="inline-flex shrink-0 items-center rounded-[999px] px-2.5 py-0.5 text-[11px] font-medium" style={{ backgroundColor: 'var(--surface)', color: TAG_COLOR[tag] }}>
                        {tag}
                      </span>
                    )}
                  </div>
                  <p className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                    {loan.library} · Devolver até {dayMonthIso(loan.dueDate)} · Renovações {loan.renewals} de {loan.renewalsAllowed}
                  </p>
                </div>
                {loan.renewable && (
                  <button
                    type="button"
                    data-loan-renew
                    onClick={() => setPending([loan])}
                    className="focus-ring inline-flex h-9 items-center gap-2 rounded-[10px] px-3 text-[13px] font-medium transition-opacity hover:opacity-85"
                    style={{ backgroundColor: 'var(--surface)', color: 'var(--text)' }}
                  >
                    <RotateCw className="h-4 w-4" aria-hidden="true" />
                    Renovar
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {data.status === 'ok' && list.length === 0 && (
        <p className="rounded-[12px] p-4 text-[14px]" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)' }}>
          Nenhum empréstimo ativo.
        </p>
      )}

      {data.status !== 'ok' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] p-4" style={{ backgroundColor: 'var(--surface-2)' }}>
          <p className="text-[14px]">Entre de novo no app para ver seus empréstimos.</p>
          <a
            href="/login?reauth=1"
            className="focus-ring inline-flex h-10 items-center gap-2 rounded-[10px] px-4 text-[14px] font-semibold transition-opacity hover:opacity-90"
            style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
          >
            <LogIn className="h-4 w-4" aria-hidden="true" />
            Entrar
          </a>
        </div>
      )}

      {results && results.length > 0 && (
        <div data-loans-result role="status" className="space-y-2 rounded-[12px] p-4" style={{ backgroundColor: 'var(--surface-2)' }}>
          {results.map((r, i) => (
            <p key={i} className="flex items-center gap-2 text-[13px]">
              <span style={{ color: r.ok ? 'var(--success)' : 'var(--danger)' }}>
                {r.ok ? <CircleCheck className="h-4 w-4" aria-hidden="true" /> : <CircleAlert className="h-4 w-4" aria-hidden="true" />}
              </span>
              {r.text}
            </p>
          ))}
        </div>
      )}

      <HtmlAlertDialog
        open={pending !== null}
        onOpenChange={(open) => !open && !busy && setPending(null)}
        backdropClassName="modal-backdrop open fixed inset-0 z-50 flex items-center justify-center p-4"
        backdropStyle={{ background: 'var(--scrim)', backdropFilter: 'blur(8px)' }}
        panelClassName="modal-panel glass-surface relative w-full max-w-[420px] space-y-5 rounded-[14px] p-6"
      >
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px]" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--accent-2)' }}>
            <RotateCw className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <HtmlAlertTitle className="text-[16px] font-semibold">
              {pending && pending.length === 1 ? 'Renovar 1 empréstimo no Pergamum?' : `Renovar ${pending?.length ?? 0} empréstimos no Pergamum?`}
            </HtmlAlertTitle>
            <HtmlAlertDescription className="text-[13px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              O Pergamum manda um e-mail a cada renovação.
            </HtmlAlertDescription>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2.5">
          <HtmlAlertCancel
            data-loans-cancel
            disabled={busy}
            className="focus-ring min-h-[44px] sm:h-10 sm:min-h-0 rounded-[10px] px-4 text-[14px] font-medium transition-opacity hover:opacity-85"
            style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
          >
            Cancelar
          </HtmlAlertCancel>
          <HtmlAlertAction
            data-loans-confirm
            disabled={busy}
            onClick={(e) => {
              e.preventDefault();
              void confirm();
            }}
            className="focus-ring min-h-[44px] sm:h-10 sm:min-h-0 rounded-[10px] px-4 text-[14px] font-semibold transition-opacity hover:opacity-90"
            style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
          >
            Renovar
          </HtmlAlertAction>
        </div>
      </HtmlAlertDialog>
    </section>
  );
}
