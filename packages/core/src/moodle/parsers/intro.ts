// Texto do professor em blocos de texto puro (add-task-board §5.5): nunca vira HTML no app.
import type { Cheerio, CheerioAPI } from 'cheerio';
import type { DomElement as Element, DomNode as AnyNode } from './util';
import type { IntroBlock, IntroRun, IntroText } from '../types';

export const MAX_INTRO_BLOCKS = 300;
export const MAX_INTRO_CHARS = 20_000;

const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const BLOCKS = new Set(['p', 'div', 'section', 'article', 'ul', 'ol', 'li', 'blockquote', 'pre', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'figure', 'header', 'footer', 'dl', 'dt', 'dd', 'hr', ...HEADINGS]);
const SKIP = new Set(['script', 'style', 'noscript', 'template', 'head', 'title', 'svg', 'math', 'object', 'embed', 'form', 'input', 'button', 'select', 'textarea']);

type Style = Pick<IntroRun, 'href' | 'strong' | 'em'>;

/** URL absoluta `http:`/`https:` de `href` contra `base`, ou `null`. */
export function safeUrl(href: string | undefined, base: string | undefined): string | null {
  if (!href) return null;
  try {
    const u = new URL(href.trim(), base);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

const isElement = (n: AnyNode): n is Element => n.nodeType === 1;
const isText = (n: AnyNode): n is Extract<AnyNode, { data: string }> => n.nodeType === 3;
const isBlock = (n: AnyNode): n is Element => isElement(n) && BLOCKS.has(n.name);

export function parseIntro($: CheerioAPI, root: Cheerio<AnyNode>, baseUrl?: string): IntroText {
  const blocks: IntroBlock[] = [];
  let chars = 0;
  let truncated = false;
  const full = () => truncated;

  const push = (kind: IntroBlock['kind'], raw: IntroRun[]) => {
    if (full()) return;
    const runs = tidy(raw);
    if (runs.length === 0) return;
    if (blocks.length >= MAX_INTRO_BLOCKS) {
      truncated = true;
      return;
    }
    const kept: IntroRun[] = [];
    for (const run of runs) {
      const room = MAX_INTRO_CHARS - chars;
      if (run.text.length > room) {
        if (room > 0) kept.push({ ...run, text: run.text.slice(0, room) });
        chars = MAX_INTRO_CHARS;
        truncated = true;
        break;
      }
      kept.push(run);
      chars += run.text.length;
    }
    if (kept.length > 0) blocks.push({ kind, runs: kept });
  };

  const inline = (nodes: AnyNode[], style: Style, out: IntroRun[]) => {
    for (const n of nodes) {
      if (isText(n)) {
        out.push({ text: n.data, ...style });
        continue;
      }
      if (!isElement(n) || SKIP.has(n.name)) continue;
      const el = $(n);
      switch (n.name) {
        case 'br':
          out.push({ text: ' ', ...style });
          break;
        case 'img': {
          const href = safeUrl(el.attr('src'), baseUrl);
          out.push(href ? { text: 'Imagem no Moodle', href } : { text: 'Imagem no Moodle' });
          break;
        }
        case 'iframe':
        case 'video':
        case 'audio': {
          const href = safeUrl(el.attr('src') ?? el.find('source[src]').first().attr('src'), baseUrl);
          out.push(href ? { text: 'Conteúdo no Moodle', href } : { text: 'Conteúdo no Moodle' });
          break;
        }
        case 'a': {
          const href = safeUrl(el.attr('href'), baseUrl);
          inline(n.children, href ? { ...style, href } : style, out);
          break;
        }
        case 'strong':
        case 'b':
          inline(n.children, { ...style, strong: true }, out);
          break;
        case 'em':
        case 'i':
          inline(n.children, { ...style, em: true }, out);
          break;
        default:
          // Bloco dentro de trecho (ex.: parágrafos num blockquote): separa com espaço.
          if (BLOCKS.has(n.name)) out.push({ text: ' ' });
          inline(n.children, style, out);
          if (BLOCKS.has(n.name)) out.push({ text: ' ' });
      }
    }
  };

  const runsOf = (nodes: AnyNode[]) => {
    const out: IntroRun[] = [];
    inline(nodes, {}, out);
    return out;
  };

  const walk = (nodes: AnyNode[]) => {
    let pending: AnyNode[] = [];
    const flush = () => {
      if (pending.length > 0) push('paragraph', runsOf(pending));
      pending = [];
    };
    for (const n of nodes) {
      if (full()) return;
      if (isElement(n) && SKIP.has(n.name)) continue;
      if (!isBlock(n)) {
        pending.push(n);
        continue;
      }
      flush();
      const el = n;
      if (HEADINGS.has(el.name)) push('heading', runsOf(el.children));
      else if (el.name === 'li') {
        push('item', runsOf(el.children.filter((c) => !isBlock(c))));
        walk(el.children.filter((c) => isBlock(c)));
      } else if (el.name === 'blockquote') push('quote', runsOf(el.children));
      else if (el.name === 'pre') push('code', runsOf(el.children));
      else if (el.name === 'table') {
        for (const tr of $(el).find('tr').toArray()) {
          if ($(tr).closest('table')[0] !== el) continue;
          const cells = $(tr).children('td, th').toArray();
          const runs: IntroRun[] = [];
          cells.forEach((cell, i) => {
            if (i > 0) runs.push({ text: ' · ' });
            runs.push(...runsOf(cell.children));
          });
          push('paragraph', runs);
        }
      } else if (el.name === 'hr') continue;
      else if (el.children.some((c) => isBlock(c))) walk(el.children);
      else push('paragraph', runsOf(el.children));
    }
    flush();
  };

  walk(root.toArray().flatMap((el) => (isElement(el) ? el.children : [])));
  return { blocks, truncated };
}

/** Colapsa espaços, junta trechos vizinhos com o mesmo estilo e tira os vazios. */
function tidy(runs: IntroRun[]): IntroRun[] {
  const out: IntroRun[] = [];
  for (const r of runs) {
    const text = r.text.replace(/\s+/g, ' ');
    if (text === '') continue;
    const last = out.at(-1);
    if (last && last.href === r.href && !!last.strong === !!r.strong && !!last.em === !!r.em) last.text = (last.text + text).replace(/\s+/g, ' ');
    else out.push({ ...r, text });
  }
  // Espaço duplo entre trechos e espaço nas pontas do bloco.
  for (let i = 1; i < out.length; i++) if (out[i - 1]!.text.endsWith(' ') && out[i]!.text.startsWith(' ')) out[i]!.text = out[i]!.text.slice(1);
  if (out[0]) out[0].text = out[0].text.trimStart();
  if (out.at(-1)) out.at(-1)!.text = out.at(-1)!.text.trimEnd();
  return out.filter((r) => r.text !== '').map((r) => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined && v !== false)) as unknown as IntroRun);
}
