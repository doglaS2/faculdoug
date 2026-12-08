// Cliente público do Pergamum, sem login nem credencial (design §1 e §2 da change add-library).
import { ParseError, PergamumStatusError } from '../errors';
import type { HttpClient, HttpResponse } from '../http/types';

export interface PergamumRecord {
  cod_acervo: string;
  obra: string;
  autor: string | null;
  ano_publicacao: string | null;
  desc_tipo_obra: string;
}

export interface PergamumCopy {
  volume: string | null;
  desc_situacao: string;
  desc_local_exemplar: string | null;
  data_dev_prevista_web: string | null;
}

export interface PergamumLibraryGroup {
  descLibrary: string;
  copies: PergamumCopy[];
}

export interface PergamumClientOptions {
  http: HttpClient;
  baseUrl: string;
  /** Gera um id aleatório em `[1_000_000, 1_999_999_999]`; o servidor injeta `randomInt` de `node:crypto`. */
  randomId?: () => number;
}

const HEADERS = { lang: '1', accept: 'application/json' } as const;

function defaultRandomId(): number {
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return 1_000_000 + (buf[0]! % 1_999_000_000);
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isJsonContentType(res: HttpResponse): boolean {
  const ct = (res.headers['content-type'] ?? '').toLowerCase();
  return ct.includes('application/json') || ct.includes('+json');
}

function fold(s: string): string {
  return s.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function isNoRecord409(res: HttpResponse): boolean {
  try {
    const parsed: unknown = JSON.parse(res.text());
    return isObject(parsed) && typeof parsed.message === 'string' && fold(parsed.message).startsWith('nao existe registro');
  } catch {
    return false;
  }
}

function parseJson(res: HttpResponse, resource: 'search' | 'copies' | 'bibliography'): unknown {
  try {
    return JSON.parse(res.text());
  } catch {
    throw new ParseError(`pergamum_${resource}`);
  }
}

function parseNonNegInt(v: unknown): number | null {
  if (typeof v === 'number') return Number.isInteger(v) && v >= 0 ? v : null;
  if (typeof v === 'string' && /^\d+$/.test(v.trim())) return Number(v.trim());
  return null;
}

function parseRequiredString(v: unknown): string | null {
  if (typeof v === 'string') {
    const t = v.trim();
    return t.length > 0 ? t : null;
  }
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return null;
}

function parseRecordsResponse(body: unknown, resource: 'search' | 'bibliography'): { total: number; records: PergamumRecord[] } {
  const err = () => new ParseError(`pergamum_${resource}`);
  if (!isObject(body)) throw err();
  const total = parseNonNegInt(body.totalRegistros);
  if (total === null || !Array.isArray(body.registros)) throw err();
  const records: PergamumRecord[] = [];
  for (const raw of body.registros as unknown[]) {
    if (!isObject(raw)) throw err();
    const cod = parseRequiredString(raw.cod_acervo);
    const obra = typeof raw.obra === 'string' && raw.obra.trim().length > 0 ? raw.obra : null;
    if (cod === null || obra === null) throw err();
    const autor = typeof raw.autor === 'string' ? raw.autor : null;
    const ano =
      typeof raw.ano_publicacao === 'string'
        ? raw.ano_publicacao
        : typeof raw.ano_publicacao === 'number' && Number.isFinite(raw.ano_publicacao)
          ? String(raw.ano_publicacao)
          : null;
    const descTipo = typeof raw.desc_tipo_obra === 'string' ? raw.desc_tipo_obra : '';
    records.push({ cod_acervo: cod, obra, autor, ano_publicacao: ano, desc_tipo_obra: descTipo });
  }
  return { total, records };
}

function parseCopiesResponse(body: unknown): PergamumLibraryGroup[] {
  if (!isObject(body) || !isObject(body.data) || !Array.isArray(body.data.copies)) {
    throw new ParseError('pergamum_copies');
  }
  const groups: PergamumLibraryGroup[] = [];
  for (const rawGroup of body.data.copies as unknown[]) {
    if (!isObject(rawGroup) || typeof rawGroup.descLibrary !== 'string' || rawGroup.descLibrary.trim().length === 0 || !Array.isArray(rawGroup.copies)) {
      throw new ParseError('pergamum_copies');
    }
    const copies: PergamumCopy[] = [];
    for (const rawCopy of rawGroup.copies as unknown[]) {
      if (!isObject(rawCopy)) throw new ParseError('pergamum_copies');
      copies.push({
        volume: typeof rawCopy.volume === 'string' ? rawCopy.volume : null,
        desc_situacao: typeof rawCopy.desc_situacao === 'string' ? rawCopy.desc_situacao : '',
        desc_local_exemplar: typeof rawCopy.desc_local_exemplar === 'string' ? rawCopy.desc_local_exemplar : null,
        data_dev_prevista_web: typeof rawCopy.data_dev_prevista_web === 'string' ? rawCopy.data_dev_prevista_web : null,
      });
    }
    groups.push({ descLibrary: rawGroup.descLibrary, copies });
  }
  return groups;
}

export class PergamumClient {
  readonly http: HttpClient;
  readonly baseUrl: string;
  private readonly randomId: () => number;

  constructor(opts: PergamumClientOptions) {
    this.http = opts.http;
    this.baseUrl = opts.baseUrl.endsWith('/') ? opts.baseUrl : `${opts.baseUrl}/`;
    this.randomId = opts.randomId ?? defaultRandomId;
  }

  async search(q: string, page: number): Promise<{ total: number; records: PergamumRecord[] }> {
    const sid = this.randomId();
    const params = new URLSearchParams({
      termo_pesquisa: q,
      coluna_um: 'LIVRE',
      page: String(page),
      perPage: '10',
      orderBy: 'obra',
      direction: 'C',
    });
    const res = await this.get(`${this.baseUrl}api/v2/consulta/pesquisa_geral/${sid}?${params.toString()}`);
    if (res.status === 409) {
      if (isNoRecord409(res)) return { total: 0, records: [] };
      throw new PergamumStatusError(409);
    }
    if (res.status !== 200 || !isJsonContentType(res)) throw new PergamumStatusError(res.status);
    return parseRecordsResponse(parseJson(res, 'search'), 'search');
  }

  async copies(cod: string): Promise<PergamumLibraryGroup[] | null> {
    const res = await this.get(`${this.baseUrl}api/acervo/${encodeURIComponent(cod)}/exemplary-data`);
    if (res.status === 404) return null;
    if (res.status !== 200 || !isJsonContentType(res)) throw new PergamumStatusError(res.status);
    return parseCopiesResponse(parseJson(res, 'copies'));
  }

  async courseBibliography(code: string): Promise<PergamumRecord[]> {
    const sid = this.randomId();
    const params = new URLSearchParams({
      tipo_termos: '99',
      coluna_um: 'DISCIPLINA',
      termo_pesquisa: code,
      condicao_um: 'AND',
      page: '1',
      perPage: '100',
      orderBy: 'obra',
      direction: 'C',
    });
    const res = await this.get(`${this.baseUrl}api/v2/consulta/plano_ensino/${sid}?${params.toString()}`);
    if (res.status === 409) {
      if (isNoRecord409(res)) return [];
      throw new PergamumStatusError(409);
    }
    if (res.status !== 200 || !isJsonContentType(res)) throw new PergamumStatusError(res.status);
    return parseRecordsResponse(parseJson(res, 'bibliography'), 'bibliography').records;
  }

  private get(url: string): Promise<HttpResponse> {
    return this.http.send({ method: 'GET', url, headers: { ...HEADERS }, redirect: 'error' });
  }
}
