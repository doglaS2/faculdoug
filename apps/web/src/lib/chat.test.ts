import type { ChatMessage, ChatPerson, ChatSpace } from '@faculdoug/core';
import { describe, expect, it } from 'vitest';
import {
  CHAT_PEOPLE_MIN_QUERY,
  CHAT_SEARCH_DEBOUNCE_MS,
  chatDayLabel,
  chatPreviewLine,
  composerRows,
  draftFailure,
  filterChatSpaces,
  groupChatByDay,
  initialOf,
  linkifyChat,
  normalizeSearch,
  peopleSectionState,
  visiblePeople,
} from './chat';

const now = new Date('2026-10-15T15:00:00-03:00');
const m = (name: string, senderName: string, createdAt: string, mine = false): ChatMessage => ({
  name,
  senderName,
  mine,
  text: name,
  createdAt,
  threadName: null,
  attachments: [],
});

describe('chatDayLabel', () => {
  it('Hoje, Ontem ou dd/mm no fuso de São Paulo', () => {
    expect(chatDayLabel('2026-10-15T09:00:00-03:00', now)).toBe('Hoje');
    expect(chatDayLabel('2026-10-15T02:00:00Z', now)).toBe('Ontem'); // 23:00 do dia 14 em São Paulo
    expect(chatDayLabel('2026-10-10T12:00:00-03:00', now)).toBe('10/10');
  });
});

describe('groupChatByDay', () => {
  it('grupos por dia em ordem; nome só no primeiro balão de cada sequência; nunca nos do próprio aluno', () => {
    const days = groupChatByDay(
      [
        m('a', 'Ana', '2026-10-14T10:00:00-03:00'),
        m('b', 'Ana', '2026-10-14T10:01:00-03:00'),
        m('c', 'Aluno', '2026-10-14T10:02:00-03:00', true),
        m('d', 'Ana', '2026-10-15T08:00:00-03:00'),
        m('e', 'Bruno', '2026-10-15T08:01:00-03:00'),
        m('f', 'Bruno', '2026-10-15T08:02:00-03:00'),
      ],
      now,
    );
    expect(
      days.map((d) => [d.label, d.items.map((i) => `${i.message.name}${i.showSender ? '*' : ''}`)]),
    ).toEqual([
      ['Ontem', ['a*', 'b', 'c']],
      ['Hoje', ['d*', 'e*', 'f']],
    ]);
  });
});

describe('linkifyChat', () => {
  const link = (href: string, text = href) => ({ kind: 'link', href, text });

  it('separa links http(s) do texto, sem a pontuação final; HTML continua texto', () => {
    expect(linkifyChat('Veja https://exemplo.org/a?b=1. Valeu')).toEqual([
      { kind: 'text', text: 'Veja ' },
      link('https://exemplo.org/a?b=1'),
      { kind: 'text', text: '. Valeu' },
    ]);
    expect(linkifyChat('<b>oi</b>')).toEqual([{ kind: 'text', text: '<b>oi</b>' }]);
  });

  it('domínio sem esquema vira link https, com o texto original', () => {
    expect(linkifyChat('Aula: meet.google.com/abc-defg-hij')).toEqual([
      { kind: 'text', text: 'Aula: ' },
      link('https://meet.google.com/abc-defg-hij', 'meet.google.com/abc-defg-hij'),
    ]);
    expect(linkifyChat('www.exemplo.xyz e exemplo.com.br/x?y=1#z')).toEqual([
      link('https://www.exemplo.xyz/', 'www.exemplo.xyz'),
      { kind: 'text', text: ' e ' },
      link('https://exemplo.com.br/x?y=1#z', 'exemplo.com.br/x?y=1#z'),
    ]);
    expect(linkifyChat('HTTP://Exemplo.ORG/A')).toEqual([
      link('http://exemplo.org/A', 'HTTP://Exemplo.ORG/A'),
    ]);
  });

  it('pontuação final fica fora do link; parêntese com par fica dentro', () => {
    for (const p of ['.', ',', ')', ';', '!', '?', ':', '...', ').', '"']) {
      expect(linkifyChat(`meet.google.com/a${p}`)).toEqual([
        link('https://meet.google.com/a', 'meet.google.com/a'),
        { kind: 'text', text: p },
      ]);
    }
    expect(linkifyChat('(https://exemplo.org/a)')).toEqual([
      { kind: 'text', text: '(' },
      link('https://exemplo.org/a'),
      { kind: 'text', text: ')' },
    ]);
    expect(linkifyChat('https://pt.wikipedia.org/wiki/Java_(linguagem).')).toEqual([
      link('https://pt.wikipedia.org/wiki/Java_(linguagem)'),
      { kind: 'text', text: '.' },
    ]);
  });

  it('só http(s): javascript:, data:, vbscript:, file: e ftp: continuam texto', () => {
    for (const t of [
      'javascript:alert(1)',
      'javascript:alert(document.cookie)',
      'JaVaScRiPt:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
      'ftp://x',
      'ftp://exemplo.com/a',
      'http://',
    ]) {
      expect(linkifyChat(t)).toEqual([{ kind: 'text', text: t }]);
    }
  });

  it('e-mail, arquivo, versão e sigla não viram link', () => {
    for (const t of [
      'fulano@exemplo.edu.br',
      'fulano.com@exemplo.com',
      'relatorio.pdf',
      'Node.js',
      'v1.2.3',
      'e.g.',
      'a.b',
    ]) {
      expect(linkifyChat(t)).toEqual([{ kind: 'text', text: t }]);
    }
  });

  it('vários links, quebras de linha e texto sem link', () => {
    expect(linkifyChat('a https://x.com\nb meet.google.com/q')).toEqual([
      { kind: 'text', text: 'a ' },
      link('https://x.com/', 'https://x.com'),
      { kind: 'text', text: '\nb ' },
      link('https://meet.google.com/q', 'meet.google.com/q'),
    ]);
    expect(linkifyChat('')).toEqual([]);
    expect(linkifyChat('sem link')).toEqual([{ kind: 'text', text: 'sem link' }]);
  });
});

describe('composerRows', () => {
  it('1 a 6 linhas', () => {
    expect(composerRows('')).toBe(1);
    expect(composerRows('a\nb')).toBe(2);
    expect(composerRows('1\n2\n3\n4\n5\n6\n7\n8')).toBe(6);
  });
});

// ---------- Busca (add-chat-search §5.2) ----------

const space = (id: string, displayName: string): ChatSpace => ({
  id,
  type: 'DIRECT_MESSAGE',
  displayName,
  lastActiveAt: null,
  lastMessage: null,
  unseenCount: 0,
  avatar: null,
});
const SPACES = [
  space('dm-colega', 'Colega Fictício'),
  space('grupo-es', 'Trabalho de ES'),
  space('monitoria-calc', 'Monitoria de Cálculo'),
  space('dm-antiga', 'Colega Dois'),
];
const person = (userId: string, spaceId: string | null = null): ChatPerson => ({
  userId,
  displayName: `P${userId}`,
  email: `p${userId}@unipampa.edu.br`,
  avatar: null,
  spaceId,
});

describe('normalizeSearch', () => {
  it('sem acento, minúsculo e com espaços colapsados', () => {
    expect(normalizeSearch('  Monitoria   de CÁLCULO ')).toBe('monitoria de calculo');
    expect(normalizeSearch('Fictício')).toBe('ficticio');
    expect(normalizeSearch('')).toBe('');
  });
});

describe('filterChatSpaces', () => {
  it('"dois" dá dm-antiga e "FICTICIO" dá dm-colega', () => {
    expect(filterChatSpaces(SPACES, 'dois').map((s) => s.id)).toEqual(['dm-antiga']);
    expect(filterChatSpaces(SPACES, 'FICTICIO').map((s) => s.id)).toEqual(['dm-colega']);
    expect(filterChatSpaces(SPACES, 'de  cálculo').map((s) => s.id)).toEqual(['monitoria-calc']);
    expect(filterChatSpaces(SPACES, 'zzz')).toEqual([]);
  });

  it('busca vazia devolve todas, na mesma ordem', () => {
    expect(filterChatSpaces(SPACES, '').map((s) => s.id)).toEqual([
      'dm-colega',
      'grupo-es',
      'monitoria-calc',
      'dm-antiga',
    ]);
    expect(filterChatSpaces(SPACES, '   ').map((s) => s.id)).toEqual([
      'dm-colega',
      'grupo-es',
      'monitoria-calc',
      'dm-antiga',
    ]);
  });
});

describe('visiblePeople', () => {
  it('tira quem tem DM entre as conversas mostradas', () => {
    const people = [person('1', 'dm-colega'), person('2', 'dm-antiga'), person('6'), person('7')];
    expect(visiblePeople(people, new Set(['dm-colega', 'grupo-es'])).map((p) => p.userId)).toEqual([
      '2',
      '6',
      '7',
    ]);
    expect(visiblePeople(people, new Set()).map((p) => p.userId)).toEqual(['1', '2', '6', '7']);
  });
});

describe('peopleSectionState', () => {
  const base = {
    query: 'col',
    debounced: 'col',
    peopleAllowed: true,
    isPending: false,
    isError: false,
    visibleCount: 2,
  };
  it('um caso por saída, na ordem do design', () => {
    expect(CHAT_SEARCH_DEBOUNCE_MS).toBe(300);
    expect(CHAT_PEOPLE_MIN_QUERY).toBe(3);
    expect(peopleSectionState({ ...base, query: '', debounced: '' })).toBe('none');
    expect(peopleSectionState({ ...base, query: 'c', debounced: 'c', peopleAllowed: false })).toBe('scope');
    expect(peopleSectionState({ ...base, query: 'co', debounced: 'co' })).toBe('hint');
    expect(peopleSectionState({ ...base, debounced: 'co' })).toBe('loading');
    expect(peopleSectionState({ ...base, isPending: true })).toBe('loading');
    expect(peopleSectionState({ ...base, isError: true })).toBe('error');
    expect(peopleSectionState({ ...base, visibleCount: 0 })).toBe('empty');
    expect(peopleSectionState(base)).toBe('list');
  });
});

describe('draftFailure', () => {
  it('um desfecho por código, e null dá failed', () => {
    expect(draftFailure('dm_refused')).toBe('refused');
    expect(draftFailure('not_found')).toBe('expired');
    expect(draftFailure('feature_unavailable')).toBe('scope');
    expect(draftFailure('google_unreachable')).toBe('failed');
    expect(draftFailure(null)).toBe('failed');
  });
});

describe('initialOf', () => {
  it('primeira letra em maiúscula (pt-BR), ? sem nome', () => {
    expect(initialOf('  colega novo')).toBe('C');
    expect(initialOf('ítalo')).toBe('Í');
    expect(initialOf('   ')).toBe('?');
  });
});

// ---------- Prévia da lista de conversas ----------

describe('chatPreviewLine', () => {
  const last = (over: Partial<NonNullable<ChatSpace['lastMessage']>>): ChatSpace['lastMessage'] => ({
    senderName: 'Colega Fictício',
    mine: false,
    text: 'Fechado, te vejo na biblioteca.',
    createdAt: '2026-12-17T12:00:00.000Z',
    ...over,
  });

  it('minha mensagem: "Você" no lugar do meu nome, texto inteiro (o corte é do CSS)', () => {
    const text = 'to dando uma olhada no relatório agora e já te mando o que achei da parte de métodos';
    expect(chatPreviewLine(last({ senderName: 'Aluno Teste da Silva', mine: true, text }))).toBe(`Você: ${text}`);
  });

  it('mensagem de outra pessoa mantém o nome do remetente', () => {
    expect(chatPreviewLine(last({}))).toBe('Colega Fictício: Fechado, te vejo na biblioteca.');
  });

  it('anexo: a prévia do servidor vai inteira depois de "Você:" ou do nome', () => {
    expect(chatPreviewLine(last({ mine: true, text: 'Anexo: rascunho.pdf e mais 2' }))).toBe('Você: Anexo: rascunho.pdf e mais 2');
    expect(chatPreviewLine(last({ text: 'Anexo: foto.png' }))).toBe('Colega Fictício: Anexo: foto.png');
  });

  it('remetente sem nome: "Alguém" de outra pessoa; minha continua "Você" (decide o id, não o nome)', () => {
    expect(chatPreviewLine(last({ senderName: 'Alguém', text: 'oi' }))).toBe('Alguém: oi');
    expect(chatPreviewLine(last({ senderName: 'Alguém', mine: true, text: 'oi' }))).toBe('Você: oi');
  });

  it('conversa sem mensagem: vazio', () => {
    expect(chatPreviewLine(null)).toBe('');
  });
});
