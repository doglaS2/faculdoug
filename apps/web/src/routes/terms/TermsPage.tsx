import { TERMS_VERSION } from '@faculdoug/core';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { DeleteAccountDialog } from '@/components/app/DeleteAccountDialog';
import { TermsText } from '@/components/app/TermsText';
import { acceptTerms, logout } from '@/lib/api';
import { queryKeys, useSession } from '@/lib/queries';
import { forgetThisDevice } from '@/lib/push';

/**
 * `/termos` (design §12.2 da change add-multi-user-sessions), fora do `RequireSession`: o texto dos termos para
 * qualquer visitante; com a conta em termos desatualizados, também aceitar ou recusar e apagar os dados.
 */
export default function TermsPage() {
  const { data: session, isPending } = useSession();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [checked, setChecked] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const pending = session?.authenticated === true && session.termsAccepted === false;

  const accept = async () => {
    setBusy(true);
    setFailed(null);
    try {
      await acceptTerms(TERMS_VERSION);
      await queryClient.invalidateQueries({ queryKey: queryKeys.session });
      await navigate('/app', { replace: true });
    } catch {
      setFailed('Não consegui registrar o aceite. Tente de novo.');
      setBusy(false);
    }
  };

  const decline = async () => {
    setBusy(true);
    setFailed(null);
    try {
      await forgetThisDevice();
      await logout();
      queryClient.clear();
      await navigate('/login', { replace: true });
    } catch {
      setFailed('Não consegui apagar os dados. Tente de novo.');
      setBusy(false);
      setConfirm(false);
    }
  };

  return (
    <main className="min-h-svh bg-bg px-4 py-10 text-text">
      <section data-terms-page className="glass-surface mx-auto max-w-[720px] space-y-5 rounded-[14px] p-6 sm:p-8">
        <h1 className="text-[22px] font-semibold tracking-[-0.015em]">Termos de uso do faculdoug</h1>
        <div className="space-y-3">
          <TermsText />
        </div>
        {isPending ? null : pending ? (
          <div className="space-y-4 border-t pt-5" style={{ borderColor: 'var(--border)' }}>
            <label className="flex items-center gap-2.5 text-[14px]">
              <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
              Li e aceito os termos de uso
            </label>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                data-terms-page-accept
                disabled={!checked || busy}
                onClick={() => void accept()}
                className="focus-ring min-h-[44px] sm:h-10 sm:min-h-0 rounded-[10px] px-4 text-[14px] font-semibold transition-opacity hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
              >
                Aceitar e continuar
              </button>
              <button
                type="button"
                data-terms-decline
                disabled={busy}
                onClick={() => setConfirm(true)}
                className="focus-ring min-h-[44px] sm:h-10 sm:min-h-0 rounded-[10px] px-4 text-[14px] font-medium transition-opacity hover:opacity-85"
                style={{ backgroundColor: 'var(--surface-2)', color: 'var(--danger)' }}
              >
                Recusar e apagar meus dados
              </button>
            </div>
            {failed !== null ? (
              <p role="alert" className="text-[13px]" style={{ color: 'var(--danger)' }}>
                {failed}
              </p>
            ) : null}
          </div>
        ) : (
          <Link to="/" className="focus-ring inline-block text-[14px] font-medium underline underline-offset-2">
            Voltar
          </Link>
        )}
      </section>
      <DeleteAccountDialog open={confirm} onOpenChange={setConfirm} busy={busy} onConfirm={() => void decline()} />
    </main>
  );
}
