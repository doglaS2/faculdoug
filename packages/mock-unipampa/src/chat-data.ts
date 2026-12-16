// Google Chat fictício (design §9 da change add-google-workspace-integration): uma DM com "Colega Fictício"
// (3 mensagens, a última dele), o grupo "Trabalho de ES" (4) e o espaço "Monitoria de Cálculo" (2), mais a
// mensagem do cenário `google-new-chat`. Desde a G5 (change improve-chat-people, design §9), a DM antiga com
// "Colega Dois" e os participantes de cada espaço. Só nomes inventados.
import { MOCK_ATTACHMENTS } from './gmail-data';
import { MOCK_ACCOUNT } from './google-data';
import type { MockState } from './scenarios';

const MIN_MS = 60 * 1000;
const HOUR_MS = 60 * MIN_MS;
const DAY_MS = 24 * HOUR_MS;

export const SELF_USER = `users/${MOCK_ACCOUNT.sub}`;
export const COLEGA = { name: 'users/200000000000000000001', displayName: 'Colega Fictício' };
export const COLEGA_DOIS = { name: 'users/200000000000000000002', displayName: 'Colega Dois' };
const MONITOR = { name: 'users/200000000000000000003', displayName: 'Monitor Exemplo' };
/** Remetente que não é membro do espaço: o Chat não devolve `displayName`. */
const DESCONHECIDO = { name: 'users/200000000000000000004' };

export type MockSpaceType = 'DIRECT_MESSAGE' | 'GROUP_CHAT' | 'SPACE';

export interface MockChatMessage {
  name: string;
  sender: { name: string; displayName?: string; type: 'HUMAN' };
  text?: string;
  attachment?: {
    name: string;
    contentName: string;
    contentType?: string;
    source?: 'UPLOADED_CONTENT' | 'DRIVE_FILE';
    attachmentDataRef?: { resourceName: string };
    driveDataRef?: { driveFileId: string };
  }[];
  /** Idade em relação ao relógio do mock (mensagens fixas) ou instante absoluto (criadas/cenário). */
  ageMs?: number;
  createdAtMs?: number;
  thread: { name: string };
}

export interface MockSpace {
  name: string;
  spaceType: MockSpaceType;
  displayName: string;
  messages: MockChatMessage[];
  /** Participantes explícitos (DMs de `dm-remota` e de `spaces:setup`, add-chat-search §7.2). */
  members?: MockMember[];
  /** `lastActiveTime` de um espaço sem mensagem. */
  createdAtMs?: number;
}

export const DM_SPACE = 'spaces/dm-colega';
export const GROUP_SPACE = 'spaces/grupo-es';
export const SPACE_SPACE = 'spaces/monitoria-calc';
/** DM antiga (G5): a única mensagem tem 60 dias, fora da janela de 30 dias da primeira busca da G4. */
export const OLD_DM_SPACE = 'spaces/dm-antiga';
/** Membro que não é pessoa: o app ignora (design §6.1 passo 3). */
export const BOT_MEMBER = { name: 'users/300000000000000000001', displayName: 'Bot Exemplo', type: 'BOT' as const };

const self = { name: SELF_USER, displayName: 'Aluno Teste', type: 'HUMAN' as const };
const human = (u: { name: string; displayName?: string }) => ({ ...u, type: 'HUMAN' as const });
const msg = (space: string, id: string, sender: MockChatMessage['sender'], text: string, ageMs: number): MockChatMessage => ({
  name: `${space}/messages/${id}`,
  sender,
  text,
  ageMs,
  thread: { name: `${space}/threads/${id}` },
});

/** Espaços e mensagens fixos (as mensagens criadas pelos testes ficam em `state.google.chatCreated`). */
export function baseSpaces(): MockSpace[] {
  return [
    {
      name: DM_SPACE,
      spaceType: 'DIRECT_MESSAGE',
      displayName: '',
      messages: [
        msg(DM_SPACE, 'dm1', human(COLEGA), 'Oi! Vamos revisar a lista amanhã?', 3 * HOUR_MS),
        msg(DM_SPACE, 'dm2', self, 'Pode ser às 10h.', 3 * HOUR_MS - 10 * MIN_MS),
        msg(DM_SPACE, 'dm3', human(COLEGA), 'Fechado, te vejo na biblioteca.', 2 * HOUR_MS),
      ],
    },
    {
      name: GROUP_SPACE,
      spaceType: 'GROUP_CHAT',
      displayName: 'Trabalho de ES',
      messages: [
        msg(GROUP_SPACE, 'g1', human(COLEGA_DOIS), 'Pessoal, o diagrama está em https://exemplo.org/diagrama', 30 * HOUR_MS),
        msg(GROUP_SPACE, 'g2', human(COLEGA), '<b>oi</b>', 29 * HOUR_MS),
        msg(GROUP_SPACE, 'g3', self, 'Vou revisar hoje à noite.', 28 * HOUR_MS),
        {
          ...msg(GROUP_SPACE, 'g4', human(COLEGA_DOIS), '', 27 * HOUR_MS),
          attachment: [
            { name: `${GROUP_SPACE}/messages/g4/attachments/a1`, contentName: 'rascunho.pdf', contentType: 'application/pdf', source: 'UPLOADED_CONTENT', attachmentDataRef: { resourceName: 'mock-media-g4-pdf' } },
            { name: `${GROUP_SPACE}/messages/g4/attachments/a2`, contentName: 'foto.png', contentType: 'image/png', source: 'UPLOADED_CONTENT', attachmentDataRef: { resourceName: 'mock-media-g4-png' } },
            {
              name: `${GROUP_SPACE}/messages/g4/attachments/a3`,
              contentName: 'planilha.xlsx',
              contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              source: 'DRIVE_FILE',
              driveDataRef: { driveFileId: 'mock-drive-1' },
            },
          ],
        },
      ],
    },
    {
      name: SPACE_SPACE,
      spaceType: 'SPACE',
      displayName: 'Monitoria de Cálculo',
      messages: [
        msg(SPACE_SPACE, 's1', human(MONITOR), 'Monitoria na quinta, sala 204.', 50 * HOUR_MS),
        msg(SPACE_SPACE, 's2', human(DESCONHECIDO), 'Alguém tem a lista 2?', 48 * HOUR_MS),
      ],
    },
    {
      name: OLD_DM_SPACE,
      spaceType: 'DIRECT_MESSAGE',
      displayName: '',
      messages: [msg(OLD_DM_SPACE, 'old1', human(COLEGA_DOIS), 'Mandei o relatório por e-mail.', 60 * DAY_MS)],
    },
  ];
}

/** PNG 1×1 válido de 68 bytes (add-chat-mail-attachments §9.1), também usado na imagem `cid:` do Gmail. */
export const MOCK_PIXEL_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNgAAIAAAUAAen63NgAAAAASUVORK5CYII=';

/** Bytes fixos dos anexos enviados ao Chat das mensagens do mock, por `resourceName` (`media.download`). */
export const MOCK_CHAT_MEDIA: Record<string, Uint8Array> = {
  'mock-media-g4-pdf': MOCK_ATTACHMENTS['anexo-docs-3']!,
  'mock-media-g4-png': new Uint8Array(Buffer.from(MOCK_PIXEL_PNG_BASE64, 'base64')),
};

/** DM que só existe no Google (cenário `google-remote-dm`, add-chat-search §7.2). */
export const REMOTE_DM_SPACE = 'spaces/dm-remota';
export const COLEGA_CONVERSA = { name: 'users/200000000000000000007', displayName: 'Colega Com Conversa' };

/** A DM `dm-remota`, montada de novo a cada chamada; `null` sem o cenário. */
function remoteDmSpace(state: MockState): MockSpace | null {
  if (state.google.remoteDmAt === null) return null;
  return {
    name: REMOTE_DM_SPACE,
    spaceType: 'DIRECT_MESSAGE',
    displayName: '',
    members: [
      { name: SELF_USER, displayName: 'Aluno Teste', type: 'HUMAN' },
      { ...COLEGA_CONVERSA, type: 'HUMAN' },
    ],
    messages: [{ ...msg(REMOTE_DM_SPACE, 'r1', human(COLEGA_CONVERSA), 'Oi, achei você pelo diretório.', 0), ageMs: undefined, createdAtMs: state.google.remoteDmAt }],
  };
}

/** Mensagem do colega do cenário `google-new-chat`. */
export const NEW_CHAT_ID = 'dm-nova';

/** Base das idades: o relógio do mock, ou o instante do reset (o `lastActiveTime` não anda sozinho). */
const clock = (state: MockState) => state.clockNow ?? state.google.chatEpoch;

/** Instante (ms) de uma mensagem. */
export const messageMs = (state: MockState, m: MockChatMessage): number => m.createdAtMs ?? clock(state) - (m.ageMs ?? 0);

/** Espaços no estado atual, com o cenário e as mensagens criadas. */
export function currentSpaces(state: MockState): MockSpace[] {
  const spaces = baseSpaces();
  const dm = spaces[0]!;
  if (state.google.newChatAt !== null) {
    dm.messages.push({ ...msg(DM_SPACE, NEW_CHAT_ID, human(COLEGA), 'Chegou a nota da prova!', 0), ageMs: undefined, createdAtMs: state.google.newChatAt });
  }
  const remote = remoteDmSpace(state);
  if (remote) spaces.push(remote);
  for (const s of state.google.chatSetupSpaces) spaces.push({ ...s, members: [...s.members!], messages: [...s.messages] });
  for (const c of state.google.chatCreated) spaces.find((s) => s.name === c.space)?.messages.push(c.message);
  return spaces.filter((s) => !state.google.chatHidden.has(s.name));
}

/** Membro de `spaces.members.list`. */
export interface MockMember {
  name: string;
  displayName: string;
  type: 'HUMAN' | 'BOT';
}

/**
 * Participantes de um espaço (design §9): as DMs têm o aluno e o colega (a antiga, também um bot); grupos
 * com nome e espaços respondem com o aluno e os remetentes que têm `displayName` (o app não deve chamá-los).
 */
export function spaceMembers(s: MockSpace): MockMember[] {
  if (s.members) return s.members;
  const selfMember: MockMember = { name: SELF_USER, displayName: 'Aluno Teste', type: 'HUMAN' };
  if (s.name === DM_SPACE) return [selfMember, { ...COLEGA, type: 'HUMAN' }];
  if (s.name === OLD_DM_SPACE) return [selfMember, { ...COLEGA_DOIS, type: 'HUMAN' }, { ...BOT_MEMBER }];
  const out = [selfMember];
  for (const m of s.messages) {
    const displayName = m.sender.displayName;
    if (displayName && !out.some((x) => x.name === m.sender.name)) out.push({ name: m.sender.name, displayName, type: 'HUMAN' });
  }
  return out;
}

/** Recurso `Membership` da API. */
export function membershipResource(s: MockSpace, m: MockMember) {
  return { name: `${s.name}/members/${m.name.slice('users/'.length)}`, state: 'JOINED', member: { name: m.name, displayName: m.displayName, type: m.type } };
}

/** Recurso `Message` da API. */
export function messageResource(state: MockState, m: MockChatMessage) {
  return {
    name: m.name,
    sender: m.sender,
    text: m.text ?? '',
    ...(m.attachment ? { attachment: m.attachment } : {}),
    createTime: new Date(messageMs(state, m)).toISOString(),
    thread: m.thread,
  };
}

/** Recurso `Space` da API, com `lastActiveTime` = a mensagem mais nova. */
export function spaceResource(state: MockState, s: MockSpace) {
  const last = s.messages.length > 0 ? Math.max(...s.messages.map((m) => messageMs(state, m))) : (s.createdAtMs ?? clock(state));
  return { name: s.name, spaceType: s.spaceType, displayName: s.displayName, lastActiveTime: new Date(last).toISOString() };
}

/**
 * `spaces.messages.list` com `filter=createTime > "RFC3339"`, `orderBy=createTime asc|desc`, `pageSize` e
 * paginação por offset em `pageToken`.
 */
export function listMessages(
  state: MockState,
  s: MockSpace,
  q: { filter?: string; orderBy?: string; pageSize?: number; pageToken?: string },
): { messages?: ReturnType<typeof messageResource>[]; nextPageToken?: string } | null {
  let after = -Infinity;
  if (q.filter) {
    const m = /^createTime\s*>\s*"([^"]+)"$/.exec(q.filter.trim());
    if (!m || Number.isNaN(Date.parse(m[1]!))) return null;
    after = Date.parse(m[1]!);
  }
  const desc = (q.orderBy ?? 'createTime asc').trim().toLowerCase() === 'createtime desc';
  // google-chat-empty (G5): a DM do colega devolve lista vazia.
  const source = state.google.chatEmpty && s.name === DM_SPACE ? [] : s.messages;
  const all = source
    .filter((m) => messageMs(state, m) > after)
    .sort((a, b) => (desc ? messageMs(state, b) - messageMs(state, a) : messageMs(state, a) - messageMs(state, b)));
  const offset = Number(q.pageToken ?? '0') || 0;
  const size = Math.min(Math.max(q.pageSize ?? 25, 1), 1000);
  const page = all.slice(offset, offset + size).map((m) => messageResource(state, m));
  const out: { messages?: ReturnType<typeof messageResource>[]; nextPageToken?: string } = page.length > 0 ? { messages: page } : {};
  if (offset + size < all.length) out.nextPageToken = String(offset + size);
  return out;
}
