import { useQueryClient } from '@tanstack/react-query';
import { LogOut } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { HourTargetsSettings, LinksSettings } from '@/components/app/GuriSettings';
import { ThemeToggle } from '@/components/app/ThemeToggle';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { logout } from '@/lib/api';
import { shortDateTime } from '@/lib/format';
import { useSession, useSyncStatus } from '@/lib/queries';

function Section({ title, children, id }: { title: string; children: React.ReactNode; id: string }) {
  return (
    <section aria-labelledby={id} data-settings-section={id} className="rounded-card border border-border bg-surface p-5">
      <h2 id={id} className="mb-4 text-lg font-semibold text-text">
        {title}
      </h2>
      {children}
    </section>
  );
}

const when = (iso: string | null | undefined) => (iso ? shortDateTime(new Date(iso)) : '—');

/** Configurações: tema, conta, sincronização e, a partir da Fase 2, Vínculos e Metas de horas (design.md §8.5). */
export default function SettingsPage() {
  const { data: session } = useSession();
  const { data: sync } = useSyncStatus();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const signOut = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await logout();
      queryClient.clear();
      await navigate('/login', { replace: true });
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };

  const last = sync?.lastRun.moodle;
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <Section title="Tema" id="tema">
        <ThemeToggle className="max-w-sm" />
      </Section>

      <Section title="Conta" id="conta">
        <dl className="mb-4">
          <dt className="text-xs text-text-muted">Matrícula</dt>
          <dd className="text-sm text-text tabular-nums" data-username>
            {session?.username ?? '—'}
          </dd>
        </dl>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="outline" data-sign-out>
              <LogOut className="size-4" aria-hidden />
              Sair e apagar dados
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Sair e apagar dados?</AlertDialogTitle>
              <AlertDialogDescription>
                A senha sai do chaveiro e todos os dados sincronizados deste computador são apagados. Para voltar, você
                entra de novo com a matrícula e a senha.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction data-confirm-sign-out disabled={busy} onClick={() => void signOut()}>
                Sair e apagar
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        {failed ? (
          <p role="alert" className="mt-3 text-sm text-danger">
            Não consegui apagar os dados. Tente de novo.
          </p>
        ) : null}
      </Section>

      <Section title="Sincronização" id="sincronizacao">
        <dl className="grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-xs text-text-muted">Última execução</dt>
            <dd className="text-sm text-text" data-last-sync>
              {last ? `${when(last.finishedAt ?? last.startedAt)}${last.ok === false ? ' · com erro' : ''}` : 'Ainda não sincronizado'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-text-muted">Próxima execução</dt>
            <dd className="text-sm text-text" data-next-sync>
              {sync?.running ? 'Sincronizando agora…' : when(sync?.nextRunAt)}
            </dd>
          </div>
        </dl>
      </Section>

      <Section title="Vínculos GURI↔Moodle" id="vinculos">
        <LinksSettings />
      </Section>

      <Section title="Metas de horas" id="metas">
        <HourTargetsSettings />
      </Section>
    </div>
  );
}
