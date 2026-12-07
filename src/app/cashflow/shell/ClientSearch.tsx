import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import { Search } from 'lucide-react';
import type { Client } from '@calc/core/cashflow';
import { cn } from '../../components/ui/utils';
import { clientPath, matchesSearch } from '../clients';
import { toRepositoryError } from '../data/errors';
import { useRepository } from '../data/RepositoryProvider';

const MAX_RESULTS = 8;

/** True when the key press is going into a text box, so "/" should type a slash. */
const typingInto = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

/**
 * Find a client by name or reference from anywhere (FAT-151). Matches as you
 * type; Enter (or a click) opens the highlighted client. "/" jumps to the box.
 * Reads the client list the app already loads; archived clients are left out.
 */
export function ClientSearch() {
  const repo = useRepository();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [clients, setClients] = useState<Client[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Fresh each time the box is focused, so a client added a moment ago is found.
  const load = useCallback(async () => {
    try {
      setClients(await repo.clients.list());
      setError(null);
    } catch (e) {
      setError(toRepositoryError(e).message);
    }
  }, [repo]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !typingInto(e.target)) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const typed = query.trim() !== '';
  const matches = typed && clients ? clients.filter((c) => matchesSearch(c, query)).slice(0, MAX_RESULTS) : [];
  const showList = open && typed;
  const sel = Math.min(active, matches.length - 1);

  function go(c: Client) {
    setQuery('');
    setOpen(false);
    inputRef.current?.blur();
    navigate(clientPath(c.id));
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (matches.length) setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length);
      setOpen(true);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (sel >= 0) go(matches[sel]);
    } else if (e.key === 'Escape') {
      if (query) setQuery('');
      else inputRef.current?.blur();
      setOpen(false);
    }
  }

  const optionId = (i: number) => `${listId}-${i}`;
  return (
    <div className="relative">
      <label className="flex h-9 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-sm text-ink-muted focus-within:border-brand focus-within:ring-[3px] focus-within:ring-brand/20">
        <Search className="size-[15px] shrink-0" aria-hidden />
        <input
          ref={inputRef}
          role="combobox"
          aria-label="Find a client"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && sel >= 0 ? optionId(sel) : undefined}
          placeholder="Search clients"
          autoComplete="off"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setActive(0); setOpen(true); }}
          onFocus={() => { setOpen(true); void load(); }}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          className="min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-ink-muted"
        />
        <kbd aria-hidden className="hidden rounded border border-line px-1.5 text-xs md:inline">/</kbd>
      </label>
      {showList && (
        <div className="absolute inset-x-0 top-11 z-50 rounded-xl border border-line bg-surface p-1.5 shadow-pop">
          {error ? (
            <p role="alert" className="px-3 py-2.5 text-sm text-danger">{error}</p>
          ) : clients === null ? (
            <p role="status" className="px-3 py-2.5 text-sm text-ink-muted">Searching…</p>
          ) : matches.length === 0 ? (
            <p role="status" className="px-3 py-2.5 text-sm text-ink-muted">No clients match “{query.trim()}”.</p>
          ) : null}
          <ul id={listId} role="listbox" aria-label="Matching clients">
            {!error && matches.map((c, i) => (
              <li
                key={c.id}
                id={optionId(i)}
                role="option"
                aria-selected={i === sel}
                // mousedown, not click: the input's blur would close the list first
                onMouseDown={(e) => { e.preventDefault(); go(c); }}
                onMouseEnter={() => setActive(i)}
                className={cn('flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm', i === sel && 'bg-surface-muted')}
              >
                <span className="truncate font-medium text-ink">{c.name}</span>
                {c.adviserReference && <span className="shrink-0 text-xs text-ink-muted">{c.adviserReference}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
