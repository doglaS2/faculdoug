import { formatTz } from '@faculdoug/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LogOut, Trash2 } from 'lucide-react';
import { useCallback, useState, type FormEvent } from 'react';
import { HtmlAlertAction, HtmlAlertCancel, HtmlAlertDescription, HtmlAlertDialog, HtmlAlertTitle } from '@/components/app/HtmlDialog';
import {
  adminLogin,
  adminLogout,
  deleteAdminGoogleClient,
  deleteStudentAsAdmin,
  getAdminGoogleClient,
  getAdminSession,
  listStudents,
  putAdminGoogleClient,
  type AdminStudent,
} from '@/lib/admin-api';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { ServerSection } from './ServerSection';

// Área do administrador (design §9 e §12.4 da change add-multi-user-sessions), fora de /app e sem o shell do aluno:
// login com senha e TOTP, lista de alunos sem nenhum dado deles, exclusão, estado do servidor e cliente Google.

const adminKeys = {
  session: ['admin', 'session'] as const,
  students: ['admin', 'students'] as const,
  google: ['admin', 'google'] as const,
};

type Wrap = <T>(fn: () => Promise<T>) => () => Promise<T>;

/** Envolve as leituras do admin: um 401 (sessão de 8 h vencida) volta ao formulário de login. */
function useAdminWrap(): Wrap {
  const queryClient = useQueryClient();
  return useCallback(
    <T,>(fn: () => Promise<T>) =>
      async () => {
        try {
          return await fn();
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) void queryClient.invalidateQueries({ queryKey: adminKeys.session });
          throw err;
        }
      },
    [queryClient],
  );
}

const day = (iso: string) => formatTz(Date.parse(iso), 'dd/MM/yyyy');

const LOAD_ERROR = 'Não consegui carregar. Recarregue a página.';

const SECTION = 'glass-surface space-y-5 rounded-[14px] p-6';
const H2 = 'text-[18px] font-semibold tracking-[-0.015em]';
const BTN = 'focus-ring inline-flex min-h-[44px] sm:h-10 sm:min-h-0 items-center justify-center gap-2 rounded-[10px] px-4 text-[14px] font-medium transition-opacity hover:opacity-85 disabled:opacity-50';
const INPUT = 'focus-ring block h-10 w-full rounded-[10px] px-3 text-[16px] sm:text-[14px]';
const FIELD = { backgroundColor: 'var(--surface-2)', color: 'var(--text)' };
const PRIMARY = { backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' };
const SECONDARY = { backgroundColor: 'var(--surface-2)', color: 'var(--text)' };

function LoginForm() {
  const queryClient = useQueryClient();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await adminLogin(username.trim(), password, code.trim());
      await queryClient.invalidateQueries({ queryKey: ['admin'] });
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 429
          ? 'Muitas tentativas. Espere 15 minutos e tente de novo.'
          : 'Usuário, senha ou código incorretos.',
      );
      setPassword('');
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form data-admin-login onSubmit={(e) => void submit(e)} className={`${SECTION} mx-auto w-full max-w-[420px]`}>
      <h1 className={H2}>Administração do faculdoug</h1>
      <label className="block space-y-1.5 text-[13px] font-medium">
        <span>Usuário</span>
        <input data-admin-username autoComplete="username" required value={username} onChange={(e) => setUsername(e.target.value)} className={INPUT} style={FIELD} />
      </label>
      <label className="block space-y-1.5 text-[13px] font-medium">
        <span>Senha</span>
        <input
          data-admin-password
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={INPUT}
          style={FIELD}
        />
      </label>
      <label className="block space-y-1.5 text-[13px] font-medium">
        <span>Código</span>
        <input
          data-admin-code
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          className={INPUT}
          style={FIELD}
        />
      </label>
      <button type="submit" data-admin-submit disabled={busy} className={`${BTN} w-full font-semibold`} style={PRIMARY}>
        Entrar
      </button>
      {error !== null ? (
        <p role="alert" data-admin-error className="text-[13px]" style={{ color: 'var(--danger)' }}>
          {error}
        </p>
      ) : null}
    </form>
  );
}

function StudentsSection({ wrap }: { wrap: Wrap }) {
  const queryClient = useQueryClient();
  const { data: students, isError } = useQuery({ queryKey: adminKeys.students, queryFn: wrap(listStudents) });
  const [target, setTarget] = useState<AdminStudent | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const remove = async () => {
    if (target === null) return;
    setBusy(true);
    setFailed(false);
    try {
      await deleteStudentAsAdmin(target.id);
      setTarget(null);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
      await queryClient.invalidateQueries({ queryKey: adminKeys.students });
    }
  };

  return (
    <section aria-labelledby="sec-admin-students" className={SECTION}>
      <h2 id="sec-admin-students" className={H2}>
        Alunos
      </h2>
      {isError ? (
        <p role="alert" className="text-[13px]" style={{ color: 'var(--danger)' }}>
          {LOAD_ERROR}
        </p>
      ) : null}
      <div className="overflow-x-auto">
        <table data-admin-students className="w-full text-left text-[14px]">
          <thead style={{ color: 'var(--text-muted)' }}>
            <tr className="text-[12px]">
              <th className="py-2 pr-4 font-medium">Matrícula</th>
              <th className="py-2 pr-4 font-medium">Cadastro</th>
              <th className="py-2 pr-4 font-medium">Último acesso</th>
              <th className="py-2" />
            </tr>
          </thead>
          <tbody>
            {(students ?? []).map((s) => (
              <tr key={s.id} data-admin-student className="border-t" style={{ borderColor: 'var(--border)' }}>
                <td className="py-2.5 pr-4 font-semibold tabular-nums">{s.matricula}</td>
                <td className="py-2.5 pr-4 tabular-nums">{day(s.createdAt)}</td>
                <td className="py-2.5 pr-4 tabular-nums">{day(s.lastSeenAt)}</td>
                <td className="py-2.5 text-right">
                  <button
                    type="button"
                    data-admin-delete
                    onClick={() => {
                      setTyped('');
                      setFailed(false);
                      setTarget(s);
                    }}
                    className={cn(BTN, 'px-3 text-[13px] sm:h-9')}
                    style={{ ...SECONDARY, color: 'var(--danger)' }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Excluir
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <HtmlAlertDialog
        open={target !== null}
        onOpenChange={(open) => {
          if (!open) setTarget(null);
        }}
        backdropClassName="modal-backdrop open fixed inset-0 z-50 flex items-center justify-center p-4"
        backdropStyle={{ background: 'var(--scrim)', backdropFilter: 'blur(8px)' }}
        panelClassName="modal-panel glass-surface relative w-full max-w-[420px] space-y-5 rounded-[14px] p-6"
      >
        <div className="space-y-1">
          <HtmlAlertTitle className="text-[16px] font-semibold">Excluir a conta {target?.matricula}?</HtmlAlertTitle>
          <HtmlAlertDescription className="text-[13px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            Isso apaga a conta e todos os dados do aluno no faculdoug. Digite a matrícula para confirmar.
          </HtmlAlertDescription>
        </div>
        <input
          data-admin-delete-confirm-input
          inputMode="numeric"
          aria-label="Matrícula"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          className={INPUT}
          style={FIELD}
        />
        {failed ? (
          <p role="alert" className="text-[13px]" style={{ color: 'var(--danger)' }}>
            Não consegui excluir a conta. Tente de novo.
          </p>
        ) : null}
        <div className="flex flex-wrap items-center justify-end gap-2.5">
          <HtmlAlertCancel className={BTN} style={SECONDARY}>
            Cancelar
          </HtmlAlertCancel>
          <HtmlAlertAction
            data-admin-delete-confirm
            disabled={busy || target === null || typed.trim() !== target.matricula}
            onClick={(e) => {
              e.preventDefault();
              void remove();
            }}
            className={`${BTN} font-semibold`}
            style={{ backgroundColor: 'var(--danger)', color: 'var(--primary-fg)' }}
          >
            Excluir conta
          </HtmlAlertAction>
        </div>
      </HtmlAlertDialog>
    </section>
  );
}

function GoogleClientSection({ wrap }: { wrap: Wrap }) {
  const queryClient = useQueryClient();
  const { data, isError } = useQuery({ queryKey: adminKeys.google, queryFn: wrap(getAdminGoogleClient) });
  const [json, setJson] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setJson('');
    } catch (err) {
      setError(err instanceof ApiError && err.status === 400 ? 'JSON do cliente Web inválido.' : 'Não deu certo. Tente de novo.');
    } finally {
      setBusy(false);
      await queryClient.invalidateQueries({ queryKey: adminKeys.google });
    }
  };

  return (
    <section aria-labelledby="sec-admin-google" className={SECTION}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="sec-admin-google" className={H2}>
          Google
        </h2>
        <span data-admin-google-state className="rounded-[999px] px-2.5 py-1 text-[12px] font-medium" style={SECONDARY}>
          {data?.client ?? '…'}
        </span>
      </div>
      <label className="block space-y-1.5 text-[13px] font-medium">
        <span>JSON do cliente OAuth Web</span>
        <textarea
          data-admin-google-json
          rows={6}
          spellCheck={false}
          value={json}
          onChange={(e) => setJson(e.target.value)}
          className="focus-ring block w-full rounded-[10px] p-3 font-mono text-[13px]"
          style={FIELD}
        />
      </label>
      <div className="flex flex-wrap gap-2.5">
        <button type="button" data-admin-google-save disabled={busy || json.trim() === ''} onClick={() => void run(() => putAdminGoogleClient(json))} className={`${BTN} font-semibold`} style={PRIMARY}>
          Enviar
        </button>
        <button type="button" data-admin-google-remove disabled={busy} onClick={() => void run(deleteAdminGoogleClient)} className={BTN} style={SECONDARY}>
          Remover
        </button>
      </div>
      {error !== null || isError ? (
        <p role="alert" className="text-[13px]" style={{ color: 'var(--danger)' }}>
          {error ?? LOAD_ERROR}
        </p>
      ) : null}
    </section>
  );
}

export default function AdminPage() {
  const queryClient = useQueryClient();
  const wrap = useAdminWrap();
  const { data: session, isPending } = useQuery({ queryKey: adminKeys.session, queryFn: getAdminSession });

  const signOut = async () => {
    await adminLogout().catch(() => undefined);
    // Notifica a página montada (volta ao formulário) e descarta o que as seções leram.
    queryClient.setQueryData(adminKeys.session, { authenticated: false });
    for (const key of [adminKeys.students, adminKeys.google, ['admin', 'server-status'], ['admin', 'alerts']]) queryClient.removeQueries({ queryKey: key });
  };

  return (
    <main data-admin-page className="min-h-svh bg-bg px-4 py-8 text-text lg:px-8">
      {isPending ? (
        <div aria-busy="true" />
      ) : !session?.authenticated ? (
        <LoginForm />
      ) : (
        <div className="mx-auto w-full max-w-[980px] space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-[22px] font-semibold tracking-[-0.015em]">Administração</h1>
            <button type="button" data-admin-logout onClick={() => void signOut()} className={BTN} style={SECONDARY}>
              <LogOut className="h-4 w-4" />
              Sair
            </button>
          </div>
          <StudentsSection wrap={wrap} />
          <ServerSection wrap={wrap} />
          <GoogleClientSection wrap={wrap} />
        </div>
      )}
    </main>
  );
}
