// G2.2: parse de cabeçalhos e do corpo do Gmail (design §7.2 e §7.2.1 da change add-google-workspace-integration).
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { attachmentDisposition, attachmentParts, buildRawMessage, decodeMimeHeader, encodeSubject, htmlToQuoteText, parseAddressList, parseFrom, parseMessageBody, rawToBase64Url, replyAllCc, replyQuote, replySubject, type GmailPart } from './mime';
import { GoogleParseError } from './errors';
import { base64UrlEncode } from './oauth';
import { parseSentRaw } from '../../../mock-unipampa/src/gmail-data';

const enc = (s: string) => base64UrlEncode(new TextEncoder().encode(s));
const part = (mimeType: string, data: string | Uint8Array, opts: { charset?: string; filename?: string; size?: number } = {}): GmailPart => {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return {
    mimeType,
    filename: opts.filename ?? '',
    headers: [{ name: 'Content-Type', value: `${mimeType}${opts.charset ? `; charset="${opts.charset}"` : ''}` }],
    body: opts.filename ? { size: opts.size ?? bytes.length, attachmentId: 'a1' } : { size: bytes.length, data: base64UrlEncode(bytes) },
  };
};
const multi = (subtype: string, parts: GmailPart[]): GmailPart => ({ mimeType: `multipart/${subtype}`, filename: '', headers: [], body: { size: 0 }, parts });

describe('decodeMimeHeader (RFC 2047)', () => {
  it('B e Q, inclusive charset iso-8859-1, e texto puro intacto', () => {
    expect(decodeMimeHeader('=?UTF-8?B?Q29vcmRlbmHDp8OjbyBkZSBFbmdlbmhhcmlhIGRlIFNvZnR3YXJl?=')).toBe('Coordenação de Engenharia de Software');
    expect(decodeMimeHeader('=?UTF-8?Q?Calend=C3=A1rio_acad=C3=AAmico?=')).toBe('Calendário acadêmico');
    expect(decodeMimeHeader('=?iso-8859-1?q?Reuni=E3o?= amanhã')).toBe('Reunião amanhã');
    expect(decodeMimeHeader('Assunto comum')).toBe('Assunto comum');
  });

  it('espaço entre encoded-words vizinhas some, e um caractere partido entre duas palavras B é remontado', () => {
    // "ção" em UTF-8: c3 a7 c3 a3 6f, partido no meio do "ç"
    expect(decodeMimeHeader('=?UTF-8?B?w6c=?= =?UTF-8?B?w6Nv?=')).toBe('ção');
    expect(decodeMimeHeader('=?UTF-8?Q?Ol=C3?=\r\n =?UTF-8?Q?=A1_mundo?=')).toBe('Olá mundo');
    expect(decodeMimeHeader('Re: =?UTF-8?Q?D=C3=BAvida?= sobre')).toBe('Re: Dúvida sobre');
  });

  it('charset desconhecido cai para UTF-8 e encoded-word malformada fica como veio', () => {
    expect(decodeMimeHeader('=?x-inexistente?Q?abc?=')).toBe('abc');
    expect(decodeMimeHeader('=?UTF-8?X?abc?=')).toBe('=?UTF-8?X?abc?=');
  });
});

describe('parseFrom', () => {
  it('os três formatos de design §7.2: "Nome" <e-mail>, Nome <e-mail> e e-mail', () => {
    expect(parseFrom('"Prof. Ana Exemplo" <ana.exemplo@unipampa.edu.br>')).toEqual({ name: 'Prof. Ana Exemplo', email: 'ana.exemplo@unipampa.edu.br' });
    expect(parseFrom('Secretaria Acadêmica <secretaria.alegrete@unipampa.edu.br>')).toEqual({ name: 'Secretaria Acadêmica', email: 'secretaria.alegrete@unipampa.edu.br' });
    expect(parseFrom('boletim@exemplo.org')).toEqual({ name: 'boletim@exemplo.org', email: 'boletim@exemplo.org' });
  });

  it('nome vazio vira o e-mail; nome em RFC 2047 é decodificado; aspas escapadas', () => {
    expect(parseFrom('"" <x@exemplo.org>')).toEqual({ name: 'x@exemplo.org', email: 'x@exemplo.org' });
    expect(parseFrom('<x@exemplo.org>')).toEqual({ name: 'x@exemplo.org', email: 'x@exemplo.org' });
    expect(parseFrom('=?UTF-8?B?Q29vcmRlbmHDp8OjbyBkZSBFbmdlbmhhcmlhIGRlIFNvZnR3YXJl?= <coord.es@unipampa.edu.br>')).toEqual({
      name: 'Coordenação de Engenharia de Software',
      email: 'coord.es@unipampa.edu.br',
    });
    expect(parseFrom('"Fulano \\"Apelido\\"" <f@exemplo.org>')).toEqual({ name: 'Fulano "Apelido"', email: 'f@exemplo.org' });
  });
});

describe('parseAddressList', () => {
  it('lista de e-mails, com vírgula dentro de aspas e grupo vazio ignorados', () => {
    expect(parseAddressList('colega@unipampa.edu.br, aluno.teste@unipampa.edu.br')).toEqual(['colega@unipampa.edu.br', 'aluno.teste@unipampa.edu.br']);
    expect(parseAddressList('"Silva, Ana" <ana@x.org>, Bruno <bruno@x.org>')).toEqual(['ana@x.org', 'bruno@x.org']);
    expect(parseAddressList('undisclosed-recipients:;')).toEqual([]);
    expect(parseAddressList('')).toEqual([]);
  });
});

describe('parseMessageBody', () => {
  it('texto simples', () => {
    expect(parseMessageBody(part('text/plain', 'Olá!', { charset: 'UTF-8' }))).toEqual({ text: 'Olá!', html: null, attachments: [] });
  });

  it('alternative: texto e HTML; o HTML é a primeira text/html', () => {
    const p = multi('alternative', [part('text/plain', 'oi'), part('text/html', '<p>oi</p>'), part('text/html', '<p>segunda</p>')]);
    expect(parseMessageBody(p)).toEqual({ text: 'oi', html: '<p>oi</p>', attachments: [] });
  });

  it('só HTML: text nulo', () => {
    expect(parseMessageBody(part('text/html', '<p>só html</p>'))).toEqual({ text: null, html: '<p>só html</p>', attachments: [] });
  });

  it('header iso-8859-1 com corpo já em UTF-8 (como a API do Gmail entrega): decodifica como UTF-8, sem mojibake', () => {
    const utf8 = new TextEncoder().encode('Prezada Comunidade Acadêmica, até 17/12 às 10h');
    expect(parseMessageBody(part('text/html', utf8, { charset: 'iso-8859-1' })).html).toBe('Prezada Comunidade Acadêmica, até 17/12 às 10h');
    expect(parseMessageBody(part('text/plain', utf8, { charset: 'windows-1252' })).text).toBe('Prezada Comunidade Acadêmica, até 17/12 às 10h');
  });

  it('bytes que não são UTF-8 válido: charset iso-8859-1 e windows-1252 pelo header da parte', () => {
    const latin1 = Uint8Array.from([0x52, 0x65, 0x75, 0x6e, 0x69, 0xe3, 0x6f]); // "Reunião"
    expect(parseMessageBody(part('text/plain', latin1, { charset: 'iso-8859-1' })).text).toBe('Reunião');
    const cp1252 = Uint8Array.from([0x93, 0x6f, 0x69, 0x94, 0x20, 0x80]); // “oi” €
    expect(parseMessageBody(part('text/plain', cp1252, { charset: 'windows-1252' })).text).toBe('“oi” €');
  });

  it('anexo listado com nome e tamanho e fora do texto; partes text/plain fora de anexos são concatenadas', () => {
    const p = multi('mixed', [
      multi('alternative', [part('text/plain', 'primeira'), part('text/html', '<p>x</p>')]),
      part('text/plain', 'segunda'),
      part('application/pdf', '', { filename: 'documentos.pdf', size: 48213 }),
      part('text/plain', 'não é corpo', { filename: 'notas.txt', size: 11 }),
    ]);
    expect(parseMessageBody(p)).toEqual({
      text: 'primeira\nsegunda',
      html: '<p>x</p>',
      attachments: [
        { filename: 'documentos.pdf', size: 48213, mimeType: 'application/pdf', contentId: null },
        { filename: 'notas.txt', size: 11, mimeType: 'text/plain', contentId: null },
      ],
    });
  });

  it('data que não é base64url vira GoogleParseError email', () => {
    expect(() => parseMessageBody({ mimeType: 'text/plain', filename: '', headers: [], body: { size: 3, data: '***' } })).toThrow(GoogleParseError);
  });

  it('parte sem dados não quebra', () => {
    expect(parseMessageBody({ mimeType: 'text/plain', filename: '', headers: [], body: { size: 0 } })).toEqual({ text: '', html: null, attachments: [] });
  });

  it('o enc do teste confere com o base64url sem padding', () => {
    expect(enc('ab?')).toBe('YWI_');
  });
});

describe('montagem do envio (G3, design §11)', () => {
  const CRLF = '\r\n';

  it('bytes exatos de uma mensagem nova: cabeçalhos na ordem, assunto codificado e corpo em base64 com CRLF', () => {
    const raw = buildRawMessage({ from: 'aluno.teste@unipampa.edu.br', to: ['ana.exemplo@unipampa.edu.br'], cc: [], subject: 'Olá', body: 'Oi!\nTudo bem?' });
    expect(raw).toBe(
      [
        'From: aluno.teste@unipampa.edu.br',
        'To: ana.exemplo@unipampa.edu.br',
        'Subject: =?UTF-8?B?T2zDoQ==?=',
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset="UTF-8"',
        'Content-Transfer-Encoding: base64',
        '',
        'T2khDQpUdWRvIGJlbT8=',
        '',
      ].join(CRLF),
    );
  });

  it('bytes exatos de uma resposta: Cc, In-Reply-To e References (References original + Message-ID)', () => {
    const raw = buildRawMessage({
      from: 'aluno.teste@unipampa.edu.br',
      to: ['bruno.exemplo@unipampa.edu.br'],
      cc: ['colega@unipampa.edu.br', 'outra@exemplo.org'],
      subject: 'Re: Dúvida sobre a prova',
      body: 'Obrigado!\n\nEm 10/10/2026 09:00, Prof. Bruno Exemplo escreveu:\n> Oi!',
      inReplyTo: '<duvida-8@mock.exemplo>',
      references: '<anterior-8@mock.exemplo>',
    });
    expect(raw).toBe(
      [
        'From: aluno.teste@unipampa.edu.br',
        'To: bruno.exemplo@unipampa.edu.br',
        'Cc: colega@unipampa.edu.br, outra@exemplo.org',
        'Subject: =?UTF-8?B?UmU6IETDunZpZGEgc29icmUgYSBwcm92YQ==?=',
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset="UTF-8"',
        'Content-Transfer-Encoding: base64',
        'In-Reply-To: <duvida-8@mock.exemplo>',
        'References: <anterior-8@mock.exemplo> <duvida-8@mock.exemplo>',
        '',
        'T2JyaWdhZG8hDQoNCkVtIDEwLzEwLzIwMjYgMDk6MDAsIFByb2YuIEJydW5vIEV4ZW1wbG8gZXNj',
        'cmV2ZXU6DQo+IE9pIQ==',
        '',
      ].join(CRLF),
    );
  });

  it('resposta sem References original usa só o Message-ID; CR/LF em cabeçalho vindo do Gmail vira espaço', () => {
    const raw = buildRawMessage({ from: 'a@x.br', to: ['b@x.br'], cc: [], subject: 's', body: 'b', inReplyTo: '<m@x>\r\nBcc: c@x.br', references: null });
    expect(raw).toContain(`In-Reply-To: <m@x> Bcc: c@x.br${CRLF}References: <m@x> Bcc: c@x.br${CRLF}`);
    expect(raw.split(CRLF).filter((l) => l.startsWith('Bcc:'))).toEqual([]);
  });

  it('assunto com CR/LF vira uma linha só antes da codificação (design §9 da change harden-pentest-findings)', () => {
    const raw = buildRawMessage({ from: 'a@x.br', to: ['b@x.br'], cc: [], subject: 'a\r\nBcc: x@exemplo.org', body: 'b' });
    const header = raw.split(CRLF).find((l) => l.startsWith('Subject: '))!;
    expect(decodeMimeHeader(header.slice('Subject: '.length))).toBe('a Bcc: x@exemplo.org');
    expect(raw.split(CRLF).filter((l) => l.startsWith('Bcc:'))).toEqual([]);
  });

  it('assunto UTF-8 em encoded-words de até 75 caracteres, separadas por CRLF + espaço, sem partir caractere', () => {
    const subject = 'Ação '.repeat(30).trim();
    const encoded = encodeSubject(subject);
    const words = encoded.split(`${CRLF} `);
    expect(words.length).toBeGreaterThan(1);
    for (const w of words) {
      expect(w.length).toBeLessThanOrEqual(75);
      expect(w).toMatch(/^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/);
      // cada palavra decodifica sozinha em UTF-8 válido
      const bytes = Uint8Array.from(atob(w.slice(10, -2)), (c) => c.charCodeAt(0));
      expect(() => new TextDecoder('utf-8', { fatal: true }).decode(bytes)).not.toThrow();
    }
    expect(decodeMimeHeader(encoded)).toBe(subject);
    expect(encodeSubject('')).toBe('=?UTF-8?B??=');
  });

  it('base64url do raw sem padding', () => {
    expect(rawToBase64Url('ab?')).toBe('YWI_');
    expect(rawToBase64Url('a')).toBe('YQ');
  });

  it('"Re: " sem duplicar (sem diferença de maiúsculas)', () => {
    expect(replySubject('Dúvida sobre a prova')).toBe('Re: Dúvida sobre a prova');
    expect(replySubject('RE: Dúvida')).toBe('RE: Dúvida');
    expect(replySubject('re:Dúvida')).toBe('re:Dúvida');
    expect(replySubject('Reunião')).toBe('Re: Reunião');
  });

  it('Responder a todos: Cc = to + cc originais sem o próprio e-mail e sem duplicatas', () => {
    expect(
      replyAllCc({ to: ['aluno.teste@unipampa.edu.br', 'Colega@unipampa.edu.br'], cc: ['colega@unipampa.edu.br', 'ALUNO.TESTE@unipampa.edu.br', 'x@y.br'] }, 'aluno.teste@unipampa.edu.br', 'bruno@x.br'),
    ).toEqual(['Colega@unipampa.edu.br', 'x@y.br']);
    // o remetente original já vai em To
    expect(replyAllCc({ to: ['bruno@x.br'], cc: [] }, 'a@x.br', 'bruno@x.br')).toEqual([]);
  });

  it('citação a partir do HTML da mensagem 8 (sem text/plain)', () => {
    const html = '<style>p{color:red}</style><p>Oi!</p><p>A prova cobre os capítulos 1 a 4.<br>Abraço,<br>Bruno &amp; equipe</p><script>x()</script>';
    expect(htmlToQuoteText(html)).toBe('Oi!\nA prova cobre os capítulos 1 a 4.\nAbraço,\nBruno & equipe');
    expect(replyQuote({ date: '2026-10-10T12:00:00Z', fromName: 'Prof. Bruno Exemplo', text: null, html })).toBe(
      '\n\nEm 10/10/2026 09:00, Prof. Bruno Exemplo escreveu:\n> Oi!\n> A prova cobre os capítulos 1 a 4.\n> Abraço,\n> Bruno & equipe',
    );
  });

  it('citação: entidades, mais de 2 linhas vazias colapsadas e no máximo 200 linhas citadas', () => {
    expect(htmlToQuoteText('<div>a&lt;b&gt; &quot;c&quot; &#39;d&#39;&nbsp;e</div><div></div><div></div><div></div><div>f</div>')).toBe('a<b> "c" \'d\' e\n\n\nf');
    const text = Array.from({ length: 250 }, (_, i) => `linha ${i + 1}`).join('\n');
    const q = replyQuote({ date: '2026-10-10T12:00:00Z', fromName: 'A', text, html: null });
    const quoted = q.split('\n').filter((l) => l.startsWith('> '));
    expect(quoted).toHaveLength(200);
    expect(quoted.at(-1)).toBe('> linha 200');
  });
});

describe('anexos para download', () => {
  it('attachmentParts segue a mesma ordem de parseMessageBody(...).attachments, sem descer em parte com nome', () => {
    const p = multi('mixed', [
      multi('alternative', [part('text/plain', 'oi'), part('text/html', '<p>oi</p>')]),
      { mimeType: 'application/pdf', filename: 'a.pdf', body: { size: 10, attachmentId: 'A' } },
      multi('mixed', [{ mimeType: 'image/png', filename: 'b.png', body: { size: 5, attachmentId: 'B' } }]),
      { mimeType: 'message/rfc822', filename: 'c.eml', body: { size: 3, attachmentId: 'C' }, parts: [{ mimeType: 'text/plain', filename: 'dentro.txt', body: { size: 1 } }] },
    ]);
    expect(attachmentParts(p).map((x) => x.filename)).toEqual(parseMessageBody(p).attachments.map((a) => a.filename));
    expect(attachmentParts(p).map((x) => x.body?.attachmentId)).toEqual(['A', 'B', 'C']);
  });

  it('attachmentDisposition limpa o nome vindo do e-mail e leva o nome UTF-8 em filename*', () => {
    expect(attachmentDisposition('documentos.pdf')).toBe(`attachment; filename="documentos.pdf"; filename*=UTF-8''documentos.pdf`);
    expect(attachmentDisposition('Relatório (final).pdf')).toBe(`attachment; filename="Relat_rio (final).pdf"; filename*=UTF-8''Relat%C3%B3rio%20%28final%29.pdf`);
    const evil = attachmentDisposition('../a"b\\c\r\nSet-Cookie: x=1.pdf');
    expect(evil).not.toMatch(/[\r\n]/);
    expect(evil).not.toContain('../');
    expect(evil).not.toContain('\\');
    expect(evil.split('"').length).toBe(3);
    expect(attachmentDisposition('')).toBe(`attachment; filename="anexo"; filename*=UTF-8''anexo`);
  });
});

describe('envio com anexos (add-chat-mail-attachments §6.2)', () => {
  const base = { from: 'aluno.teste@unipampa.edu.br', to: ['ana.exemplo@unipampa.edu.br'], cc: [], subject: 'Olá', body: 'Oi!' };
  const b64url = (raw: string) => Buffer.from(raw, 'utf8').toString('base64url');
  const sha = (bytes: Uint8Array) => Promise.resolve(createHash('sha256').update(bytes).digest('hex'));

  it('sem anexo (ausente ou vazio) a saída é a mesma de antes', () => {
    expect(buildRawMessage({ ...base, attachments: [] })).toBe(buildRawMessage(base));
    expect(buildRawMessage(base)).toContain('Content-Type: text/plain; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n');
  });

  it('nome hostil vira name="a_b;c__X-Evil: 1.pdf", sem CR/LF e com duas aspas por parâmetro', () => {
    const raw = buildRawMessage({ ...base, attachments: [{ filename: 'a"b;c\r\nX-Evil: 1.pdf', contentType: 'application/pdf', bytes: new Uint8Array([1]) }] });
    const typeLine = raw.split('\r\n').find((l) => l.startsWith('Content-Type: application/pdf'))!;
    const dispLine = raw.split('\r\n').find((l) => l.startsWith('Content-Disposition: attachment'))!;
    expect(typeLine).toBe('Content-Type: application/pdf; name="a_b;c__X-Evil: 1.pdf"');
    expect(dispLine.startsWith('Content-Disposition: attachment; filename="a_b;c__X-Evil: 1.pdf"; filename*=UTF-8\'\'')).toBe(true);
    expect(typeLine.split('"')).toHaveLength(3);
    expect(dispLine.split('"')).toHaveLength(3);
    expect(raw.split('\r\n').some((l) => l.startsWith('X-Evil'))).toBe(false);
  });

  it('dois anexos (um acentuado) montam o multipart/mixed de §6.2, conferido por parseSentRaw', async () => {
    const pdf = new Uint8Array(100).map((_, i) => (i * 7) % 256);
    const txt = new TextEncoder().encode('relatório\n');
    const raw = buildRawMessage({
      ...base,
      inReplyTo: '<m@x>',
      references: '<r@x>',
      attachments: [
        { filename: 'documento.pdf', contentType: 'application/pdf', bytes: pdf },
        { filename: 'relatório.txt', contentType: 'text/plain', bytes: txt },
      ],
    });
    const m = /^Content-Type: multipart\/mixed; boundary="(faculdoug-[0-9a-f-]{36})"$/m.exec(raw);
    expect(m).not.toBeNull();
    const b = m![1]!;
    const head = raw.slice(0, raw.indexOf('\r\n\r\n')).split('\r\n');
    expect(head.map((l) => l.split(':')[0])).toEqual(['From', 'To', 'Subject', 'MIME-Version', 'Content-Type', 'In-Reply-To', 'References']);
    expect(head).not.toContain('Content-Transfer-Encoding: base64');
    expect(raw.split(`--${b}\r\n`)).toHaveLength(4);
    expect(raw.endsWith(`--${b}--\r\n`)).toBe(true);
    expect(raw).toContain(`--${b}\r\nContent-Type: text/plain; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n`);
    expect(raw).toContain(`Content-Type: text/plain; name="relat_rio.txt"\r\nContent-Disposition: attachment; filename="relat_rio.txt"; filename*=UTF-8''relat%C3%B3rio.txt\r\n`);
    for (const line of raw.split('\r\n')) expect(line.length).toBeLessThanOrEqual(998);
    const parsed = parseSentRaw(b64url(raw));
    expect(parsed.body).toBe('Oi!');
    expect(parsed.headers['In-Reply-To']).toBe('<m@x>');
    expect(parsed.headers.References).toBe('<r@x> <m@x>');
    expect(parsed.attachments).toEqual([
      { filename: 'documento.pdf', contentType: 'application/pdf', size: 100, sha256: await sha(pdf) },
      { filename: 'relatório.txt', contentType: 'text/plain', size: txt.length, sha256: await sha(txt) },
    ]);
  });

  it('corpo vazio com anexo vira a parte de texto com base64 vazio', () => {
    const raw = buildRawMessage({ ...base, body: '', attachments: [{ filename: 'a.txt', contentType: 'text/plain', bytes: new Uint8Array([97]) }] });
    expect(raw).toMatch(/Content-Type: text\/plain; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n\r\n--faculdoug-/);
    expect(parseSentRaw(b64url(raw))).toMatchObject({ body: '', attachments: [{ filename: 'a.txt', size: 1 }] });
  });

  it('anexo grande (bytesToBase64 em blocos) volta igual', async () => {
    const big = new Uint8Array(100_000).map((_, i) => (i * 13) % 256);
    const parsed = parseSentRaw(b64url(buildRawMessage({ ...base, attachments: [{ filename: 'g.bin', contentType: 'application/octet-stream', bytes: big }] })));
    expect(parsed.attachments[0]).toMatchObject({ size: 100_000, sha256: await sha(big) });
  });

  it('imagem cid: sem nome aparece como imagem-2.png com contentId, na mesma posição em parseMessageBody e attachmentParts', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const inline: GmailPart = { mimeType: 'image/png', filename: '', headers: [{ name: 'Content-Type', value: 'image/png' }, { name: 'Content-ID', value: ' <Logo@X> ' }], body: { size: 4, data: base64UrlEncode(png) } };
    const noId: GmailPart = { mimeType: 'image/png', filename: '', headers: [{ name: 'Content-Type', value: 'image/png' }], body: { size: 4, data: base64UrlEncode(png) } };
    const p = multi('mixed', [
      multi('related', [part('text/html', '<img src="cid:Logo@X">'), inline, noId]),
      part('application/pdf', '', { filename: 'a.pdf', size: 3 }),
    ]);
    p.parts!.unshift(part('application/pdf', '', { filename: 'primeiro.pdf', size: 1 }));
    const body = parseMessageBody(p);
    expect(body.attachments).toEqual([
      { filename: 'primeiro.pdf', size: 1, mimeType: 'application/pdf', contentId: null },
      { filename: 'imagem-2.png', size: 4, mimeType: 'image/png', contentId: 'Logo@X' },
      { filename: 'a.pdf', size: 3, mimeType: 'application/pdf', contentId: null },
    ]);
    expect(body.html).toBe('<img src="cid:Logo@X">');
    expect(attachmentParts(p).map((x) => x.filename || 'inline')).toEqual(['primeiro.pdf', 'inline', 'a.pdf']);
    expect(attachmentParts(p)[1]).toBe(inline);
  });
});
