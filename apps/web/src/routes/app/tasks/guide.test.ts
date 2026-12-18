import type { BoardIntroBlock } from '@faculdoug/core';
import { describe, expect, it } from 'vitest';
import { buildGuide } from './guide';

const p = (text: string, extra: Partial<BoardIntroBlock['runs'][number]> = {}): BoardIntroBlock => ({ kind: 'paragraph', runs: [{ text, ...extra }] });
const h = (text: string): BoardIntroBlock => ({ kind: 'heading', runs: [{ text }] });
const li = (text: string): BoardIntroBlock => ({ kind: 'item', runs: [{ text }] });

describe('buildGuide', () => {
  it('abre uma seção por título e guarda o que vem antes numa seção de abertura', () => {
    const g = buildGuide([p('Leia tudo.'), h('Entrega'), p('Até sexta.'), h('Critérios'), li('Capa'), li('Sumário')]);
    expect(g.map((s) => s.title)).toEqual([null, 'Entrega', 'Critérios']);
    expect(g[2]!.pieces).toEqual([{ t: 'list', items: [[{ text: 'Capa' }], [{ text: 'Sumário' }]] }]);
  });

  it('sem texto antes do primeiro título não cria seção de abertura', () => {
    expect(buildGuide([h('Orientações'), p('Texto')]).map((s) => s.title)).toEqual(['Orientações']);
  });

  it('transforma linhas "a · b" seguidas em pares, com a linha sem número como legenda', () => {
    const g = buildGuide([p('Item · Peso'), p('Relatório · 60%'), p('Apresentação · 40%')]);
    expect(g[0]!.pieces).toEqual([
      {
        t: 'pairs',
        legend: ['Item', 'Peso'],
        rows: [
          { label: 'Relatório', value: '60%' },
          { label: 'Apresentação', value: '40%' },
        ],
      },
    ]);
  });

  it('linha única vira par sem legenda; três células juntam o valor', () => {
    expect(buildGuide([p('Grupo · 3 · pessoas')])[0]!.pieces).toEqual([{ t: 'pairs', legend: null, rows: [{ label: 'Grupo', value: '3 · pessoas' }] }]);
  });

  it('texto comprido com " · " continua parágrafo', () => {
    const long = `${'a'.repeat(100)} · ${'b'.repeat(100)}`;
    expect(buildGuide([p(long)])[0]!.pieces[0]!.t).toBe('text');
  });

  it('mídia e link soltos viram chips; link de anexo some', () => {
    const g = buildGuide(
      [p('Imagem no Moodle', { href: 'https://m/img.png' }), p('guia', { href: 'https://g' }), p('modelo.pdf', { href: 'https://m/modelo.pdf' })],
      new Set(['https://m/modelo.pdf']),
    );
    expect(g[0]!.pieces).toEqual([
      {
        t: 'chips',
        chips: [
          { text: 'Imagem no Moodle', href: 'https://m/img.png', kind: 'image' },
          { text: 'guia', href: 'https://g', kind: 'link' },
        ],
      },
    ]);
  });

  it('citação e código continuam como peças próprias; lista não junta através de outra peça', () => {
    const g = buildGuide([li('um'), { kind: 'quote', runs: [{ text: 'Atenção' }] }, li('dois'), { kind: 'code', runs: [{ text: 'x.pdf' }] }]);
    expect(g[0]!.pieces.map((x) => x.t)).toEqual(['list', 'quote', 'list', 'code']);
  });

  it('lista vazia de blocos não gera seção', () => {
    expect(buildGuide([])).toEqual([]);
  });
});
