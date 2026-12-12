// Regras de arquivo dos anexos (change add-chat-mail-attachments, design §2 e §11.1).
import { describe, expect, it } from 'vitest';
import { blockedExtension, cleanFilename, cleanMimeType, isBlockedFilename, MAX_FILENAME_LENGTH } from './attachments';

describe('blockedExtension e isBlockedFilename', () => {
  const table: [string, string | null, string | null][] = [
    ['a.exe', 'exe', 'exe'],
    ['A.EXE', 'exe', 'exe'],
    ['a.EXE.gz', 'exe', 'exe'],
    ['a.exe.bz2', 'exe', 'exe'],
    ['a.iso', null, 'iso'],
    ['a.zip', null, null],
    ['relatorio.final.pdf', null, null],
    ['semponto', null, null],
    ['.exe', 'exe', 'exe'],
    ['a.exe.', null, null],
    ['a.gz', null, null],
  ];

  it.each(table)('%s dá %s no Chat e %s no Gmail', (name, chat, gmail) => {
    expect(blockedExtension(name, 'chat')).toBe(chat);
    expect(blockedExtension(name, 'gmail')).toBe(gmail);
    expect(isBlockedFilename(name, 'chat')).toBe(chat !== null);
    expect(isBlockedFilename(name, 'gmail')).toBe(gmail !== null);
  });
});

describe('cleanFilename', () => {
  it('troca controle, aspas e barras por _', () => {
    expect(cleanFilename('a"b\\c/d\r\ne\u0000f\u007f.pdf')).toBe('a_b_c_d__e_f_.pdf');
  });

  it('faz trim e devolve anexo quando sobra vazio', () => {
    expect(cleanFilename('  nota.txt  ')).toBe('nota.txt');
    expect(cleanFilename('')).toBe('anexo');
    expect(cleanFilename('   ')).toBe('anexo');
  });

  it('corta em 255 code points', () => {
    const long = 'a'.repeat(300);
    expect(cleanFilename(long)).toBe('a'.repeat(MAX_FILENAME_LENGTH));
    const emoji = '😀'.repeat(300);
    const out = cleanFilename(emoji);
    expect(Array.from(out)).toHaveLength(MAX_FILENAME_LENGTH);
    expect(out).toBe('😀'.repeat(MAX_FILENAME_LENGTH));
  });
});

describe('cleanMimeType', () => {
  it('normaliza tipo/subtipo e tira parâmetros', () => {
    expect(cleanMimeType('Image/PNG')).toBe('image/png');
    expect(cleanMimeType('audio/webm;codecs=opus')).toBe('audio/webm');
  });

  it('valor vazio, nulo ou fora do formato vira application/octet-stream', () => {
    expect(cleanMimeType('')).toBe('application/octet-stream');
    expect(cleanMimeType(null)).toBe('application/octet-stream');
    expect(cleanMimeType(undefined)).toBe('application/octet-stream');
    expect(cleanMimeType('texto')).toBe('application/octet-stream');
  });
});
