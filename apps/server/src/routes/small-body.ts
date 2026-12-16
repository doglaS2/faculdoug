// Corpo JSON pequeno (preferências, inscrição, teste de push e renovação): acima de 4 KiB, 413 antes de ler o corpo.
import { bodyLimit } from 'hono/body-limit';

export const SMALL_BODY_BYTES = 4096;

export const smallBody = () => bodyLimit({ maxSize: SMALL_BODY_BYTES, onError: (c) => c.json({ error: 'payload_too_large' }, 413) });
