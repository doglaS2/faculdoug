// Presença do app aberto e visível (design §8.6 da change add-push-notifications): só o horário do último sinal, em
// memória, por aluno. Reinício zera.
export class PushPresence {
  private readonly last = new Map<string, number>();

  touch(userId: string, now: number): void {
    this.last.set(userId, now);
  }

  at(userId: string): number | null {
    return this.last.get(userId) ?? null;
  }

  forget(userId: string): void {
    this.last.delete(userId);
  }
}
