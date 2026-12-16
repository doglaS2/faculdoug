import type { ChatPerson } from '@faculdoug/core';
import { Search } from 'lucide-react';
import { Link } from 'react-router';
import { initialOf } from '@/lib/chat';

// Busca da aba Chat (change add-chat-search, design §5.4): campo único no topo da lista e a seção "Pessoas da
// Unipampa". Marcação portada de docs/designs/inbox/chat-busca.html (design §6).

/** Campo "Buscar conversas ou pessoas" (`[data-chat-search-bar]` do design). */
export function ChatSearchField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div data-chat-search-bar className="border-b p-3" style={{ borderColor: 'var(--border)' }}>
      <label className="flex items-center gap-2 rounded-[10px] px-3" style={{ backgroundColor: 'var(--surface-2)' }}>
        <Search className="h-4 w-4 shrink-0" aria-hidden style={{ color: 'var(--text-muted)' }} />
        <input
          type="search"
          data-chat-search
          aria-label="Buscar conversas ou pessoas"
          placeholder="Buscar conversas ou pessoas"
          maxLength={100}
          autoComplete="off"
          className="h-9 w-full bg-transparent text-[16px] outline-none lg:text-[14px]"
          style={{ color: 'var(--text)' }}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
    </div>
  );
}

/** Foto do cache ou inicial de uma pessoa; decorativa, porque o nome está escrito ao lado. */
export function PersonAvatar({ person, size }: { person: Pick<ChatPerson, 'displayName' | 'avatar'>; size: 36 | 24 }) {
  const box = size === 36 ? 'h-9 w-9' : 'h-6 w-6';
  if (person.avatar) return <img data-chat-avatar src={person.avatar} alt="" width={size} height={size} className={`${box} shrink-0 rounded-full object-cover`} />;
  const initial = initialOf(person.displayName);
  return (
    <span
      data-chat-avatar-initial={initial}
      aria-hidden
      className={`${box} inline-flex shrink-0 items-center justify-center rounded-full font-semibold ${size === 36 ? 'text-[14px]' : 'text-[11px]'}`}
      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}
    >
      {initial}
    </span>
  );
}

export type ChatPeopleState = 'scope' | 'hint' | 'loading' | 'error' | 'empty' | 'list';

function Status({ kind, children }: { kind: Exclude<ChatPeopleState, 'list'>; children: React.ReactNode }) {
  return (
    <p data-chat-people-status={kind} className="px-4 pb-3 text-[13px]" style={{ color: 'var(--text-muted)' }}>
      {children}
    </p>
  );
}

/** Seção "Pessoas da Unipampa" (`[data-chat-people]` do design), conforme o estado de `peopleSectionState`. */
export function ChatPeople({
  state,
  people,
  selectedId,
  onPick,
}: {
  state: ChatPeopleState;
  people: readonly ChatPerson[];
  selectedId: string | null;
  onPick: (person: ChatPerson) => void;
}) {
  return (
    <div data-chat-people role="group" aria-labelledby="chat-people-title" className="border-t" style={{ borderColor: 'var(--border)' }}>
      <p id="chat-people-title" className="px-4 pt-3 pb-1 text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
        Pessoas da Unipampa
      </p>
      {state === 'scope' ? (
        <Status kind="scope">
          Reconecte sua conta Google em Configurações para procurar pessoas da Unipampa.{' '}
          <Link to="/app/configuracoes" className="focus-ring rounded-[6px] font-semibold underline underline-offset-2" style={{ color: 'var(--text)' }}>
            Reconectar
          </Link>
        </Status>
      ) : state === 'hint' ? (
        <Status kind="hint">Digite 3 letras ou mais para procurar pessoas da Unipampa.</Status>
      ) : state === 'loading' ? (
        <Status kind="loading">Procurando…</Status>
      ) : state === 'error' ? (
        <Status kind="error">Não consegui procurar agora. Tente de novo em instantes.</Status>
      ) : state === 'empty' ? (
        <Status kind="empty">Ninguém encontrado no diretório da Unipampa.</Status>
      ) : (
        <ul>
          {people.map((p) => {
            const selected = selectedId === p.userId;
            return (
              <li key={p.userId}>
                <button
                  type="button"
                  data-chat-person={p.userId}
                  aria-current={selected ? 'true' : undefined}
                  onClick={() => onPick(p)}
                  className="focus-ring flex w-full items-center gap-3 px-4 py-2.5 text-left"
                  style={{ backgroundColor: selected ? 'var(--surface-2)' : 'transparent', color: 'var(--text)' }}
                >
                  <PersonAvatar person={p} size={36} />
                  <span className="min-w-0 flex-1">
                    <span data-chat-person-name className="block truncate text-[14px] font-semibold">
                      {p.displayName}
                    </span>
                    <span data-chat-person-email className="block truncate text-[13px]" style={{ color: 'var(--text-muted)' }}>
                      {p.email}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
