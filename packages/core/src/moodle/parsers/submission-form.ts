import { load, type CheerioAPI } from 'cheerio';
import { ParseError } from '../../errors';
import { collapse, isObj, optNum, type Obj } from './util';

/** Formulário `view.php?id=<cmid>&action=editsubmission` (design.md §12). */
export interface SubmissionFormData {
  /** Todos os `input[type=hidden]` do form de `view.php` (`name → value`). */
  hidden: Record<string, string>;
  hasFilemanager: boolean;
  /** O `itemid` do rascunho (valor de `files_filemanager`). */
  itemId: number | null;
  clientId: string | null;
  maxFiles: number;
  maxBytes: number;
  /** Extensões aceitas, em minúsculas. Lista vazia = qualquer tipo. */
  acceptedTypes: string[];
  ctxId: number | null;
  uploadRepoId: number | null;
  existingFiles: string[];
  onlineText: boolean;
  /** Checkbox `submissionstatement` no próprio formulário de edição (tarefa sem rascunhos). */
  statementOnSave: boolean;
  statementText: string | null;
}

/** Formulário de confirmação de `view.php?id=<cmid>&action=submit`. */
export interface ConfirmFormData {
  hidden: Record<string, string>;
  /** `[name, value]` do primeiro botão de envio do form, quando houver. */
  submit: [string, string] | null;
  requiresStatement: boolean;
  statementText: string | null;
}

type Sel = ReturnType<CheerioAPI>;

const isAssignView = (action: string | undefined) => {
  if (!action) return false;
  try {
    return new URL(action, 'http://x/').pathname.endsWith('/mod/assign/view.php');
  } catch {
    return false;
  }
};

function assignPostForm($: CheerioAPI): Sel | null {
  const form = $('form')
    .toArray()
    .find((f) => isAssignView($(f).attr('action')) && ($(f).attr('method') ?? '').toLowerCase() === 'post');
  return form ? $(form) : null;
}

function hiddenFields($: CheerioAPI, form: Sel): Record<string, string> {
  const out: Record<string, string> = {};
  form.find('input[type=hidden]').each((_, el) => {
    const name = $(el).attr('name');
    if (name && name !== 'submissionstatement') out[name] = $(el).attr('value') ?? '';
  });
  return out;
}

/**
 * Texto da declaração do checkbox `submissionstatement`. No Moodle 4.1–5.0
 * (lib/form/templates/element-checkbox.mustache) o label sai vazio e o texto fica em
 * `<span id="<id>_description">`; o label só é usado quando tem texto.
 */
function statement($: CheerioAPI, form: Sel): { present: boolean; text: string | null } {
  const box = form.find('input[type=checkbox][name=submissionstatement]').first();
  if (box.length === 0) return { present: false, text: null };
  const id = box.attr('id');
  const description = id ? collapse(form.find(`[id="${id}_description"]`).first().text()) : '';
  if (description !== '') return { present: true, text: description };
  const forLabel = id ? form.find(`label[for="${id}"]`).first() : form.find('label').slice(0, 0);
  const label = collapse((forLabel.length > 0 ? forLabel : box.closest('label')).text());
  return { present: true, text: label === '' ? null : label };
}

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

/** Opções JSON do filepicker: o argumento de `M.form_filemanager.init(Y, {...})`. */
function filemanagerOptions(html: string): Obj | null {
  const m = /M\.form_filemanager\.init\(\s*Y\s*,\s*/.exec(html);
  if (!m) return null;
  const json = balancedObject(html, m.index + m[0].length);
  if (!json) return null;
  try {
    const v: unknown = JSON.parse(json);
    return isObj(v) ? v : null;
  } catch {
    return null;
  }
}

/** Todos os valores da chave `key`, em qualquer profundidade. */
function findKey(v: unknown, key: string, acc: unknown[] = []): unknown[] {
  if (Array.isArray(v)) for (const x of v) findKey(x, key, acc);
  else if (isObj(v)) {
    for (const [k, x] of Object.entries(v)) {
      if (k === key) acc.push(x);
      findKey(x, key, acc);
    }
  }
  return acc;
}

/** §12: união dos itens que começam com `.`; vazia, ou com `*`, aceita qualquer tipo. */
function acceptedTypes(opts: Obj): string[] {
  const items = findKey(opts, 'accepted_types').flatMap((t): unknown[] => (Array.isArray(t) ? (t as unknown[]) : [t]));
  if (items.includes('*')) return [];
  const exts = items.filter((x): x is string => typeof x === 'string' && x.startsWith('.')).map((x) => x.toLowerCase());
  return [...new Set(exts)];
}

function uploadRepoId(opts: Obj): number | null {
  for (const repos of findKey(opts, 'repositories')) {
    if (!isObj(repos)) continue;
    for (const r of Object.values(repos)) {
      if (isObj(r) && r.type === 'upload') {
        const id = optNum(r.id);
        if (id !== null) return id;
      }
    }
  }
  return null;
}

export function parseSubmissionForm(html: string): SubmissionFormData {
  const $ = load(html);
  const form = assignPostForm($);
  if (!form) throw new ParseError('submission_form');
  const hidden = hiddenFields($, form);
  const opts = filemanagerOptions(html);
  const list = opts?.list;
  const st = statement($, form);
  const names = form
    .find('input, textarea, select')
    .toArray()
    .map((el) => $(el).attr('name') ?? '');
  return {
    hidden,
    hasFilemanager: 'files_filemanager' in hidden,
    itemId: optNum(hidden.files_filemanager) ?? optNum(opts?.itemid),
    clientId: typeof opts?.client_id === 'string' && opts.client_id !== '' ? opts.client_id : null,
    maxFiles: optNum(opts?.maxfiles) ?? 1,
    maxBytes: optNum(opts?.maxbytes) ?? -1,
    acceptedTypes: opts ? acceptedTypes(opts) : [],
    ctxId: isObj(opts?.context) ? optNum(opts.context.id) : null,
    uploadRepoId: opts ? uploadRepoId(opts) : null,
    existingFiles: Array.isArray(list)
      ? list.map((f) => (isObj(f) && typeof f.filename === 'string' ? f.filename : '')).filter((f) => f !== '')
      : [],
    onlineText: names.some((n) => n.startsWith('onlinetext')),
    statementOnSave: st.present,
    statementText: st.text,
  };
}

export function parseConfirmForm(html: string): ConfirmFormData {
  const $ = load(html);
  const form = assignPostForm($);
  if (!form) throw new ParseError('confirm_submission');
  const btn = form.find('input[type=submit][name]').first();
  const st = statement($, form);
  return {
    hidden: hiddenFields($, form),
    submit: btn.length > 0 ? [btn.attr('name')!, btn.attr('value') ?? ''] : null,
    requiresStatement: st.present,
    statementText: st.text,
  };
}

/** A página de status tem o botão ou link `action=submit` (envio para avaliação). */
export function hasSubmitAction(html: string): boolean {
  const $ = load(html);
  const link = $('a[href]')
    .toArray()
    .some((a) => {
      try {
        const u = new URL($(a).attr('href')!, 'http://x/');
        return u.pathname.endsWith('/mod/assign/view.php') && u.searchParams.get('action') === 'submit';
      } catch {
        return false;
      }
    });
  if (link) return true;
  return $('form')
    .toArray()
    .some((f) => isAssignView($(f).attr('action')) && $(f).find('input[type=hidden][name=action][value=submit]').length > 0);
}
