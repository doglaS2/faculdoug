// Serviço da Biblioteca (design §4.1 e §4.2 da change add-library): cache curto em memória,
// compartilhamento de promessa em andamento e controle de geração para limpeza segura.
import {
  summarizeCopies,
  toLibraryTitle,
  type HttpClient,
  type LibraryBibliographyResponse,
  type LibraryCopiesResponse,
  type LibrarySearchResponse,
  type LibraryTitle,
  type PergamumClient,
} from '@faculdoug/core';

export type LibraryClient = Pick<PergamumClient, 'search' | 'copies' | 'courseBibliography'> & {
  http: Pick<HttpClient, 'clearCookies'>;
};

export interface LibraryServiceOptions {
  client: LibraryClient;
  baseUrl: string;
  /** Relógio em ms (testes). */
  now?: () => number;
}

export interface LibraryCourseInput {
  code: string;
  name: string;
}

const MAX_CACHE_ENTRIES = 300;
const SEARCH_TTL_MS = 10 * 60_000;
const COPIES_TTL_MS = 3 * 60_000;
const COURSE_TTL_MS = 6 * 60 * 60_000;
const PAGE_SIZE = 10;

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

export class LibraryService {
  private readonly client: LibraryClient;
  private readonly baseUrl: string;
  private readonly now: () => number;
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inflight = new Map<string, Promise<unknown>>();
  private generation = 0;

  constructor(opts: LibraryServiceOptions) {
    this.client = opts.client;
    this.baseUrl = opts.baseUrl.endsWith('/') ? opts.baseUrl : `${opts.baseUrl}/`;
    this.now = opts.now ?? (() => Date.now());
  }

  /** Quantidade de entradas atualmente no cache em memória. */
  get cacheSize(): number {
    return this.cache.size;
  }

  /** Esvazia cache e promessas em andamento, incrementa geração e limpa cookies do cliente HTTP. */
  async forget(): Promise<void> {
    this.generation++;
    this.cache.clear();
    this.inflight.clear();
    await this.client.http.clearCookies();
  }

  async search(q: string, page: number): Promise<LibrarySearchResponse> {
    const query = q.trim();
    const key = `search:${query.toLowerCase()}:${page}`;
    const data = await this.fetchCached(key, SEARCH_TTL_MS, async () => {
      const res = await this.client.search(query, page);
      return {
        total: res.total,
        items: res.records.map((r) => toLibraryTitle(r, this.baseUrl)),
      };
    });
    return {
      query,
      page,
      pageSize: PAGE_SIZE,
      total: data.total,
      hasMore: page * PAGE_SIZE < data.total,
      items: data.items,
    };
  }

  async copies(id: string): Promise<LibraryCopiesResponse | null> {
    const key = `copies:${id}`;
    return this.fetchCached(key, COPIES_TTL_MS, async () => {
      const groups = await this.client.copies(id);
      if (groups === null) return null;
      return { id, ...summarizeCopies(groups) };
    });
  }

  /**
   * Consulta a bibliografia de cada disciplina em sequência pelo cache de 6 h.
   * Confere a geração antes e depois de cada disciplina: se `forget()` rodou no meio,
   * para o laço, não grava nada e devolve listas vazias.
   */
  async bibliography(entries: readonly LibraryCourseInput[]): Promise<LibraryBibliographyResponse> {
    const gen = this.generation;
    const seen = new Set<string>();
    const normalized: LibraryCourseInput[] = [];
    for (const entry of entries) {
      const code = entry.code.trim().toUpperCase();
      if (code.length === 0 || seen.has(code)) continue;
      seen.add(code);
      normalized.push({ code, name: entry.name });
    }
    if (normalized.length === 0) return { courses: [], missing: [] };

    const courses: LibraryBibliographyResponse['courses'] = [];
    const missing: LibraryBibliographyResponse['missing'] = [];

    for (const entry of normalized) {
      if (this.generation !== gen) return { courses: [], missing: [] };
      const items = await this.fetchCached<LibraryTitle[]>(
        `course:${entry.code}`,
        COURSE_TTL_MS,
        async () => {
          const records = await this.client.courseBibliography(entry.code);
          return records.map((r) => toLibraryTitle(r, this.baseUrl));
        },
        gen,
      );
      if (this.generation !== gen) return { courses: [], missing: [] };
      if (items.length > 0) courses.push({ code: entry.code, name: entry.name, items });
      else missing.push({ code: entry.code, name: entry.name });
    }

    courses.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    missing.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    return { courses, missing };
  }

  private getCached<T>(key: string): { hit: true; value: T } | { hit: false } {
    const entry = this.cache.get(key);
    if (!entry) return { hit: false };
    if (this.now() >= entry.expiresAt) {
      this.cache.delete(key);
      return { hit: false };
    }
    return { hit: true, value: entry.value as T };
  }

  private setCached(key: string, value: unknown, ttlMs: number): void {
    if (this.cache.has(key)) this.cache.delete(key);
    this.cache.set(key, { value, expiresAt: this.now() + ttlMs });
    while (this.cache.size > MAX_CACHE_ENTRIES) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
  }

  private fetchCached<T>(key: string, ttlMs: number, load: () => Promise<T>, expectedGen = this.generation): Promise<T> {
    const cached = this.getCached<T>(key);
    if (cached.hit) return Promise.resolve(cached.value);
    const existing = this.inflight.get(key);
    if (existing) return existing as Promise<T>;

    const promise = (async () => {
      const value = await load();
      if (this.generation === expectedGen && value !== null) {
        this.setCached(key, value, ttlMs);
      }
      return value;
    })();
    const cleanup = () => {
      if (this.inflight.get(key) === promise) this.inflight.delete(key);
    };
    this.inflight.set(key, promise);
    void promise.then(cleanup, cleanup);
    return promise;
  }
}
