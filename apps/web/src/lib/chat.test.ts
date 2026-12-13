import type { ChatMessage } from '@faculdoug/core';
import { describe, expect, it } from 'vitest';
import { chatDayLabel, composerRows, groupChatByDay, linkifyChat } from './chat';

const now = new Date('2026-10-15T15:00:00-03:00');
const m = (name: string, senderName: string, createdAt: string, mine = false): ChatMessage => ({ name, senderName, mine, text: name, createdAt, threadName: null, attachments: [] });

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
    expect(days.map((d) => [d.label, d.items.map((i) => `${i.message.name}${i.showSender ? '*' : ''}`)])).toEqual([
      ['Ontem', ['a*', 'b', 'c']],
      ['Hoje', ['d*', 'e*', 'f']],
    ]);
  });
});

describe('linkifyChat', () => {
  it('separa links http(s) do texto, sem a pontuação final; HTML continua texto', () => {
    expect(linkifyChat('Veja https://exemplo.org/a?b=1. Valeu')).toEqual([
      { kind: 'text', text: 'Veja ' },
      { kind: 'link', href: 'https://exemplo.org/a?b=1' },
      { kind: 'text', text: '. Valeu' },
    ]);
    expect(linkifyChat('<b>oi</b>')).toEqual([{ kind: 'text', text: '<b>oi</b>' }]);
    expect(linkifyChat('javascript:alert(1) ftp://x')).toEqual([{ kind: 'text', text: 'javascript:alert(1) ftp://x' }]);
  });
});

describe('composerRows', () => {
  it('1 a 6 linhas', () => {
    expect(composerRows('')).toBe(1);
    expect(composerRows('a\nb')).toBe(2);
    expect(composerRows('1\n2\n3\n4\n5\n6\n7\n8')).toBe(6);
  });
});
