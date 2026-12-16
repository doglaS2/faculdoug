// Aba Biblioteca (design §6.3 e §6.4 da change add-library): bibliografia das cadeiras e busca no Pergamum.
import type { LibraryBibliographyResponse, LibraryCopies, LibraryKind, LibraryTitle } from '@faculdoug/core';
import { NumberTicker } from '@/components/magicui/number-ticker';
import {
  AlertCircle,
  ArrowUpRight,
  BookMarked,
  BookOpen,
  BookX,
  ChevronDown,
  Disc3,
  Info,
  Loader2,
  Search,
  Tablet,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { ApiError } from '@/lib/api';
import {
  countTitleKinds,
  deriveSearchSuggestions,
  formatAlegrete,
  libraryCopiesErrorText,
  libraryErrorText,
  summarizeBibliography,
  type AlegreteTone,
} from '@/lib/library';
import { useLibraryBibliography, useLibraryCopies, useLibrarySearch } from '@/lib/queries';
import { LoansSection } from '@/components/app/library/LoansSection';
import { safeHttpUrl } from '@/lib/url';
import { useDebounced } from '@/lib/use-debounced';

type KindFilter = 'all' | 'physical' | 'ebook';

const TONE_COLOR: Record<AlegreteTone, string> = {
  available: 'var(--success)',
  loan: 'var(--warning)',
  none: 'var(--text-muted)',
};

function errorCodeOf(err: unknown): string | null {
  return err instanceof ApiError ? err.code : null;
}

function deterministicSpineHeight(id: string, minPx: number, maxPx: number): number {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  const ratio = (Math.abs(hash) % 100) / 100;
  return Math.round(minPx + ratio * (maxPx - minPx));
}

function BookSpineMark({ kind }: { kind: LibraryKind }) {
  if (kind === 'ebook') {
    return (
      <span
        aria-hidden="true"
        className="relative flex h-[46px] w-[36px] shrink-0 items-center justify-center rounded-[9px]"
        style={{
          backgroundColor: 'var(--accent)',
          color: 'var(--accent-2)',
          boxShadow: 'inset 0 0 0 1px var(--lib-spine-ebook-crease)',
        }}
      >
        <Tablet className="h-4 w-4" strokeWidth={1.75} />
      </span>
    );
  }

  if (kind === 'other') {
    return (
      <span
        aria-hidden="true"
        className="relative flex h-[46px] w-[36px] shrink-0 items-center justify-center rounded-[9px]"
        style={{
          backgroundColor: 'var(--lib-spine-other)',
          color: 'var(--text-muted)',
          boxShadow: 'inset 0 0 0 1px var(--lib-spine-other-crease)',
        }}
      >
        <Disc3 className="h-4 w-4" strokeWidth={1.75} />
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className="relative flex h-[46px] w-[36px] shrink-0 items-center justify-center overflow-hidden rounded-[8px] pl-1"
      style={{
        backgroundColor: 'var(--lib-spine-book)',
        color: 'var(--text)',
        boxShadow: 'inset 0 0 0 1px var(--lib-spine-book-crease)',
      }}
    >
      <span
        className="absolute inset-y-0 left-[5px] w-px"
        style={{ backgroundColor: 'var(--lib-spine-book-crease)' }}
      />
      <BookOpen className="h-4 w-4 opacity-80" strokeWidth={1.75} />
    </span>
  );
}

function CopyAvailabilityMeter({ copies }: { copies: LibraryCopies['alegrete'] }) {
  if (copies.total <= 0) return null;

  const cap = 10;
  const totalSlots = Math.min(copies.total, cap);
  const scale = copies.total > cap ? cap / copies.total : 1;

  const alloc = {
    available: Math.round(copies.available * scale),
    localOnly: Math.round(copies.localOnly * scale),
    onLoan: Math.round(copies.onLoan * scale),
    unavailable: Math.round(copies.unavailable * scale),
  };

  // Garante visibilidade mínima para categorias com ao menos 1 exemplar.
  if (copies.available > 0 && alloc.available === 0) alloc.available = 1;
  if (copies.localOnly > 0 && alloc.localOnly === 0) alloc.localOnly = 1;
  if (copies.onLoan > 0 && alloc.onLoan === 0) alloc.onLoan = 1;

  const segments: string[] = [];
  for (let i = 0; i < alloc.available && segments.length < totalSlots; i += 1) segments.push('var(--success)');
  for (let i = 0; i < alloc.localOnly && segments.length < totalSlots; i += 1) segments.push('var(--accent-2)');
  for (let i = 0; i < alloc.onLoan && segments.length < totalSlots; i += 1) segments.push('var(--warning)');
  while (segments.length < totalSlots) segments.push('var(--lib-segment-empty)');

  return (
    <span aria-hidden="true" className="inline-flex items-center gap-[3px]">
      {segments.map((color, idx) => (
        <span
          key={idx}
          className="h-3 w-[5px] rounded-[2px]"
          style={{ backgroundColor: color }}
        />
      ))}
    </span>
  );
}

function TitleCopies({ id }: { id: string }) {
  const { data, isPending, isError, error, refetch } = useLibraryCopies(id);

  if (isPending) {
    return (
      <div
        data-library-copies
        className="flex items-center gap-2 text-[13px]"
        style={{ color: 'var(--text-muted)' }}
      >
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
        <span>Consultando exemplares…</span>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div
        data-library-copies
        className="flex flex-wrap items-center gap-2 text-[13px]"
        style={{ color: 'var(--text)' }}
      >
        <span
          aria-hidden="true"
          className="h-2 w-2 shrink-0 rounded-full"
          style={{ backgroundColor: 'var(--text-muted)' }}
        />
        <span>{libraryCopiesErrorText(errorCodeOf(error))}</span>
        <button
          type="button"
          onClick={() => void refetch()}
          className="focus-ring library-action-btn rounded-[8px] px-2.5 py-1 text-[12px] font-semibold"
          style={{
            backgroundColor: 'var(--surface-2)',
            color: 'var(--text)',
            boxShadow: 'var(--lib-inset-ring)',
          }}
        >
          Tentar de novo
        </button>
      </div>
    );
  }

  const { tone, lines } = formatAlegrete(data);
  const volumeCount = data.alegrete.volumes.length;
  const primaryLine = lines[0];
  const restLines = lines.slice(1);
  const volumeStartIdx = volumeCount > 0 ? Math.max(0, restLines.length - volumeCount) : restLines.length;
  const detailLines = restLines.slice(0, volumeStartIdx);
  const volumeLines = restLines.slice(volumeStartIdx);

  return (
    <div data-library-copies className="space-y-1.5 text-[13px]">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span className="inline-flex items-center gap-2">
          <span
            aria-hidden="true"
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: TONE_COLOR[tone] }}
          />
          <span className="font-medium tabular-nums" style={{ color: 'var(--text)' }}>
            {primaryLine}
          </span>
        </span>
        <CopyAvailabilityMeter copies={data.alegrete} />
      </div>

      {detailLines.map((line, idx) => (
        <p key={`${idx}-${line}`} className="text-[12.5px] leading-snug tabular-nums" style={{ color: 'var(--text-muted)' }}>
          {line}
        </p>
      ))}

      {volumeLines.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {volumeLines.map((line, idx) => (
            <span
              key={`${idx}-${line}`}
              className="inline-flex items-center rounded-[7px] px-2 py-0.5 text-[12px] tabular-nums"
              style={{
                backgroundColor: 'var(--surface-2)',
                color: 'var(--text-muted)',
                boxShadow: 'var(--lib-inset-ring)',
              }}
            >
              {line}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function LibraryTitleRow({ item }: { item: LibraryTitle }) {
  const metaParts = [item.author, item.year !== null ? String(item.year) : null, item.kindLabel || null].filter(Boolean);
  const detailHref = safeHttpUrl(item.pergamumUrl);
  const openHref = item.kind === 'ebook' ? safeHttpUrl(item.openUrl) : null;

  return (
    <div data-library-title={item.id} data-kind={item.kind} className="flex items-start gap-3.5">
      <BookSpineMark kind={item.kind} />

      <div className="min-w-0 flex-1 space-y-2.5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="min-w-0 flex-1 text-[15px] font-semibold leading-snug" style={{ color: 'var(--text)' }}>
              {item.title}
            </p>
            {item.kind === 'ebook' ? (
              <span
                className="inline-flex shrink-0 items-center rounded-[999px] px-2.5 py-0.5 text-[11.5px] font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
              >
                E-book
              </span>
            ) : null}
          </div>

          {metaParts.length > 0 ? (
            <p className="text-[13px] leading-snug tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {metaParts.join(' · ')}
            </p>
          ) : null}
        </div>

        {item.kind === 'ebook' ? (
          openHref ? (
            <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              Nem todo e-book abre no Pergamum.
            </p>
          ) : null
        ) : (
          <TitleCopies id={item.id} />
        )}

        {openHref || detailHref ? (
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {openHref ? (
              <a
                data-library-open
                href={openHref}
                target="_blank"
                rel="noopener noreferrer"
                className="focus-ring library-action-btn inline-flex min-h-[36px] items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-[13px] font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
              >
                <span>Abrir no Pergamum</span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="sr-only"> (abre em nova aba)</span>
              </a>
            ) : null}
            {detailHref ? (
              <a
                data-library-detail
                href={detailHref}
                target="_blank"
                rel="noopener noreferrer"
                className="focus-ring library-action-btn inline-flex min-h-[36px] items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-[13px] font-medium"
                style={{
                  backgroundColor: 'var(--surface-2)',
                  color: 'var(--text)',
                  boxShadow: 'var(--lib-inset-ring)',
                }}
              >
                <span>Ver no Pergamum</span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="sr-only"> (abre em nova aba)</span>
              </a>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function KindFilterPills({
  value,
  onChange,
  physicalCount,
  ebookCount,
  totalCount,
}: {
  value: KindFilter;
  onChange: (next: KindFilter) => void;
  physicalCount: number;
  ebookCount: number;
  totalCount: number;
}) {
  if (physicalCount === 0 || ebookCount === 0) return null;

  const options: { id: KindFilter; label: string; count: number }[] = [
    { id: 'all', label: 'Todos', count: totalCount },
    { id: 'physical', label: 'Físicos', count: physicalCount },
    { id: 'ebook', label: 'E-books', count: ebookCount },
  ];

  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar por formato">
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.id)}
            className="focus-ring inline-flex h-8 items-center gap-1.5 rounded-[999px] px-3 text-[12px] font-semibold transition-colors"
            style={
              active
                ? { backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }
                : {
                    backgroundColor: 'var(--surface-2)',
                    color: 'var(--text-muted)',
                    boxShadow: 'var(--lib-inset-ring)',
                  }
            }
          >
            <span>{opt.label}</span>
            <span className="tabular-nums opacity-85">{opt.count}</span>
          </button>
        );
      })}
    </div>
  );
}

function MiniShelfSpines({ items }: { items: readonly LibraryTitle[] }) {
  const preview = items.slice(0, 12);
  if (preview.length === 0) return null;

  return (
    <span aria-hidden="true" className="hidden items-end gap-[2.5px] sm:inline-flex">
      {preview.map((item) => {
        const h = deterministicSpineHeight(item.id, 9, 15);
        const isEbook = item.kind === 'ebook';
        return (
          <span
            key={item.id}
            className="w-[3.5px] rounded-[1.5px]"
            style={{
              height: `${h}px`,
              backgroundColor: isEbook ? 'var(--primary)' : 'var(--border)',
              opacity: isEbook ? 0.85 : 1,
            }}
          />
        );
      })}
    </span>
  );
}

function CourseBibliographyItem({
  course,
}: {
  course: { code: string; name: string; items: LibraryTitle[] };
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<KindFilter>('all');
  const count = course.items.length;
  const kinds = useMemo(() => countTitleKinds(course.items), [course.items]);
  const physicalCount = kinds.book + kinds.other;

  const visibleItems = useMemo(() => {
    if (filter === 'ebook') return course.items.filter((i) => i.kind === 'ebook');
    if (filter === 'physical') return course.items.filter((i) => i.kind !== 'ebook');
    return course.items;
  }, [course.items, filter]);

  return (
    <details
      data-library-course={course.code}
      open={open}
      onToggle={(e) => {
        const nextOpen = e.currentTarget.open;
        setOpen(nextOpen);
        if (!nextOpen) setFilter('all');
      }}
      className="library-course-card overflow-hidden rounded-[16px]"
    >
      <summary
        className="library-course-summary focus-ring flex min-h-[92px] cursor-pointer list-none items-center justify-between gap-3 px-4 py-3.5"
        style={{ color: 'var(--text)' }}
      >
        <span className="flex min-w-0 flex-1 items-center gap-3.5">
          <span
            aria-hidden="true"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] transition-colors"
            style={
              open
                ? { backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }
                : {
                    backgroundColor: 'var(--surface-2)',
                    color: 'var(--text-muted)',
                    boxShadow: 'var(--lib-inset-ring)',
                  }
            }
          >
            <BookMarked className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </span>

          <span className="min-w-0 flex-1 space-y-1">
            <span className="block text-[15px] font-semibold leading-snug" style={{ color: 'var(--text)' }}>
              {course.name}
            </span>

            <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px]" style={{ color: 'var(--text-muted)' }}>
              <span className="font-medium tabular-nums">{course.code}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums" data-library-course-count>
                {[
                  physicalCount > 0 ? `${physicalCount} ${physicalCount === 1 ? 'físico' : 'físicos'}` : null,
                  kinds.ebook > 0 ? `${kinds.ebook} ${kinds.ebook === 1 ? 'e-book' : 'e-books'}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || `${count} ${count === 1 ? 'livro' : 'livros'}`}
              </span>
              <MiniShelfSpines items={course.items} />
            </span>
          </span>
        </span>

        <span
          aria-hidden="true"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors"
          style={
            open
              ? { backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }
              : { backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)' }
          }
        >
          <ChevronDown
            className={`h-4 w-4 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${open ? 'rotate-180' : ''}`}
          />
        </span>
      </summary>

      {open ? (
        <div className="library-shelf-body border-t" style={{ borderColor: 'var(--border)' }}>
          {physicalCount > 0 && kinds.ebook > 0 ? (
            <div
              className="flex items-center justify-between gap-2 border-b px-4 py-2.5"
              style={{ borderColor: 'var(--border)' }}
            >
              <KindFilterPills
                value={filter}
                onChange={setFilter}
                physicalCount={physicalCount}
                ebookCount={kinds.ebook}
                totalCount={count}
              />
            </div>
          ) : null}

          <ul className="divide-y" style={{ borderColor: 'var(--border)' }}>
            {visibleItems.map((item) => (
              <li
                key={item.id}
                className="library-title-item p-4"
                style={{ borderColor: 'var(--border)' }}
              >
                <LibraryTitleRow item={item} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </details>
  );
}

function LibraryErrorAlert({ code, onRetry }: { code: string | null; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="glass-surface flex flex-wrap items-center justify-between gap-3 rounded-[14px] p-4"
      style={{ border: '1px solid var(--border)' }}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--danger)' }} aria-hidden="true" />
        <p className="text-[14px] leading-snug" style={{ color: 'var(--text)' }}>
          {libraryErrorText(code)}
        </p>
      </div>
      <button
        type="button"
        onClick={onRetry}
        className="focus-ring glass-btn-primary inline-flex h-10 shrink-0 items-center rounded-[10px] px-4 text-[13px] font-semibold"
      >
        Tentar de novo
      </button>
    </div>
  );
}

function BookshelfSculpture({ data }: { data: LibraryBibliographyResponse | undefined }) {
  const spines = useMemo(() => {
    if (!data) return [];
    return data.courses.flatMap((course) => course.items).slice(0, 22);
  }, [data]);

  const stats = useMemo(() => (data ? summarizeBibliography(data) : null), [data]);
  const placeholderHeights = [34, 48, 38, 54, 32, 44, 50, 36, 42];
  const physicalTotal = stats ? stats.physicalCount + stats.otherCount : 0;
  const dense = spines.length > 12;

  return (
    <div aria-hidden="true" className="hidden min-w-[168px] max-w-[260px] shrink-0 flex-col items-end justify-end gap-2 md:flex">
      <div className="flex h-[60px] w-full items-end justify-end gap-[5px] px-2">
        {spines.length > 0
          ? spines.map((item, idx) => {
              const isEbook = item.kind === 'ebook';
              const height = deterministicSpineHeight(item.id, 34, 56);
              const width = dense ? 7 : 9 + (height % 4);
              const isLast = idx === spines.length - 1 && spines.length >= 4;
              return (
                <span
                  key={item.id}
                  className={`relative rounded-t-[3px] rounded-b-[1px] ${isLast ? 'ml-1.5 -rotate-[9deg] origin-bottom' : ''}`}
                  style={{
                    width: `${width}px`,
                    height: `${height}px`,
                    backgroundColor: isEbook ? 'var(--primary)' : 'var(--lib-hero-spine)',
                    boxShadow: isEbook
                      ? 'inset 0 1px 0 rgba(255,255,255,0.34)'
                      : 'var(--lib-hero-spine-ring)',
                  }}
                >
                  <span
                    className="absolute inset-x-[2px] top-[7px] h-[2px] rounded-full"
                    style={{
                      backgroundColor: isEbook ? 'rgba(255,255,255,0.45)' : 'var(--lib-hero-rail)',
                    }}
                  />
                </span>
              );
            })
          : placeholderHeights.map((height, idx) => (
              <span
                key={idx}
                className="w-[10px] rounded-t-[3px] rounded-b-[1px]"
                style={{
                  height: `${height}px`,
                  backgroundColor: idx % 4 === 1 ? 'var(--accent)' : 'var(--lib-hero-spine)',
                  boxShadow: 'var(--lib-hero-spine-ring)',
                  opacity: 0.78,
                }}
              />
            ))}
      </div>
      <div className="h-[2px] w-full rounded-full" style={{ backgroundColor: 'var(--lib-hero-rail)' }} />
      <p className="text-[12px] font-medium tabular-nums" style={{ color: 'var(--text-muted)' }}>
        {stats && stats.totalTitles > 0
          ? [
              physicalTotal > 0 ? `${physicalTotal} ${physicalTotal === 1 ? 'físico' : 'físicos'}` : null,
              stats.ebookCount > 0 ? `${stats.ebookCount} ${stats.ebookCount === 1 ? 'e-book' : 'e-books'}` : null,
            ]
              .filter(Boolean)
              .join(' · ')
          : 'Pergamum · Campus Alegrete'}
      </p>
    </div>
  );
}

function ReadingRoomHero({
  data,
  isPending,
  onFocusSearch,
}: {
  data: LibraryBibliographyResponse | undefined;
  isPending: boolean;
  onFocusSearch: () => void;
}) {
  const stats = useMemo(() => (data ? summarizeBibliography(data) : null), [data]);

  return (
    <section
      aria-label="Resumo da biblioteca"
      className="relative overflow-hidden rounded-[20px] p-5 sm:p-6"
      style={{
        background: 'var(--hero-tint)',
        boxShadow: 'var(--glass-card-shadow)',
        border: '1px solid var(--lib-hero-border)',
      }}
    >
      <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
        <div className="min-w-0 flex-1 space-y-4">
          <div className="space-y-1.5">
            <p
              className="text-[24px] font-semibold leading-tight tracking-[-0.02em] sm:text-[28px]"
              style={{ color: 'var(--text)' }}
            >
              Acervo e bibliografia
            </p>
            <p className="max-w-[64ch] text-[14px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              Leituras das cadeiras do semestre e exemplares no Campus Alegrete
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
            {isPending ? (
              <div aria-busy="true" className="flex items-center gap-4">
                <div className="h-5 w-24 animate-pulse rounded-[6px]" style={{ backgroundColor: 'var(--surface-2)' }} />
                <div className="h-5 w-28 animate-pulse rounded-[6px]" style={{ backgroundColor: 'var(--surface-2)' }} />
              </div>
            ) : stats && stats.courseCount > 0 ? (
              <>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[20px] font-bold leading-none tabular-nums" style={{ color: 'var(--text)' }}>
                    <NumberTicker value={stats.courseCount} />
                  </span>
                  <span className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
                    {stats.courseCount === 1 ? 'cadeira com plano' : 'cadeiras com plano'}
                  </span>
                </div>
                <span aria-hidden="true" className="h-4 w-px" style={{ backgroundColor: 'var(--border)' }} />
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[20px] font-bold leading-none tabular-nums" style={{ color: 'var(--text)' }}>
                    <NumberTicker value={stats.totalTitles} />
                  </span>
                  <span className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
                    {stats.totalTitles === 1 ? 'título indicado' : 'títulos indicados'}
                  </span>
                </div>
                {stats.ebookCount > 0 ? (
                  <>
                    <span aria-hidden="true" className="hidden h-4 w-px sm:block" style={{ backgroundColor: 'var(--border)' }} />
                    <div className="hidden items-baseline gap-1.5 sm:flex">
                      <span className="text-[20px] font-bold leading-none tabular-nums" style={{ color: 'var(--accent-2)' }}>
                        <NumberTicker value={stats.ebookCount} />
                      </span>
                      <span className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
                        {stats.ebookCount === 1 ? 'e-book' : 'e-books'}
                      </span>
                    </div>
                  </>
                ) : null}
              </>
            ) : (
              <p className="text-[13px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Catálogo público do Pergamum · Unipampa Alegrete
              </p>
            )}
          </div>

          <div className="pt-0.5 lg:hidden">
            <button
              type="button"
              onClick={onFocusSearch}
              className="focus-ring library-action-btn inline-flex min-h-[40px] items-center gap-2 rounded-[11px] px-3.5 text-[13.5px] font-semibold"
              style={{
                backgroundColor: 'var(--surface)',
                color: 'var(--text)',
                boxShadow: 'var(--glass-btn-shadow)',
              }}
            >
              <Search className="h-4 w-4" style={{ color: 'var(--accent-2)' }} aria-hidden="true" />
              <span>Buscar no acervo</span>
            </button>
          </div>
        </div>

        <BookshelfSculpture data={data} />
      </div>
    </section>
  );
}

function BibliographySkeleton() {
  return (
    <div aria-busy="true" className="space-y-2.5">
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          className="library-course-card flex h-[70px] items-center gap-3.5 rounded-[16px] px-4"
        >
          <div className="h-10 w-10 shrink-0 animate-pulse rounded-[11px]" style={{ backgroundColor: 'var(--surface-2)' }} />
          <div className="flex-1 space-y-2">
            <div className="h-4 w-3/4 animate-pulse rounded-[6px]" style={{ backgroundColor: 'var(--surface-2)' }} />
            <div className="h-3 w-1/3 animate-pulse rounded-[6px]" style={{ backgroundColor: 'var(--surface-2)' }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function BibliographySection({
  bibliography,
}: {
  bibliography: ReturnType<typeof useLibraryBibliography>;
}) {
  const courseCount = bibliography.data?.courses.length ?? 0;

  return (
    <section data-library-bibliography className="glass-surface h-full space-y-4 rounded-[20px] p-4 sm:p-6">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[18px] font-semibold tracking-[-0.015em]" style={{ color: 'var(--text)' }}>
          Bibliografia das cadeiras
        </h2>
        {courseCount > 0 ? (
          <span
            className="inline-flex items-center rounded-[999px] px-2.5 py-0.5 text-[12px] font-semibold tabular-nums"
            style={{
              backgroundColor: 'var(--surface-2)',
              color: 'var(--text-muted)',
              boxShadow: 'var(--lib-inset-ring)',
            }}
          >
            {courseCount} {courseCount === 1 ? 'cadeira' : 'cadeiras'}
          </span>
        ) : null}
      </div>

      {bibliography.isPending ? (
        <BibliographySkeleton />
      ) : bibliography.isError ? (
        <LibraryErrorAlert code={errorCodeOf(bibliography.error)} onRetry={() => void bibliography.refetch()} />
      ) : bibliography.data.courses.length === 0 && bibliography.data.missing.length === 0 ? (
        <div className="library-course-card flex items-start gap-3 rounded-[16px] p-5">
          <span
            aria-hidden="true"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px]"
            style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)' }}
          >
            <BookOpen className="h-4 w-4" strokeWidth={1.75} />
          </span>
          <div className="space-y-1">
            <p className="text-[14px] font-medium" style={{ color: 'var(--text)' }}>
              Nenhuma cadeira no semestre atual.
            </p>
            <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
              Você ainda pode consultar qualquer título na busca do acervo.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {bibliography.data.courses.map((course) => (
            <CourseBibliographyItem key={course.code} course={course} />
          ))}

          {bibliography.data.missing.length > 0 ? (
            <div
              data-library-missing
              className="flex items-start gap-2.5 rounded-[14px] px-3.5 py-3 text-[13px] leading-snug"
              style={{
                backgroundColor: 'var(--surface-2)',
                color: 'var(--text-muted)',
                boxShadow: 'var(--lib-inset-ring)',
              }}
            >
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>
                Sem bibliografia no Pergamum: {bibliography.data.missing.map((m) => m.name).join(', ')}.
              </p>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}

function SearchResultsSkeleton() {
  return (
    <div
      aria-busy="true"
      className="divide-y overflow-hidden rounded-[14px] border"
      style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
    >
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex items-start gap-3.5 p-4" style={{ borderColor: 'var(--border)' }}>
          <div className="h-[46px] w-[36px] shrink-0 animate-pulse rounded-[8px]" style={{ backgroundColor: 'var(--surface-2)' }} />
          <div className="flex-1 space-y-2">
            <div className="h-4 w-4/5 animate-pulse rounded-[6px]" style={{ backgroundColor: 'var(--surface-2)' }} />
            <div className="h-3 w-2/5 animate-pulse rounded-[6px]" style={{ backgroundColor: 'var(--surface-2)' }} />
            <div className="h-3 w-3/5 animate-pulse rounded-[6px]" style={{ backgroundColor: 'var(--surface-2)' }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function CatalogSearchSection({
  inputRef,
  bibliographyData,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  bibliographyData: LibraryBibliographyResponse | undefined;
}) {
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const q = useDebounced(search.trim(), 300);
  const catalog = useLibrarySearch(q);

  useEffect(() => {
    setKindFilter('all');
  }, [q]);

  // Atalho `/` foca a busca do acervo quando o cursor não está em outro campo.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inputRef]);

  const pages = catalog.data?.pages;
  const items = useMemo(() => (pages ?? []).flatMap((p) => p.items), [pages]);
  const total = pages?.[0]?.total ?? 0;
  const resultQuery = pages?.[0]?.query ?? q;
  const retryCatalog = () => void (catalog.isFetchNextPageError ? catalog.fetchNextPage() : catalog.refetch());

  const suggestions = useMemo(() => deriveSearchSuggestions(bibliographyData), [bibliographyData]);
  const kinds = useMemo(() => countTitleKinds(items), [items]);
  const physicalCount = kinds.book + kinds.other;

  const filteredItems = useMemo(() => {
    if (kindFilter === 'ebook') return items.filter((i) => i.kind === 'ebook');
    if (kindFilter === 'physical') return items.filter((i) => i.kind !== 'ebook');
    return items;
  }, [items, kindFilter]);

  const isSearching = q.length >= 3 && catalog.isFetching && !catalog.isFetchingNextPage;

  const applySuggestion = (term: string) => {
    setSearch(term);
    inputRef.current?.focus();
  };

  return (
    <section
      data-library-search
      className="glass-surface space-y-4 rounded-[20px] p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[18px] font-semibold tracking-[-0.015em]" style={{ color: 'var(--text)' }}>
          Buscar no acervo
        </h2>
        <span
          className="inline-flex items-center rounded-[999px] px-2.5 py-0.5 text-[12px] font-medium"
          style={{
            backgroundColor: 'var(--surface-2)',
            color: 'var(--text-muted)',
            boxShadow: 'var(--lib-inset-ring)',
          }}
        >
          Pergamum
        </span>
      </div>

      <label
        className="library-search-box flex h-12 w-full items-center gap-2.5 rounded-[14px] px-3.5"
        style={{ color: 'var(--text)' }}
      >
        {isSearching ? (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" style={{ color: 'var(--accent-2)' }} aria-hidden="true" />
        ) : (
          <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
        )}
        <input
          ref={inputRef}
          type="search"
          data-library-search-input
          aria-label="Buscar no acervo do Pergamum"
          placeholder="Título, autor ou assunto"
          maxLength={120}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-full min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-[var(--text-muted)]"
          style={{ color: 'var(--text)' }}
        />
        {search.length > 0 ? (
          <button
            type="button"
            aria-label="Limpar busca"
            onClick={() => {
              setSearch('');
              inputRef.current?.focus();
            }}
            className="focus-ring flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] transition-colors hover:bg-[var(--surface)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : (
          <kbd
            aria-hidden="true"
            className="hidden h-6 min-w-6 shrink-0 items-center justify-center rounded-[6px] px-1.5 font-sans text-[12px] font-medium sm:inline-flex"
            style={{
              backgroundColor: 'var(--surface)',
              color: 'var(--text-muted)',
              boxShadow: 'var(--lib-inset-ring)',
            }}
          >
            /
          </kbd>
        )}
      </label>

      {q.length < 3 ? (
        <div className="space-y-4">
          <p className="text-[13.5px]" style={{ color: 'var(--text-muted)' }}>
            Digite pelo menos 3 letras.
          </p>

          <div className="space-y-2">
            <p className="text-[12.5px] font-medium" style={{ color: 'var(--text-muted)' }}>
              Atalhos de busca
            </p>
            <div className="flex flex-wrap gap-2">
              {suggestions.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => applySuggestion(term)}
                  className="library-chip focus-ring inline-flex min-h-[36px] items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-[13px] font-medium"
                >
                  <Search className="h-3.5 w-3.5 shrink-0 opacity-65" aria-hidden="true" />
                  <span>{term}</span>
                </button>
              ))}
            </div>
          </div>

          <div
            className="grid grid-cols-1 gap-2 rounded-[14px] p-3.5 sm:grid-cols-3"
            style={{
              backgroundColor: 'var(--surface-2)',
              boxShadow: 'var(--lib-inset-ring)',
            }}
          >
            <div className="flex items-center gap-2 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: 'var(--success)' }} />
              <span>Disponível em Alegrete</span>
            </div>
            <div className="flex items-center gap-2 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: 'var(--warning)' }} />
              <span>Emprestado com previsão</span>
            </div>
            <div className="flex items-center gap-2 text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: 'var(--accent-2)' }} />
              <span>E-book com link direto</span>
            </div>
          </div>
        </div>
      ) : catalog.isPending && !catalog.data ? (
        <SearchResultsSkeleton />
      ) : catalog.isError && (!catalog.data || total === 0) ? (
        <LibraryErrorAlert code={errorCodeOf(catalog.error)} onRetry={() => void catalog.refetch()} />
      ) : total === 0 ? (
        <div
          data-library-empty
          className="flex flex-col items-start gap-3 rounded-[14px] p-5 sm:flex-row sm:items-center sm:justify-between"
          style={{
            backgroundColor: 'var(--surface-2)',
            boxShadow: 'var(--lib-inset-ring)',
          }}
        >
          <div className="flex items-start gap-3">
            <BookX className="mt-0.5 h-5 w-5 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
            <p className="text-[14px]" style={{ color: 'var(--text)' }}>
              Nada encontrado no acervo para &quot;{resultQuery}&quot;.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              inputRef.current?.focus();
            }}
            className="focus-ring library-action-btn inline-flex h-9 shrink-0 items-center rounded-[10px] px-3.5 text-[13px] font-semibold"
            style={{
              backgroundColor: 'var(--surface)',
              color: 'var(--text)',
              boxShadow: 'var(--glass-btn-shadow)',
            }}
          >
            Limpar busca
          </button>
        </div>
      ) : (
        <div className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <p className="text-[13px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
              <span className="font-semibold" style={{ color: 'var(--text)' }}>
                {total} {total === 1 ? 'resultado' : 'resultados'}
              </span>
              {items.length < total ? ` · exibindo ${items.length}` : ''}
            </p>
            <KindFilterPills
              value={kindFilter}
              onChange={setKindFilter}
              physicalCount={physicalCount}
              ebookCount={kinds.ebook}
              totalCount={items.length}
            />
          </div>

          <ul
            data-library-results
            className="divide-y overflow-hidden rounded-[14px] border"
            style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}
          >
            {filteredItems.map((item) => (
              <li
                key={item.id}
                className="library-title-item p-4"
                style={{ borderColor: 'var(--border)' }}
              >
                <LibraryTitleRow item={item} />
              </li>
            ))}
          </ul>

          {catalog.hasNextPage ? (
            <div className="flex flex-col items-stretch justify-between gap-3 pt-1 sm:flex-row sm:items-center">
              <div className="flex items-center gap-2.5">
                <div
                  className="h-1.5 w-24 overflow-hidden rounded-full"
                  style={{ backgroundColor: 'var(--surface-2)' }}
                  aria-hidden="true"
                >
                  <div
                    className="h-full rounded-full transition-[width] duration-300"
                    style={{
                      width: `${Math.min(100, Math.round((items.length / Math.max(1, total)) * 100))}%`,
                      backgroundColor: 'var(--primary)',
                    }}
                  />
                </div>
                <span className="text-[12.5px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  {items.length} de {total}
                </span>
              </div>
              <button
                type="button"
                data-library-more
                disabled={catalog.isFetchingNextPage || catalog.isPlaceholderData}
                onClick={() => void catalog.fetchNextPage()}
                className="focus-ring glass-btn-primary inline-flex h-11 items-center justify-center gap-2 rounded-[11px] px-5 text-[13.5px] font-semibold disabled:opacity-60 sm:h-10"
              >
                {catalog.isFetchingNextPage ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Carregando…</span>
                  </>
                ) : (
                  'Mostrar mais'
                )}
              </button>
            </div>
          ) : null}

          {catalog.isError ? <LibraryErrorAlert code={errorCodeOf(catalog.error)} onRetry={retryCatalog} /> : null}
        </div>
      )}
    </section>
  );
}

export default function LibraryPage() {
  const bibliography = useLibraryBibliography();
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const focusSearch = () => {
    const el = searchInputRef.current;
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.focus({ preventScroll: true });
  };

  return (
    <main
      data-library
      className="enter-fade mx-auto w-full max-w-[1240px] flex-1 space-y-5 px-4 pt-2 pb-4 sm:space-y-6 sm:py-5 lg:px-8"
    >
      {/* Empréstimos no topo, antes do conteúdo atual (change add-push-notifications, design §16.6). */}
      <LoansSection />

      <ReadingRoomHero
        data={bibliography.data}
        isPending={bibliography.isPending}
        onFocusSearch={focusSearch}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-6 xl:col-span-5">
          <BibliographySection bibliography={bibliography} />
        </div>
        <div className="min-w-0 lg:col-span-6 lg:self-start xl:col-span-7">
          <CatalogSearchSection inputRef={searchInputRef} bibliographyData={bibliography.data} />
        </div>
      </div>
    </main>
  );
}
