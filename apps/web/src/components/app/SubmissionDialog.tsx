import type { AssignmentStatus, SubmissionFormResponse } from '@faculdoug/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleAlert, CircleCheck, ExternalLink, FileUp, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, getSubmissionForm, getSubmitForGradingForm, login, submitAssignment, submitForGrading } from '@/lib/api';
import { loginErrorMessage } from '@/lib/login-error';
import { queryKeys, useSession } from '@/lib/queries';
import { acceptedLabel, choiceError, errorMessage, formatBytes, replaceWarning, uploadLimit } from '@/lib/submission';
import { safeHttpUrl } from '@/lib/url';

type Step = 'escolher' | 'revisar' | 'enviar' | 'avaliacao';

/** Declaração exigida sem texto legível: o passo bloqueia em vez de inventar um rótulo. */
const STATEMENT_UNREADABLE = 'O Moodle exige uma declaração, mas não consegui ler o texto dela. Envie pela página da tarefa.';

export interface SubmissionTarget {
  cmid: number;
  taskName: string;
  courseName: string;
  dueText: string | null;
  moodleUrl: string | null;
}

const STEP_TITLE: Record<Step, string> = {
  escolher: 'Escolher arquivo',
  revisar: 'Revisar',
  enviar: 'Enviar',
  avaliacao: 'Enviar para avaliação',
};

function MoodleLink({ url }: { url: string | null }) {
  const href = safeHttpUrl(url);
  if (!href) return null;
  return (
    <Button asChild variant="outline">
      <a href={href} target="_blank" rel="noopener noreferrer" data-submission-moodle-link>
        Abrir no Moodle
        <ExternalLink className="size-4" aria-hidden />
      </a>
    </Button>
  );
}

function Row({ label, value, attr }: { label: string; value: string; attr?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-text-muted">{label}</dt>
      <dd className="text-sm break-words text-text" {...(attr ? { [attr]: '' } : {})}>
        {value}
      </dd>
    </div>
  );
}

function ErrorBox({ message }: { message: string }) {
  return (
    <p role="alert" data-submission-error className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 p-3 text-sm text-text">
      <CircleAlert className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
      {message}
    </p>
  );
}

function Notice({ children, attr }: { children: string; attr: string }) {
  return (
    <p {...{ [attr]: '' }} className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-text">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
      {children}
    </p>
  );
}

function Statement({ id, text, checked, onChange }: { id: string; text: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-border bg-surface-2 p-3">
      <input
        id={id}
        type="checkbox"
        data-submission-statement
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-4 shrink-0 accent-brand-accent"
      />
      <label htmlFor={id} className="text-sm text-text" data-submission-statement-text>
        {text}
      </label>
    </div>
  );
}

function StatusResult({ status }: { status: AssignmentStatus }) {
  return (
    <div data-submission-result className="flex flex-col gap-3 rounded-lg border border-border bg-surface-2 p-3">
      <p className="flex items-center gap-2 text-sm font-semibold text-text">
        <CircleCheck className="size-4 text-success" aria-hidden />
        Status lido do Moodle
      </p>
      <dl className="grid gap-2">
        <Row label="Status do envio" value={status.submissionStatus ?? '—'} attr="data-submission-result-status" />
        <Row label="Arquivos" value={status.files.length > 0 ? status.files.join(', ') : '—'} attr="data-submission-result-files" />
      </dl>
    </div>
  );
}

/** Dialog de entrega em 4 passos (design.md §12). Só o botão de cada passo escreve no Moodle. */
export function SubmissionDialog({ target, onClose }: { target: SubmissionTarget; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { data: session } = useSession();
  const formQuery = useQuery({
    queryKey: ['submission-form', target.cmid],
    queryFn: () => getSubmissionForm(target.cmid),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const [step, setStep] = useState<Step>('escolher');
  const [file, setFile] = useState<File | null>(null);
  const [choiceErr, setChoiceErr] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reauth, setReauth] = useState<null | (() => Promise<void>)>(null);
  const [reauthPassword, setReauthPassword] = useState('');
  const [reauthError, setReauthError] = useState<string | null>(null);
  const [reauthBusy, setReauthBusy] = useState(false);
  const [status, setStatus] = useState<AssignmentStatus | null>(null);
  const [needsGrading, setNeedsGrading] = useState(false);
  const [gradingAccepted, setGradingAccepted] = useState(false);
  // Passo 6 de §12 (só GETs): a declaração do formulário de confirmação, lida ao abrir o passo 4.
  const gradingQuery = useQuery({
    queryKey: ['submit-for-grading-form', target.cmid],
    queryFn: () => getSubmitForGradingForm(target.cmid),
    enabled: step === 'avaliacao',
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const grading = gradingQuery.data;
  // Declaração exigida sem texto legível: não há o que mostrar, então o passo fica bloqueado.
  const gradingUnreadable = grading?.requiresStatement === true && grading.statementText === null;
  const [graded, setGraded] = useState<AssignmentStatus | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const ids = useId();
  const form = formQuery.data;

  // As telas só recarregam ao fechar: recarregar antes desmontaria o card "Vence primeiro" (e o
  // dialog junto) quando a tarefa entregue deixa de ser o próximo prazo.
  const changed = useRef(false);
  const refreshData = () => {
    changed.current = true;
  };
  const close = () => {
    if (changed.current) {
      for (const key of [['course'], ['dashboard'], ['courses'], ['calendar']]) void queryClient.invalidateQueries({ queryKey: key });
    }
    onClose();
  };

  const choose = (f: File | undefined, current: SubmissionFormResponse) => {
    if (!f) return;
    setFile(f);
    setChoiceErr(choiceError(current, f));
  };

  /** `session_expired` abre o re-login; devolve `true` quando tratou o erro. */
  const askReauth = (err: unknown, retry: () => Promise<void>) => {
    if (err instanceof ApiError && err.code === 'session_expired') {
      setReauth(() => retry);
      setReauthPassword('');
      setReauthError(null);
      return true;
    }
    return false;
  };

  const handledError = useRef<unknown>(null);
  const { error: formError, refetch: refetchForm } = formQuery;
  const { error: gradingError, refetch: refetchGrading } = gradingQuery;
  useEffect(() => {
    if (reauth === null && formError !== handledError.current && formError instanceof ApiError && formError.code === 'session_expired') {
      handledError.current = formError;
      askReauth(formError, async () => {
        await refetchForm();
      });
    }
  }, [formError, refetchForm, reauth]);
  useEffect(() => {
    if (reauth === null && gradingError !== handledError.current && gradingError instanceof ApiError && gradingError.code === 'session_expired') {
      handledError.current = gradingError;
      askReauth(gradingError, async () => {
        await refetchGrading();
      });
    }
  }, [gradingError, refetchGrading, reauth]);

  const submitReauth = async () => {
    if (!reauth || !session?.username) return;
    setReauthBusy(true);
    setReauthError(null);
    try {
      const created = await login(session.username, reauthPassword);
      if (created.sources.moodle !== 'ok') {
        setReauthError('O Moodle não respondeu. Tente de novo em alguns minutos.');
        return;
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.session });
      await queryClient.invalidateQueries({ queryKey: queryKeys.syncStatus });
      const retry = reauth;
      setReauth(null);
      setReauthPassword('');
      await retry();
    } catch (err) {
      setReauthError(loginErrorMessage(err));
    } finally {
      setReauthBusy(false);
    }
  };

  const send = async (current: SubmissionFormResponse) => {
    if (!file) return;
    setStep('enviar');
    setBusy(true);
    setError(null);
    setProgress(0);
    try {
      const res = await submitAssignment(target.cmid, file, { acceptStatement: current.statementOnSave && accepted, onProgress: setProgress });
      setStatus(res.status);
      refreshData();
      // O botão de envio para avaliação só aparece depois que há rascunho: relê o formulário.
      const after = await getSubmissionForm(target.cmid).catch(() => null);
      setNeedsGrading(!res.status.submitted && after?.requiresSubmitForGrading === true);
    } catch (err) {
      if (askReauth(err, () => send(current))) {
        setStep('revisar');
        return;
      }
      setError(err instanceof ApiError ? errorMessage(err.code, err.step) : errorMessage(null, null));
    } finally {
      setBusy(false);
    }
  };

  const sendForGrading = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await submitForGrading(target.cmid, grading?.requiresStatement === true && gradingAccepted);
      setGraded(res.status);
      refreshData();
    } catch (err) {
      if (askReauth(err, sendForGrading)) return;
      setError(err instanceof ApiError ? errorMessage(err.code, err.step) : errorMessage(null, null));
    } finally {
      setBusy(false);
    }
  };

  const onDrop = (e: DragEvent<HTMLDivElement>, current: SubmissionFormResponse) => {
    e.preventDefault();
    setDragging(false);
    choose(e.dataTransfer.files[0], current);
  };

  let body: ReactNode;
  let footer: ReactNode = null;
  if (reauth !== null) {
    body = (
      <div data-submission-reauth className="flex flex-col gap-3">
        <p className="text-sm text-text">Entre de novo para continuar. O arquivo que você escolheu continua aqui.</p>
        <dl className="grid gap-3">
          <Row label="Matrícula" value={session?.username ?? '—'} attr="data-submission-reauth-username" />
        </dl>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${ids}-reauth`} className="text-xs text-text-muted">
            Senha
          </label>
          <Input
            id={`${ids}-reauth`}
            type="password"
            autoComplete="current-password"
            data-submission-reauth-password
            value={reauthPassword}
            onChange={(e) => setReauthPassword(e.target.value)}
          />
        </div>
        {reauthError ? <ErrorBox message={reauthError} /> : null}
      </div>
    );
    footer = (
      <>
        <Button variant="outline" disabled={reauthBusy} onClick={close}>
          Cancelar
        </Button>
        <Button data-submission-reauth-submit disabled={reauthBusy || !reauthPassword} onClick={() => void submitReauth()}>
          {reauthBusy ? 'Entrando…' : 'Entrar e continuar'}
        </Button>
      </>
    );
  } else if (formQuery.isPending) {
    body = <p className="text-sm text-text-muted">Lendo o formulário da tarefa no Moodle…</p>;
  } else if (formQuery.isError || !form) {
    body = <ErrorBox message="Não consegui ler o formulário de entrega no Moodle." />;
    footer = <MoodleLink url={target.moodleUrl} />;
  } else if (!form.supported) {
    body = (
      <p data-submission-unsupported className="text-sm text-text">
        Esta tarefa não aceita entrega de arquivo pelo faculdoug. Entregue pela página da tarefa no Moodle.
      </p>
    );
    footer = <MoodleLink url={target.moodleUrl} />;
  } else if (step === 'escolher') {
    body = (
      <div className="flex flex-col gap-3">
        <div
          data-submission-dropzone
          data-dragging={dragging || undefined}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => onDrop(e, form)}
          className="flex flex-col items-center gap-3 rounded-card border-2 border-dashed border-border bg-surface-2 p-6 text-center data-[dragging]:border-brand-accent"
        >
          <FileUp className="size-8 text-text-muted" aria-hidden />
          <p className="text-sm text-text">Arraste o arquivo para cá ou</p>
          <Button type="button" variant="outline" onClick={() => inputRef.current?.click()}>
            Selecionar arquivo
          </Button>
          <input
            ref={inputRef}
            id={`${ids}-file`}
            type="file"
            data-submission-input
            aria-label="Arquivo da entrega"
            className="sr-only"
            accept={form.acceptedTypes.length > 0 ? form.acceptedTypes.join(',') : undefined}
            onChange={(e) => choose(e.target.files?.[0], form)}
          />
        </div>
        <dl className="grid grid-cols-2 gap-3">
          <Row label="Tipos aceitos" value={acceptedLabel(form.acceptedTypes)} attr="data-submission-types" />
          <Row label="Tamanho máximo" value={formatBytes(uploadLimit(form.maxBytes))} attr="data-submission-max" />
        </dl>
        {file ? (
          <p className="break-all text-sm text-text" data-submission-chosen>
            {file.name} · {formatBytes(file.size)}
          </p>
        ) : null}
        {choiceErr ? <ErrorBox message={choiceErr} /> : null}
      </div>
    );
    footer = (
      <>
        <Button variant="outline" onClick={close}>
          Cancelar
        </Button>
        <Button data-submission-next disabled={!file || choiceErr !== null} onClick={() => setStep('revisar')}>
          Continuar
        </Button>
      </>
    );
  } else if (step === 'revisar' && file) {
    const warning = replaceWarning(form, file.name);
    body = (
      <div className="flex flex-col gap-3">
        <dl className="grid gap-3 sm:grid-cols-2">
          <Row label="Cadeira" value={target.courseName} />
          <Row label="Tarefa" value={target.taskName} />
          <Row label="Prazo" value={target.dueText ?? '—'} />
          <Row label="Arquivo" value={`${file.name} · ${formatBytes(file.size)}`} attr="data-submission-review-file" />
        </dl>
        {warning ? <Notice attr="data-submission-replace">{warning}</Notice> : null}
        {form.statementOnSave ? (
          <>
            {form.statementText === null ? (
              <ErrorBox message={STATEMENT_UNREADABLE} />
            ) : (
              <Statement id={`${ids}-st`} text={form.statementText} checked={accepted} onChange={setAccepted} />
            )}
            <Notice attr="data-submission-counts">Este envio já conta como entregue.</Notice>
          </>
        ) : null}
      </div>
    );
    footer = (
      <>
        <Button variant="outline" onClick={() => setStep('escolher')}>
          Voltar
        </Button>
        <Button
          data-submission-send
          disabled={form.statementOnSave && (form.statementText === null || !accepted)}
          onClick={() => void send(form)}
        >
          Enviar
        </Button>
      </>
    );
  } else if (step === 'enviar') {
    body = (
      <div className="flex flex-col gap-3">
        {busy ? (
          <div data-submission-progress className="flex flex-col gap-2">
            <p className="text-sm text-text">{progress < 1 ? 'Enviando o arquivo…' : 'Salvando no Moodle e conferindo o status…'}</p>
            <Progress value={Math.round(progress * 100)} aria-label="Progresso do envio" />
          </div>
        ) : null}
        {error ? <ErrorBox message={error} /> : null}
        {status ? <StatusResult status={status} /> : null}
      </div>
    );
    footer = busy ? null : (
      <>
        {error ? <MoodleLink url={target.moodleUrl} /> : null}
        <Button variant={needsGrading ? 'outline' : 'default'} data-submission-close onClick={close}>
          Fechar
        </Button>
        {status && needsGrading ? (
          <Button data-submission-to-grading onClick={() => setStep('avaliacao')}>
            Enviar para avaliação
          </Button>
        ) : null}
      </>
    );
  } else if (step === 'avaliacao') {
    const gradingState = graded ? 'done' : gradingQuery.isPending ? 'loading' : gradingQuery.isError || gradingUnreadable ? 'error' : 'ready';
    body = (
      <div className="flex flex-col gap-3" data-submission-grading={gradingState}>
        {graded ? (
          <StatusResult status={graded} />
        ) : (
          <>
            {gradingQuery.isPending ? (
              <div data-submission-grading-loading className="flex flex-col gap-2" aria-label="Lendo a declaração no Moodle">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-3/4" />
              </div>
            ) : gradingQuery.isError ? (
              <ErrorBox
                message={
                  gradingQuery.error instanceof ApiError
                    ? `Não consegui ler a declaração no Moodle. ${errorMessage(gradingQuery.error.code, gradingQuery.error.step)}`
                    : 'Não consegui ler a declaração no Moodle.'
                }
              />
            ) : grading ? (
              <div>
                {gradingUnreadable ? (
                  <ErrorBox message={STATEMENT_UNREADABLE} />
                ) : grading.requiresStatement && grading.statementText !== null ? (
                  <Statement id={`${ids}-grade`} text={grading.statementText} checked={gradingAccepted} onChange={setGradingAccepted} />
                ) : null}
              </div>
            ) : null}
            <Notice attr="data-submission-irreversible">Depois de enviado para avaliação, você não poderá alterar o envio.</Notice>
          </>
        )}
        {error ? <ErrorBox message={error} /> : null}
      </div>
    );
    footer = graded ? (
      <Button data-submission-close onClick={close}>
        Fechar
      </Button>
    ) : (
      <>
        <Button variant="outline" data-submission-close-grading disabled={busy} onClick={close}>
          Agora não
        </Button>
        <Button
          data-submission-grade
          disabled={busy || !grading || gradingQuery.isError || gradingUnreadable || (grading.requiresStatement && !gradingAccepted)}
          onClick={() => void sendForGrading()}
        >
          Enviar para avaliação
        </Button>
      </>
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && !reauthBusy && close()}>
      <DialogContent data-submission-dialog data-submission-step={step} className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader className="pr-9">
          <DialogTitle>{reauth !== null ? 'Sua sessão do Moodle expirou' : `Entregar: ${STEP_TITLE[step]}`}</DialogTitle>
          <DialogDescription>
            {target.taskName} · {target.courseName}
          </DialogDescription>
        </DialogHeader>
        {body}
        {footer ? <DialogFooter>{footer}</DialogFooter> : null}
      </DialogContent>
    </Dialog>
  );
}
