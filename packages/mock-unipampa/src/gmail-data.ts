// Caixa de entrada fictícia do Gmail (design §9 da change add-google-workspace-integration): 9 mensagens
// na INBOX, 4 não lidas (1, 2, 3 e 9), mais a do cenário `google-new-mail`. Só nomes e endereços inventados.
import { createHash } from 'node:crypto';
import { MOCK_ACCOUNT } from './google-data';
import type { MockState } from './scenarios';

const HOUR_MS = 3600 * 1000;
const b64url = (bytes: Uint8Array | string) => Buffer.from(bytes).toString('base64url');

/** Parte MIME no formato da API do Gmail (`format=full`). */
export interface MockPart {
  partId: string;
  mimeType: string;
  filename: string;
  headers: { name: string; value: string }[];
  body: { size: number; data?: string; attachmentId?: string };
  parts?: MockPart[];
}

export interface MockMail {
  /** Posição na lista de design §9 (10 = `google-new-mail`). */
  n: number;
  id: string;
  threadId: string;
  /** Cabeçalhos como chegam no Gmail (alguns em RFC 2047). */
  headers: Record<'From' | 'To' | 'Subject' | 'Message-ID', string> & Partial<Record<'Cc' | 'References', string>>;
  snippet: string;
  /** Idade da mensagem em relação ao relógio do mock. */
  ageMs: number;
  unread: boolean;
  /** Corpo `format=full`: o payload sem os cabeçalhos do topo (o mock acrescenta). */
  body: Omit<MockPart, 'headers' | 'partId'> & { headers?: { name: string; value: string }[] };
}

const ALUNO = MOCK_ACCOUNT.email;

const textPart = (text: string, charset = 'UTF-8', bytes?: Uint8Array): Omit<MockPart, 'partId'> => {
  const data = bytes ?? new TextEncoder().encode(text);
  return { mimeType: 'text/plain', filename: '', headers: [{ name: 'Content-Type', value: `text/plain; charset="${charset}"` }], body: { size: data.length, data: b64url(data) } };
};
const htmlPart = (html: string): Omit<MockPart, 'partId'> => {
  const data = new TextEncoder().encode(html);
  return { mimeType: 'text/html', filename: '', headers: [{ name: 'Content-Type', value: 'text/html; charset="UTF-8"' }], body: { size: data.length, data: b64url(data) } };
};

/** HTML hostil da mensagem 1: script, meta refresh, pixel remoto e um link (design §9). */
export const HOSTILE_HTML =
  '<html><head><meta http-equiv="refresh" content="0;url=https://exemplo.org/"><script>window.__pwned = true;</script></head>' +
  '<body><p>Olá, turma!</p><p>A <b>Lista 3</b> está no Moodle.</p><img src="https://exemplo.org/pixel.png" alt="">' +
  '<p><a href="https://exemplo.org/lista3">Ver a lista</a></p>' +
  Array.from({ length: 60 }, (_, i) => `<p>Observação ${i + 1}: confira os exercícios e o prazo de entrega no Moodle.</p>`).join('') +
  '</body></html>';

/**
 * Mensagem 5: header `iso-8859-1` com o corpo já em UTF-8, como a API do Gmail real entrega (ela converte o
 * `body.data` para UTF-8 e mantém o header original).
 */
const LATIN1_DECLARED_TEXT = 'Reunião amanhã às 10h no laboratório.';

/** Bytes dos anexos fictícios, por `attachmentId` (`messages.attachments.get`, download pelo app). */
export const MOCK_ATTACHMENTS: Record<string, Uint8Array> = {
  'anexo-docs-3': new TextEncoder().encode(['%PDF-1.4', '% documento fictício do mock', '%%EOF', ''].join('\n')),
};

const id = (n: number) => `18f00000000000${n.toString(16).padStart(2, '0')}`;

function multipart(subtype: string, parts: Omit<MockPart, 'partId'>[]): MockMail['body'] {
  return { mimeType: `multipart/${subtype}`, filename: '', body: { size: 0 }, parts: parts.map((p, i) => ({ ...p, partId: String(i) })) };
}

export const MOCK_MAILS: MockMail[] = [
  {
    n: 1,
    id: id(1),
    threadId: id(1),
    headers: { From: '"Prof. Ana Exemplo" <ana.exemplo@unipampa.edu.br>', To: ALUNO, Subject: '[447001] Lista 3 de Estruturas de Dados II', 'Message-ID': '<lista3-1@mock.exemplo>' },
    snippet: 'Olá, turma! A Lista 3 está no Moodle.',
    ageMs: 1 * HOUR_MS,
    unread: true,
    body: multipart('alternative', [textPart('Olá, turma!\nA Lista 3 está no Moodle.'), htmlPart(HOSTILE_HTML)]),
  },
  {
    n: 2,
    id: id(2),
    threadId: id(2),
    // nome em RFC 2047 (B) para o parse do From
    headers: { From: '=?UTF-8?B?Q29vcmRlbmHDp8OjbyBkZSBFbmdlbmhhcmlhIGRlIFNvZnR3YXJl?= <coord.es@unipampa.edu.br>', To: ALUNO, Subject: 'Ajuste de matrícula', 'Message-ID': '<ajuste-2@mock.exemplo>' },
    snippet: 'O período de ajuste de matrícula vai até sexta.',
    ageMs: 5 * HOUR_MS,
    unread: true,
    body: textPart('O período de ajuste de matrícula vai até sexta.'),
  },
  {
    n: 3,
    id: id(3),
    threadId: id(3),
    headers: { From: 'Secretaria Acadêmica <secretaria.alegrete@unipampa.edu.br>', To: ALUNO, Subject: 'Documentos pendentes', 'Message-ID': '<docs-3@mock.exemplo>' },
    snippet: 'Faltam documentos no seu cadastro.',
    ageMs: 26 * HOUR_MS,
    unread: true,
    body: multipart('mixed', [
      textPart('Faltam documentos no seu cadastro. Veja o anexo.'),
      { mimeType: 'application/pdf', filename: 'documentos.pdf', headers: [{ name: 'Content-Type', value: 'application/pdf; name="documentos.pdf"' }], body: { size: 48213, attachmentId: 'anexo-docs-3' } },
    ]),
  },
  {
    n: 4,
    id: id(4),
    threadId: id(4),
    headers: { From: 'Moodle Unipampa <noreply@moodle.unipampa.edu.br>', To: ALUNO, Subject: 'CALCULO NUMERICO: novo aviso', 'Message-ID': '<aviso-4@mock.exemplo>' },
    snippet: 'Há um novo aviso no fórum da disciplina.',
    ageMs: 50 * HOUR_MS,
    unread: false,
    body: textPart('Há um novo aviso no fórum da disciplina.'),
  },
  {
    n: 5,
    id: id(5),
    threadId: id(5),
    headers: { From: 'Colega Fictício <colega@unipampa.edu.br>', To: ALUNO, Subject: 'Grupo do trabalho', 'Message-ID': '<grupo-5@mock.exemplo>' },
    snippet: 'Reunião amanhã às 10h no laboratório.',
    ageMs: 74 * HOUR_MS,
    unread: false,
    body: textPart(LATIN1_DECLARED_TEXT, 'iso-8859-1'),
  },
  {
    n: 6,
    id: id(6),
    threadId: id(6),
    headers: { From: 'Boletim <boletim@exemplo.org>', To: ALUNO, Subject: 'Novidades', 'Message-ID': '<boletim-6@mock.exemplo>' },
    snippet: 'As novidades da semana.',
    ageMs: 122 * HOUR_MS,
    unread: false,
    body: textPart('As novidades da semana.'),
  },
  {
    n: 7,
    id: id(7),
    threadId: id(7),
    // assunto em RFC 2047 (Q)
    headers: { From: 'Direção do Campus <direcao.alegrete@unipampa.edu.br>', To: ALUNO, Subject: '=?UTF-8?Q?Calend=C3=A1rio_acad=C3=AAmico?=', 'Message-ID': '<calendario-7@mock.exemplo>' },
    snippet: 'Segue o calendário acadêmico do semestre.',
    ageMs: 194 * HOUR_MS,
    unread: false,
    body: textPart('Segue o calendário acadêmico do semestre.'),
  },
  {
    n: 8,
    id: id(8),
    threadId: id(8),
    headers: {
      From: 'Prof. Bruno Exemplo <bruno.exemplo@unipampa.edu.br>',
      To: ALUNO,
      Cc: `colega@unipampa.edu.br, ${ALUNO}`,
      Subject: 'Dúvida sobre a prova',
      'Message-ID': '<duvida-8@mock.exemplo>',
      References: '<anterior-8@mock.exemplo>',
    },
    snippet: 'A prova cobre os capítulos 1 a 4.',
    ageMs: 242 * HOUR_MS,
    unread: false,
    // só HTML, sem text/plain
    body: htmlPart('<p>Oi!</p><p>A prova cobre os capítulos 1 a 4.<br>Abraço,<br>Bruno &amp; equipe</p>'),
  },
  {
    n: 9,
    id: id(9),
    threadId: id(9),
    headers: { From: 'Prof. Carla Exemplo <carla.exemplo@unipampa.edu.br>', To: ALUNO, Subject: 'Trabalho final de Engenharia de Software I', 'Message-ID': '<trabalho-9@mock.exemplo>' },
    snippet: 'O enunciado do trabalho final está disponível.',
    ageMs: 290 * HOUR_MS,
    unread: true,
    body: textPart('O enunciado do trabalho final está disponível.'),
  },
];

/** Mensagem do cenário `google-new-mail`. */
export const NEW_MAIL: MockMail = {
  n: 10,
  id: id(10),
  threadId: id(10),
  headers: { From: 'Prof. Ana Exemplo <ana.exemplo@unipampa.edu.br>', To: ALUNO, Subject: '[447001] Aula extra', 'Message-ID': '<aula-extra-10@mock.exemplo>' },
  snippet: 'Teremos aula extra na quinta.',
  ageMs: 10 * 60 * 1000,
  unread: true,
  body: textPart('Teremos aula extra na quinta.'),
};

/** Mensagem lida extra `i` do gancho `bulkMail`: mais nova que todas as da lista (idade de `i` segundos). */
function bulkMail(i: number): MockMail {
  const mid = `18f1${i.toString(16).padStart(12, '0')}`;
  return {
    n: 100 + i,
    id: mid,
    threadId: mid,
    headers: { From: 'Boletim <boletim@exemplo.org>', To: ALUNO, Subject: `Boletim ${i}`, 'Message-ID': `<bulk-${i}@mock.exemplo>` },
    snippet: `Boletim ${i}`,
    ageMs: i * 1000,
    unread: false,
    body: textPart(`Boletim ${i}`),
  };
}

/** Mensagens da INBOX no estado atual, da mais nova para a mais antiga. */
export function inboxMails(state: MockState): MockMail[] {
  const all = state.google.newMail ? [NEW_MAIL, ...MOCK_MAILS] : [...MOCK_MAILS];
  for (let i = 1; i <= state.google.bulkMail; i++) all.push(bulkMail(i));
  return all.sort((a, b) => a.ageMs - b.ageMs);
}

export function isUnread(state: MockState, m: MockMail): boolean {
  return m.unread && !state.google.readMail.has(m.id);
}

function internalDate(state: MockState, m: MockMail): string {
  return String((state.clockNow ?? Date.now()) - m.ageMs);
}

function headerList(m: MockMail, wanted?: string[]): { name: string; value: string }[] {
  const all = Object.entries(m.headers).map(([name, value]) => ({ name, value }));
  return wanted ? all.filter((h) => wanted.some((w) => w.toLowerCase() === h.name.toLowerCase())) : all;
}

/** `messages.get` em `format=metadata` (só os cabeçalhos pedidos) ou `format=full`. */
export function messageResource(state: MockState, m: MockMail, format: string, metadataHeaders: string[]) {
  const labelIds = isUnread(state, m) ? ['UNREAD', 'INBOX'] : ['INBOX'];
  const base = { id: m.id, threadId: m.threadId, labelIds, snippet: m.snippet, internalDate: internalDate(state, m), sizeEstimate: 2048 };
  if (format === 'metadata') return { ...base, payload: { mimeType: m.body.mimeType, headers: headerList(m, metadataHeaders) } };
  const top = [...headerList(m), { name: 'MIME-Version', value: '1.0' }, ...(m.body.headers ?? [])];
  return { ...base, payload: { partId: '', ...m.body, headers: top } };
}

/**
 * Mensagem 2 do cenário `google-mail-inline-image` (add-chat-mail-attachments §9.2): `multipart/related` com o
 * HTML que cita `cid:logo-mock` e uma parte `image/png` sem `filename`, com `Content-ID: <logo-mock>`.
 */
export function inlineImageMail(m: MockMail, png: Uint8Array): MockMail {
  const image: Omit<MockPart, 'partId'> = {
    mimeType: 'image/png',
    filename: '',
    headers: [
      { name: 'Content-Type', value: 'image/png' },
      { name: 'Content-ID', value: '<logo-mock>' },
    ],
    body: { size: png.length, data: b64url(png) },
  };
  return { ...m, body: multipart('related', [htmlPart('<p>O período de ajuste de matrícula vai até sexta.</p><img src="cid:logo-mock" alt="logo">'), image]) };
}

/** Campos de um `raw` recebido em `messages.send`, para os testes conferirem o que o app enviou. */
export interface ParsedSent {
  headers: Record<string, string>;
  /** `Subject` com as encoded-words decodificadas. */
  subject: string;
  body: string;
  /** Partes com `Content-Disposition: attachment` de um `multipart/mixed` (add-chat-mail-attachments §9.2). */
  attachments: { filename: string; contentType: string; size: number; sha256: string }[];
}

/** Cabeçalhos de um bloco MIME (linhas dobradas juntadas). */
function headersOf(head: string): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const line of head.replace(/\r\n[ \t]/g, ' ').split('\r\n')) {
    const i = line.indexOf(':');
    if (i > 0) headers[line.slice(0, i)] = line.slice(i + 1).trim();
  }
  return headers;
}

const fromBase64 = (s: string) => Buffer.from(s.replace(/\s+/g, ''), 'base64');

/** Nome do anexo: `filename*=UTF-8''` quando houver, senão `filename="..."`. */
function dispositionName(value: string): string {
  const star = /filename\*=UTF-8''([^;\s]+)/i.exec(value);
  if (star) return decodeURIComponent(star[1]!);
  return /filename="([^"]*)"/i.exec(value)?.[1] ?? '';
}

export function parseSentRaw(rawB64Url: string): ParsedSent {
  const bytes = Buffer.from(rawB64Url, 'base64url');
  const text = bytes.toString('latin1');
  const split = text.indexOf('\r\n\r\n');
  const headers = headersOf(Buffer.from(split >= 0 ? text.slice(0, split) : text, 'latin1').toString('utf8'));
  const subject = (headers.Subject ?? '').replace(/=\?UTF-8\?B\?([^?]*)\?=\s*/gi, (_, b: string) => Buffer.from(b, 'base64').toString('utf8')).trim();
  const rest = split >= 0 ? text.slice(split + 4) : '';
  const boundary = /^multipart\/mixed;\s*boundary="?([^";]+)"?/i.exec(headers['Content-Type'] ?? '')?.[1];
  if (!boundary) return { headers, subject, body: fromBase64(rest).toString('utf8'), attachments: [] };
  let body = '';
  let bodySeen = false;
  const attachments: ParsedSent['attachments'] = [];
  const parts = rest.split(`--${boundary}`).slice(1);
  for (const raw of parts) {
    if (raw.startsWith('--')) break;
    const chunk = raw.replace(/^\r\n/, '').replace(/\r\n$/, '');
    const at = chunk.indexOf('\r\n\r\n');
    const h = headersOf(at >= 0 ? chunk.slice(0, at) : chunk);
    const content = fromBase64(at >= 0 ? chunk.slice(at + 4) : '');
    const contentType = (h['Content-Type'] ?? '').split(';')[0]!.trim();
    if (/^attachment/i.test(h['Content-Disposition'] ?? '')) {
      attachments.push({ filename: dispositionName(h['Content-Disposition']!), contentType, size: content.length, sha256: createHash('sha256').update(content).digest('hex') });
    } else if (!bodySeen && contentType.toLowerCase() === 'text/plain') {
      body = content.toString('utf8');
      bodySeen = true;
    }
  }
  return { headers, subject, body, attachments };
}
