import { ShieldAlert } from 'lucide-react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { useGoogleStatus, useSession, useSyncStatus } from '@/lib/queries';

const SOURCE_LABEL = { moodle: 'Moodle', guri: 'GURI' } as const;

function Banner({
  children,
  action,
  kind,
}: {
  children: React.ReactNode;
  action?: React.ReactNode;
  kind: string;
}) {
  return (
    <div
      role="alert"
      data-shell-banner={kind}
      className="mx-4 mt-3 flex flex-wrap items-center gap-3 rounded-[14px] bg-[var(--surface)] px-4 py-2.5 text-[14px] text-[var(--text)] shadow-xs lg:mx-8"
    >
      <span className="flex min-w-0 flex-1 items-center gap-2">{children}</span>
      {action}
    </div>
  );
}

/** Avisos persistentes no topo do shell (design.md §8.4). */
export function ShellBanners() {
  const navigate = useNavigate();
  const { data: session } = useSession();
  const { data: sync } = useSyncStatus();
  const { data: google } = useGoogleStatus();
  // O status da sincronização é o mais recente (refaz a cada 60 s, ou 1 s durante uma execução);
  // a sessão só vale enquanto ele ainda não chegou. Assim o aviso some quando a pausa termina.
  const problem = sync?.authProblem ?? session?.authProblem ?? { moodle: null, guri: null };

  return (
    <>
      {(['moodle', 'guri'] as const).map((source) => {
        const code = problem[source];
        if (code !== 'session_expired' && code !== 'invalid_credentials') return null;
        return (
          <Banner
            key={source}
            kind={`${code === 'session_expired' ? 'expired' : 'invalid'}-${source}`}
            action={
              <Button size="sm" onClick={() => void navigate('/login?reauth=1')}>
                Entrar de novo
              </Button>
            }
          >
            <ShieldAlert className="size-4 shrink-0 text-danger" aria-hidden />
            {code === 'session_expired'
              ? `Sua sessão do ${SOURCE_LABEL[source]} expirou. Entre de novo para voltar a sincronizar.`
              : `O ${SOURCE_LABEL[source]} recusou a senha. Entre de novo.`}
          </Banner>
        );
      })}
      {problem.guri === 'captcha_required' ? (
        <Banner
          kind="captcha-guri"
          action={
            <Button size="sm" onClick={() => void navigate('/login?reauth=1')}>
              Entrar de novo
            </Button>
          }
        >
          <ShieldAlert className="size-4 shrink-0 text-warning" aria-hidden />
          O GURI pediu captcha. Entre uma vez em guri.unipampa.edu.br pelo navegador e depois entre de novo aqui.
        </Banner>
      ) : null}
      {google?.problem === 'reconnect_required' ? (
        <Banner
          kind="google-reconnect"
          action={
            <Button size="sm" onClick={() => void navigate('/app/configuracoes')}>
              Abrir Configurações
            </Button>
          }
        >
          <ShieldAlert className="size-4 shrink-0 text-danger" aria-hidden />
          Sua conta Google desconectou. Conecte de novo em Configurações.
        </Banner>
      ) : null}
    </>
  );
}
