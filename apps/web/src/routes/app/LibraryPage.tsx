// Aba Biblioteca (design §6.3 e §6.4 da change add-library): bibliografia das cadeiras e busca no Pergamum.
import type { LibraryTitle } from '@faculdoug/core';
import { ArrowUpRight, ChevronDown, Search } from 'lucide-react';
import { useState } from 'react';
import { ApiError } from '@/lib/api';
import { formatAlegrete, libraryErrorText, type AlegreteTone } from '@/lib/library';
import { useLibraryBibliography, useLibraryCopies, useLibrarySearch } from '@/lib/queries';
import { safeHttpUrl } from '@/lib/url';
import { useDebounced } from '@/lib/use-debounced';

const TONE_COLOR: Record<AlegreteTone, string> = {
  available: 'var(--success)',
  loan: 'var(--warning)',
  none: 'var(--text-muted)',
};

function errorCodeOf(err: unknown): string | null {
  return err instanceof ApiError ? err.code : null;
}

function TitleCopies({ id }: { id: string }) {
  const { data, isPending, isError, refetch } = useLibraryCopies(id);

  if (isPending) {
    return (
      <div data-library-copies className="flex items-start gap-2 text-[13px]" style={{ color: 'var(--text-muted)' }}>
        <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: 'var(--text-muted)' }} />
        <span>Consultando exemplares…</span>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div data-library-copies className="flex flex-wrap items-center gap-2 text-[13px]" style={{ color: 'var(--text)' }}>
        <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: 'var(--text-muted)' }} />
        <span>Não consegui consultar os exemplares.</span>
        <button
          type="button"
          onClick={() => void refetch()}
          className="focus-ring rounded-[8px] px-2 py-0.5 text-[12px] font-semibold underline"
          style={{ color: 'var(--text)' }}
        >
          Tentar de novo
        </button>
      </div>
    );
  }

  const { tone, lines } = formatAlegrete(data);
  return (
    <div data-library-copies className="flex items-start gap-2 text-[13px]">
      <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: TONE_COLOR[tone] }} />
      <div className="min-w-0 space-y-0.5">
        {lines.map((line, idx) => (
          <p key={`${idx}-${line}`} style={{ color: idx === 0 ? 'var(--text)' : 'var(--text-muted)' }}>
            {line}
          </p>
        ))}
      </div>
    </div>
  );
}

function LibraryTitleRow({ item }: { item: LibraryTitle }) {
  const meta = [item.author, item.year !== null ? String(item.year) : null, item.kindLabel || null].filter(Boolean).join(' · ');
  const detailHref = safeHttpUrl(item.pergamumUrl);
  const openHref = item.kind === 'ebook' ? safeHttpUrl(item.openUrl) : null;

  return (
    <div data-library-title={item.id} data-kind={item.kind} className="space-y-2">
      <div className="space-y-0.5">
        <p className="text-[15px] font-medium leading-snug" style={{ color: 'var(--text)' }}>
          {item.title}
        </p>
        {meta ? (
          <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
            {meta}
          </p>
        ) : null}
      </div>

      {item.kind === 'ebook' ? (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex items-center rounded-[999px] px-2.5 py-0.5 text-[12px] font-semibold"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
            >
              E-book
            </span>
            {openHref ? (
              <a
                data-library-open
                href={openHref}
                target="_blank"
                rel="noopener noreferrer"
                className="focus-ring inline-flex items-center gap-1 rounded-[8px] px-2 py-0.5 text-[13px] font-semibold underline"
                style={{ color: 'var(--accent-2)' }}
              >
                <span>Abrir no Pergamum</span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="sr-only"> (abre em nova aba)</span>
              </a>
            ) : null}
          </div>
          {openHref ? (
            <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              Nem todo e-book abre no Pergamum.
            </p>
          ) : null}
        </div>
      ) : (
        <TitleCopies id={item.id} />
      )}

      {detailHref ? (
        <div>
          <a
            data-library-detail
            href={detailHref}
            target="_blank"
            rel="noopener noreferrer"
            className="focus-ring inline-flex items-center gap-1 rounded-[8px] text-[13px] font-medium underline"
            style={{ color: 'var(--text-muted)' }}
          >
            <span>Ver no Pergamum</span>
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="sr-only"> (abre em nova aba)</span>
          </a>
        </div>
      ) : null}
    </div>
  );
}

function CourseBibliographyItem({
  course,
}: {
  course: { code: string; name: string; items: LibraryTitle[] };
}) {
  const [open, setOpen] = useState(false);
  const count = course.items.length;

  return (
    <details
      data-library-course={course.code}
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
      className="glass-surface rounded-[14px]"
    >
      <summary
        className="focus-ring flex cursor-pointer list-none items-center justify-between gap-3 rounded-[14px] px-4 py-3.5 text-[15px] font-medium"
        style={{ color: 'var(--text)' }}
      >
        <span>
          {course.name} · {count} {count === 1 ? 'livro' : 'livros'}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          style={{ color: 'var(--text-muted)' }}
          aria-hidden="true"
        />
      </summary>
      {open ? (
        <ul className="divide-y border-t" style={{ borderColor: 'var(--border)' }}>
          {course.items.map((item) => (
            <li key={item.id} className="p-4" style={{ borderColor: 'var(--border)' }}>
              <LibraryTitleRow item={item} />
            </li>
          ))}
        </ul>
      ) : null}
    </details>
  );
}

function LibraryErrorAlert({ code, onRetry }: { code: string | null; onRetry: () => void }) {
  return (
    <div role="alert" className="glass-surface flex flex-wrap items-center justify-between gap-3 rounded-[14px] p-4">
      <p className="text-[14px]" style={{ color: 'var(--text)' }}>
        {libraryErrorText(code)}
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="focus-ring inline-flex h-9 items-center rounded-[10px] px-4 text-[13px] font-semibold"
        style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
      >
        Tentar de novo
      </button>
    </div>
  );
}

function BibliographySection() {
  const bibliography = useLibraryBibliography();

  return (
    <section data-library-bibliography className="space-y-3">
      <h2 className="text-[18px] font-semibold tracking-[-0.015em]" style={{ color: 'var(--text)' }}>
        Bibliografia das cadeiras
      </h2>

      {bibliography.isPending ? (
        <div aria-busy="true" className="glass-surface h-28 animate-pulse rounded-[14px]" />
      ) : bibliography.isError ? (
        <LibraryErrorAlert code={errorCodeOf(bibliography.error)} onRetry={() => void bibliography.refetch()} />
      ) : bibliography.data.courses.length === 0 && bibliography.data.missing.length === 0 ? (
        <p className="glass-surface rounded-[14px] p-4 text-[14px]" style={{ color: 'var(--text-muted)' }}>
          Nenhuma cadeira no semestre atual.
        </p>
      ) : (
        <div className="space-y-2.5">
          {bibliography.data.courses.map((course) => (
            <CourseBibliographyItem key={course.code} course={course} />
          ))}
          {bibliography.data.missing.length > 0 ? (
            <p data-library-missing className="px-1 text-[13px]" style={{ color: 'var(--text-muted)' }}>
              Sem bibliografia no Pergamum: {bibliography.data.missing.map((m) => m.name).join(', ')}.
            </p>
          ) : null}
        </div>
      )}
    </section>
  );
}

function CatalogSearchSection() {
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim(), 300);
  const catalog = useLibrarySearch(q);

  const pages = catalog.data?.pages ?? [];
  const items = pages.flatMap((p) => p.items);
  const total = pages[0]?.total ?? 0;
  const resultQuery = pages[0]?.query ?? q;
  const retryCatalog = () => void (catalog.isFetchNextPageError ? catalog.fetchNextPage() : catalog.refetch());

  return (
    <section data-library-search className="space-y-3">
      <h2 className="text-[18px] font-semibold tracking-[-0.015em]" style={{ color: 'var(--text)' }}>
        Buscar no acervo
      </h2>

      <label
        className="glass-surface flex h-11 w-full items-center gap-2.5 rounded-[999px] px-4 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--ring)]"
        style={{ color: 'var(--text)' }}
      >
        <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
        <input
          type="search"
          data-library-search-input
          aria-label="Buscar no acervo do Pergamum"
          placeholder="Título, autor ou assunto"
          maxLength={120}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-full w-full bg-transparent text-[16px] outline-none"
          style={{ color: 'var(--text)' }}
        />
      </label>

      {q.length < 3 ? (
        <p className="px-1 text-[14px]" style={{ color: 'var(--text-muted)' }}>
          Digite pelo menos 3 letras.
        </p>
      ) : catalog.isPending && !catalog.data ? (
        <div aria-busy="true" className="glass-surface h-32 animate-pulse rounded-[14px]" />
      ) : catalog.isError && (!catalog.data || total === 0) ? (
        <LibraryErrorAlert code={errorCodeOf(catalog.error)} onRetry={() => void catalog.refetch()} />
      ) : total === 0 ? (
        <p data-library-empty className="glass-surface rounded-[14px] p-4 text-[14px]" style={{ color: 'var(--text-muted)' }}>
          Nada encontrado no acervo para &quot;{resultQuery}&quot;.
        </p>
      ) : (
        <div className="space-y-3">
          <ul data-library-results className="glass-surface divide-y rounded-[14px]" style={{ borderColor: 'var(--border)' }}>
            {items.map((item) => (
              <li key={item.id} className="p-4" style={{ borderColor: 'var(--border)' }}>
                <LibraryTitleRow item={item} />
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
              {total} {total === 1 ? 'resultado' : 'resultados'}
            </p>
            {catalog.hasNextPage ? (
              <button
                type="button"
                data-library-more
                disabled={catalog.isFetchingNextPage || catalog.isPlaceholderData}
                onClick={() => void catalog.fetchNextPage()}
                className="focus-ring inline-flex h-9 items-center rounded-[10px] px-4 text-[13px] font-semibold disabled:opacity-60"
                style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
              >
                {catalog.isFetchingNextPage ? 'Carregando…' : 'Mostrar mais'}
              </button>
            ) : null}
          </div>
          {catalog.isError ? <LibraryErrorAlert code={errorCodeOf(catalog.error)} onRetry={retryCatalog} /> : null}
        </div>
      )}
    </section>
  );
}

export default function LibraryPage() {
  return (
    <main data-library className="mx-auto w-full max-w-[1200px] flex-1 space-y-4 px-4 pt-1 pb-2 sm:space-y-6 sm:py-5 lg:px-8">
      <BibliographySection />
      <CatalogSearchSection />
    </main>
  );
}
