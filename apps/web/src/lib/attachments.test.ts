// Regras puras dos anexos (change add-chat-mail-attachments, design §8.2 e §11.3).
import { describe, expect, it } from 'vitest';
import {
  autoLoadImage,
  CHAT_TRANSFER_BUSY_TEXT,
  chatFileProblem,
  mailAttachmentsUsage,
  mailFilesProblem,
  normalizeCid,
  previewKind,
  referencedCids,
  replaceCids,
  serialLane,
  visibleMailAttachments,
} from './attachments';

describe('previewKind e autoLoadImage', () => {
  it('png, svg, audio/ogg, video/mp4, pdf e zip', () => {
    expect(previewKind('image/png')).toBe('image');
    expect(previewKind('image/svg+xml')).toBe('none');
    expect(previewKind('audio/ogg')).toBe('audio');
    expect(previewKind('video/mp4')).toBe('video');
    expect(previewKind('application/pdf')).toBe('pdf');
    expect(previewKind('application/zip')).toBe('none');
    expect(previewKind('IMAGE/JPEG')).toBe('image');
  });

  it('no Chat (size nulo) a imagem carrega sempre; no Gmail só até 10 MiB; o resto nunca', () => {
    expect(autoLoadImage('image', null)).toBe(true);
    expect(autoLoadImage('image', 10_485_760)).toBe(true);
    expect(autoLoadImage('image', 10_485_761)).toBe(false);
    expect(autoLoadImage('pdf', 1)).toBe(false);
    expect(autoLoadImage('audio', null)).toBe(false);
  });
});

describe('textos de recusa e de uso', () => {
  it('mailAttachmentsUsage', () => {
    expect(mailAttachmentsUsage(12_897_484)).toBe('12,3 MB de 25 MB');
    expect(mailAttachmentsUsage(0)).toBe('0 B de 25 MB');
  });

  it('chatFileProblem: vazio, acima de 200 MB e bloqueado, nesta ordem', () => {
    expect(chatFileProblem({ name: 'a.txt', size: 0 })).toBe('Arquivo vazio.');
    expect(chatFileProblem({ name: 'a.exe', size: 0 })).toBe('Arquivo vazio.');
    expect(chatFileProblem({ name: 'a.exe', size: 209_715_201 })).toBe('Arquivo maior que 200 MB, o limite do Google Chat.');
    expect(chatFileProblem({ name: 'setup.exe.gz', size: 1 })).toBe('O Google Chat não aceita arquivos .exe.');
    expect(chatFileProblem({ name: 'a.iso', size: 209_715_200 })).toBeNull();
  });

  it('mailFilesProblem: quantidade, soma e o primeiro bloqueado, nesta ordem', () => {
    const f = (name: string, size = 1) => ({ name, size });
    expect(mailFilesProblem(Array.from({ length: 21 }, (_, i) => f(`a${i}.exe`, 26_214_400)))).toBe('Até 20 arquivos por e-mail.');
    expect(mailFilesProblem([f('a.exe', 26_214_400), f('b.txt')])).toBe('Os anexos passam de 25 MB, o limite do Gmail.');
    expect(mailFilesProblem([f('a.txt'), f('b.iso'), f('c.exe')])).toBe('O Gmail não aceita arquivos .iso.');
    expect(mailFilesProblem([f('a.txt', 26_214_400)])).toBeNull();
    expect(mailFilesProblem([])).toBeNull();
  });

  it('o texto da recusa chat_transfer_busy', () => {
    expect(CHAT_TRANSFER_BUSY_TEXT).toBe('Outro anexo ainda está sendo transferido. Tente de novo quando ele terminar.');
  });
});

describe('imagens cid:', () => {
  it('normalizeCid: <Logo@X>, logo%40x e um % que não decodifica', () => {
    expect(normalizeCid('<Logo@X>')).toBe('logo@x');
    expect(normalizeCid('logo%40x')).toBe('logo@x');
    expect(normalizeCid('%E0%A4%A')).toBe('%e0%a4%a');
  });

  it('referencedCids e replaceCids trocam só os ids do mapa', () => {
    const html = '<img src="cid:Logo@X"><img src=\'cid:outra\'><div style="background:url(cid:logo%40x)"></div>';
    expect(referencedCids(html)).toEqual(new Set(['logo@x', 'outra']));
    const out = replaceCids(html, new Map([['logo@x', 'data:image/png;base64,AA==']]));
    expect(out).toBe('<img src="data:image/png;base64,AA=="><img src=\'cid:outra\'><div style="background:url(data:image/png;base64,AA==)"></div>');
    expect(replaceCids('cid:a.*', new Map([['a', 'x']]))).toBe('cid:a.*');
  });

  it('visibleMailAttachments tira as citadas no HTML e mantém o índice original', () => {
    const list = [
      { filename: 'a.pdf', contentId: null },
      { filename: 'imagem-2.png', contentId: 'Logo@X' },
      { filename: 'c.png', contentId: 'nao-citada' },
    ];
    expect(visibleMailAttachments(list, '<img src="cid:logo@x">').map((v) => [v.item.filename, v.index])).toEqual([
      ['a.pdf', 0],
      ['c.png', 2],
    ]);
    expect(visibleMailAttachments(list, null).map((v) => v.index)).toEqual([0, 1, 2]);
  });
});

describe('serialLane', () => {
  /** Chamada que só termina quando o teste manda. */
  function controlled() {
    let finish!: () => void;
    let fail!: (e: Error) => void;
    const done = new Promise<string>((resolve, reject) => {
      finish = () => resolve('ok');
      fail = reject;
    });
    return { done, finish, fail };
  }

  it('três chamadas juntas começam na ordem 1, 2, 3 e a segunda só depois de a primeira terminar', async () => {
    const lane = serialLane();
    const started: number[] = [];
    const calls = [controlled(), controlled(), controlled()];
    const results = calls.map((c, i) =>
      lane(() => {
        started.push(i + 1);
        return c.done;
      }),
    );
    await Promise.resolve();
    expect(started).toEqual([1]);
    calls[0]!.finish();
    await results[0];
    await Promise.resolve();
    expect(started).toEqual([1, 2]);
    calls[1]!.finish();
    calls[2]!.finish();
    await Promise.all(results);
    expect(started).toEqual([1, 2, 3]);
  });

  it('uma chamada que rejeita entrega a rejeição e a seguinte começa e resolve', async () => {
    const lane = serialLane();
    const bad = lane(() => Promise.reject(new Error('falhou')));
    const good = lane(() => Promise.resolve('depois'));
    await expect(bad).rejects.toThrow('falhou');
    await expect(good).resolves.toBe('depois');
  });
});
