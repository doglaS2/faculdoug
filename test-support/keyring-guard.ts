// Rede de segurança: nenhum teste de unidade pode tocar o chaveiro real do sistema. Sem isto, um teste que
// esquecesse de injetar a fábrica de entradas leria ou apagaria as credenciais reais do usuário
// (`faculdoug`/`unipampa`, `google-client`, `google-token`). Toda operação falha, e o app cai para memória.
import { vi } from 'vitest';

vi.mock('@napi-rs/keyring', () => ({
  Entry: class {
    constructor() {
      throw new Error('real keyring is blocked in unit tests');
    }
  },
}));
