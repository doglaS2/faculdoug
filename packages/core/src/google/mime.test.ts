// G2.2: parse de cabeçalhos e do corpo do Gmail (design §7.2 e §7.2.1 da change add-google-workspace-integration).
import { describe, expect, it } from 'vitest';
import { decodeMimeHeader, parseAddressList, parseFrom, parseMessageBody, type GmailPart } from './mime';
import { GoogleParseError } from './errors';
import { base64UrlEncode } from './oauth';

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

  it('charset iso-8859-1 e windows-1252 pelo header da parte', () => {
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
        { filename: 'documentos.pdf', size: 48213 },
        { filename: 'notas.txt', size: 11 },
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
