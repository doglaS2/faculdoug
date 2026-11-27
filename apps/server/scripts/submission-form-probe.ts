// Sonda do spike F4.1 (§12): lê a ESTRUTURA do formulário `editsubmission` e da página de status.
// Devolve só nomes de campo, limites, tipos aceitos e presenças. Nunca devolve valor de campo,
// sesskey, itemid, client_id, ctx_id, nome de arquivo ou texto da página.

export interface SubmissionFormProbe {
  formFound: boolean;
  hiddenFields: string[];
  hiddenFieldsUnrecognized: number;
  actionIsSavesubmission: boolean;
  filesFilemanager: boolean;
  onlineText: boolean;
  submissionStatement: boolean;
  submitButton: boolean;
  filemanagerInitCount: number;
  clientId: boolean;
  itemId: boolean;
  maxFiles: number | null;
  maxBytes: number | null;
  areaMaxBytes: number | null;
  acceptedTypes: string[];
  acceptedTypesUnrecognized: number;
  ctxId: boolean;
  repositories: number;
  uploadRepository: boolean;
  draftFiles: number | null;
}

export interface StatusPageProbe {
  submitLink: boolean;
  submitFormGet: boolean;
  submitFormPost: boolean;
}

/** Nome de campo de formulário do Moodle: identificador com sufixos `[x]` opcionais. */
export const FIELD_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}(\[[A-Za-z0-9_]{0,32}\])*$/;
/** Item de `accepted_types`: extensão, `*`, grupo de tipos ou MIME. */
export const ACCEPTED_TYPE_RE = /^((\.[A-Za-z0-9]{1,16}){1,2}|\*|[a-z_]{1,32}|[a-z]{1,16}\/[a-z0-9.+-]{1,64})$/;

const decode = (s: string) =>
  s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([A-Za-z_:][-A-Za-z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
    out[m[1]!.toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return out;
}

function forms(html: string): { attrs: Record<string, string>; body: string }[] {
  return [...html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)].map((m) => ({ attrs: attrs(m[1]!), body: m[2]! }));
}

const isAssignViewAction = (action: string | undefined) => {
  if (!action) return false;
  try {
    return new URL(action, 'http://x/').pathname.endsWith('/mod/assign/view.php');
  } catch {
    return false;
  }
};

/** Extrai o objeto JSON que começa em `start` (um `{`), respeitando strings. */
function balancedObject(src: string, start: number): string | null {
  let depth = 0;
  let inString = false;
  for (let i = start; i < src.length; i++) {
    const ch = src[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return src.slice(start, i + 1);
  }
  return null;
}

function filemanagerOptions(html: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const m of html.matchAll(/M\.form_filemanager\.init\(\s*Y\s*,\s*/g)) {
    const json = balancedObject(html, m.index + m[0].length);
    if (!json) continue;
    try {
      const v: unknown = JSON.parse(json);
      if (v && typeof v === 'object') out.push(v as Record<string, unknown>);
    } catch {
      // não é JSON: não conta
    }
  }
  return out;
}

/** Percorre o objeto e devolve cada valor da chave `key`, em qualquer profundidade. */
function findKey(v: unknown, key: string, acc: unknown[] = []): unknown[] {
  if (Array.isArray(v)) for (const x of v) findKey(x, key, acc);
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      if (k === key) acc.push(x);
      findKey(x, key, acc);
    }
  }
  return acc;
}

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' && /^-?\d+$/.test(v) ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};

export function probeSubmissionForm(html: string): SubmissionFormProbe {
  const form = forms(html).find((f) => isAssignViewAction(f.attrs.action) && (f.attrs.method ?? '').toLowerCase() === 'post');
  const body = form?.body ?? '';
  const inputs = [...body.matchAll(/<(input|textarea|select)\b([^>]*)>/gi)].map((m) => ({ tag: m[1]!.toLowerCase(), a: attrs(m[2]!) }));
  const hidden = inputs.filter((i) => i.tag === 'input' && (i.a.type ?? '').toLowerCase() === 'hidden' && i.a.name !== undefined);
  const names = hidden.map((i) => i.a.name!);
  const allNames = inputs.map((i) => i.a.name ?? '');

  const opts = form ? filemanagerOptions(html) : [];
  const first = opts[0] ?? {};
  const types = new Set<string>();
  for (const t of findKey(opts, 'accepted_types')) {
    for (const x of Array.isArray(t) ? t : [t]) if (typeof x === 'string') types.add(x);
  }
  const typeList = [...types];
  const repos = findKey(opts, 'repositories').flatMap((r): { id?: unknown; type?: unknown }[] =>
    r && typeof r === 'object' ? (Object.values(r) as { id?: unknown; type?: unknown }[]) : [],
  );
  const repoIds = new Set(repos.map((r) => num(r.id) ?? (typeof r.id === 'string' ? r.id : '')));
  const contexts = findKey(opts, 'context');
  // `options.list` é o array de arquivos do rascunho (lib/filelib.php, Moodle 4.5).
  const list = first.list;

  return {
    formFound: form !== undefined,
    hiddenFields: names.filter((n) => FIELD_NAME_RE.test(n)),
    hiddenFieldsUnrecognized: names.filter((n) => !FIELD_NAME_RE.test(n)).length,
    actionIsSavesubmission: hidden.some((i) => i.a.name === 'action' && i.a.value === 'savesubmission'),
    filesFilemanager: names.includes('files_filemanager'),
    onlineText: allNames.some((n) => n.startsWith('onlinetext')),
    submissionStatement: allNames.includes('submissionstatement'),
    submitButton: allNames.includes('submitbutton'),
    filemanagerInitCount: opts.length,
    clientId: typeof first.client_id === 'string' && first.client_id !== '',
    itemId: num(first.itemid) !== null,
    maxFiles: num(first.maxfiles),
    maxBytes: num(first.maxbytes),
    areaMaxBytes: num(first.areamaxbytes),
    acceptedTypes: typeList.filter((t) => ACCEPTED_TYPE_RE.test(t)),
    acceptedTypesUnrecognized: typeList.filter((t) => !ACCEPTED_TYPE_RE.test(t)).length,
    ctxId: contexts.some((c) => c && typeof c === 'object' && num((c as { id?: unknown }).id) !== null),
    repositories: repoIds.size,
    uploadRepository: repos.some((r) => r.type === 'upload'),
    draftFiles: Array.isArray(list) ? list.length : null,
  };
}

export function probeStatusPage(html: string): StatusPageProbe {
  const submitLink = [...html.matchAll(/<a\b([^>]*)>/gi)].some((m) => {
    const href = attrs(m[1]!).href;
    if (!href) return false;
    try {
      const u = new URL(href, 'http://x/');
      return u.pathname.endsWith('/mod/assign/view.php') && u.searchParams.get('action') === 'submit';
    } catch {
      return false;
    }
  });
  const submitForms = forms(html).filter((f) => {
    if (!isAssignViewAction(f.attrs.action)) return false;
    return [...f.body.matchAll(/<input\b([^>]*)>/gi)].some((m) => {
      const a = attrs(m[1]!);
      return a.name === 'action' && a.value === 'submit';
    });
  });
  const method = (f: { attrs: Record<string, string> }) => (f.attrs.method ?? 'get').toLowerCase();
  return {
    submitLink,
    submitFormGet: submitForms.some((f) => method(f) === 'get'),
    submitFormPost: submitForms.some((f) => method(f) === 'post'),
  };
}
