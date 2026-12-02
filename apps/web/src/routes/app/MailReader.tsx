import type { MailCategory, MailDetail } from '@faculdoug/core';
import { useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { ArrowLeft, ArrowUpRight, ImageIcon, Paperclip, Reply, ReplyAll, Sun, Tag } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { HtmlDialog, HtmlDialogDescription, HtmlDialogTitle } from '@/components/app/HtmlDialog';
import { getMailRules, putMailRules } from '@/lib/api';
import { CATEGORY_LABEL, formatSize, mailFullDate, rulesWithSender } from '@/lib/mail';
import { buildMailSrcdoc, hasImages, MAIL_IFRAME_SANDBOX, type MailLook } from '@/lib/mail-html';
import { useCourses } from '@/lib/queries';
import { useTheme } from '@/lib/theme';
import { safeHttpUrl } from '@/lib/url';
import { INBOX_BTN, INBOX_BTN_PRIMARY } from './InboxPage';

// Leitura do e-mail (design §12.4 e §15): o HTML de terceiros vai num iframe sandbox sem script nem mesma origem,
// com `stripActiveTags` e CSP própria; imagens remotas só depois de "Mostrar imagens". No tema escuro o corpo é
// adaptado ao tema, com "Ver original" para a versão branca (emenda da auditoria G2–G4).

/** Fundo do quadro do corpo em cada aparência, igual ao `body` do `srcdoc` (sem piscar branco ao carregar). */
const LOOK_BG: Record<MailLook, string> = { light: '#F5F6FB', dark: '#16162A', original: '#fff' };

const CATEGORIES = Object.keys(CATEGORY_LABEL) as MailCategory[];

export function MailReader({
  query,
  onBack,
  onReply,
}: {
  query: UseQueryResult<MailDetail>;
  onBack: () => void;
  onReply: (kind: 'reply' | 'replyAll', original: MailDetail) => void;
}) {
  const [showImages, setShowImages] = useState(false);
  const [classifyOpen, setClassifyOpen] = useState(false);
  const d = query.data;
  const [original, setOriginal] = useState(false);
  const { resolved } = useTheme();
  // trocar de tema volta ao escuro adaptado; "Ver original" vale só até a próxima troca
  useEffect(() => setOriginal(false), [resolved]);
  const look: MailLook = resolved === 'dark' ? (original ? 'original' : 'dark') : 'light';
  const srcdoc = useMemo(() => (d?.html != null ? buildMailSrcdoc(d.html, showImages, look) : null), [d?.html, showImages, look]);

  return (
    <article data-mail-reader className="glass-surface space-y-4 rounded-[14px] p-5">
      <button type="button" data-mail-back onClick={onBack} className={`${INBOX_BTN} lg:hidden`} style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}>
        <ArrowLeft className="h-4 w-4" aria-hidden />
        Voltar
      </button>

      {query.isPending ? (
        <div aria-busy="true" className="h-64 animate-pulse rounded-[12px]" style={{ backgroundColor: 'var(--surface-2)' }} />
      ) : !d ? (
        <div role="alert" className="space-y-3">
          <p className="text-[14px]" style={{ color: 'var(--text)' }}>
            Não consegui abrir este e-mail agora. Tente de novo.
          </p>
          <button type="button" onClick={() => void query.refetch()} className={INBOX_BTN} style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}>
            Tentar de novo
          </button>
        </div>
      ) : (
        <>
          <header className="space-y-2">
            <h2 data-mail-reader-subject className="text-[20px] font-semibold tracking-[-0.015em]" style={{ color: 'var(--text)' }}>
              {d.subject || '(sem assunto)'}
            </h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]" style={{ color: 'var(--text)' }}>
              <dt style={{ color: 'var(--text-muted)' }}>De</dt>
              <dd data-mail-reader-from className="min-w-0 break-words">
                <span className="font-semibold">{d.fromName}</span> &lt;{d.fromEmail}&gt;
              </dd>
              <dt style={{ color: 'var(--text-muted)' }}>Para</dt>
              <dd className="min-w-0 break-words">{d.to.join(', ') || '—'}</dd>
              {d.cc.length > 0 ? (
                <>
                  <dt style={{ color: 'var(--text-muted)' }}>Cc</dt>
                  <dd data-mail-reader-cc className="min-w-0 break-words">
                    {d.cc.join(', ')}
                  </dd>
                </>
              ) : null}
              <dt style={{ color: 'var(--text-muted)' }}>Data</dt>
              <dd>{mailFullDate(d.date)}</dd>
            </dl>
          </header>

          {d.attachments.length > 0 ? (
            <div data-mail-attachments className="space-y-1.5 rounded-[12px] p-3" style={{ backgroundColor: 'var(--surface-2)' }}>
              <ul className="space-y-1">
                {d.attachments.map((a, i) => (
                  <li key={`${a.filename}-${i}`} data-mail-attachment className="flex items-center gap-2 text-[13px]" style={{ color: 'var(--text)' }}>
                    <Paperclip className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden />
                    <span className="truncate font-medium">{a.filename}</span>
                    <span style={{ color: 'var(--text-muted)' }}>{formatSize(a.size)}</span>
                  </li>
                ))}
              </ul>
              <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                Abra no Gmail para baixar
              </p>
            </div>
          ) : null}

          {d.html !== null && srcdoc !== null ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                {hasImages(d.html) && !showImages ? (
                  <button type="button" data-mail-show-images onClick={() => setShowImages(true)} className={INBOX_BTN} style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}>
                    <ImageIcon className="h-4 w-4" aria-hidden />
                    Mostrar imagens
                  </button>
                ) : null}
                {resolved === 'dark' ? (
                  <button type="button" data-mail-original aria-pressed={original} onClick={() => setOriginal((v) => !v)} className={INBOX_BTN} style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}>
                    <Sun className="h-4 w-4" aria-hidden />
                    Ver original
                  </button>
                ) : null}
              </div>
              <iframe
                data-mail-body
                title="Conteúdo do e-mail"
                sandbox={MAIL_IFRAME_SANDBOX}
                srcDoc={srcdoc}
                data-mail-look={look}
                className="h-[70vh] w-full rounded-[12px]"
                style={{ backgroundColor: LOOK_BG[look], border: '1px solid var(--border)' }}
              />
            </div>
          ) : (
            <pre
              data-mail-body-text
              className="max-h-[70vh] overflow-auto rounded-[12px] p-4 text-[14px] leading-relaxed"
              style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'system-ui, sans-serif', backgroundColor: LOOK_BG[resolved], color: 'var(--text)', border: '1px solid var(--border)' }}
            >
              {d.text ?? ''}
            </pre>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <button type="button" data-mail-reply onClick={() => onReply('reply', d)} className={INBOX_BTN_PRIMARY} style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}>
              <Reply className="h-4 w-4" aria-hidden />
              Responder
            </button>
            <button type="button" data-mail-reply-all onClick={() => onReply('replyAll', d)} className={INBOX_BTN} style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}>
              <ReplyAll className="h-4 w-4" aria-hidden />
              Responder a todos
            </button>
            <button type="button" data-mail-classify onClick={() => setClassifyOpen(true)} className={INBOX_BTN} style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}>
              <Tag className="h-4 w-4" aria-hidden />
              Classificar remetente…
            </button>
            {safeHttpUrl(d.gmailUrl) ? (
              <a
                href={safeHttpUrl(d.gmailUrl)!}
                target="_blank"
                rel="noopener noreferrer"
                data-mail-open-gmail
                className={INBOX_BTN}
                style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
              >
                Abrir no Gmail
                <ArrowUpRight className="h-4 w-4" aria-hidden />
              </a>
            ) : null}
          </div>

          <ClassifyDialog open={classifyOpen} onOpenChange={setClassifyOpen} email={d.fromEmail} name={d.fromName} />
        </>
      )}
    </article>
  );
}

/** "Classificar remetente…": categoria e cadeira opcional; salvar cria uma regra `from_email` no topo e reclassifica. */
function ClassifyDialog({ open, onOpenChange, email, name }: { open: boolean; onOpenChange: (o: boolean) => void; email: string; name: string }) {
  const queryClient = useQueryClient();
  const { data: courses } = useCourses('current');
  const [category, setCategory] = useState<MailCategory>('professores');
  const [courseId, setCourseId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const options = (courses ?? []).filter((c) => c.moodleCourseId !== null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const rules = await getMailRules();
      await putMailRules(rulesWithSender(rules, email, category, courseId));
      await queryClient.invalidateQueries({ queryKey: ['mail'] });
      toast('Regra criada. A caixa foi reclassificada.');
      onOpenChange(false);
    } catch {
      setError('Não consegui salvar a regra. Tente de novo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <HtmlDialog
      open={open}
      onOpenChange={onOpenChange}
      backdropClassName="modal-backdrop open fixed inset-0 z-50 flex items-center justify-center p-4"
      backdropStyle={{ background: 'rgba(8, 8, 16, 0.62)', backdropFilter: 'blur(8px)' }}
      panelClassName="modal-panel glass-surface relative w-full max-w-[440px] space-y-4 rounded-[14px] p-6"
      contentProps={{ 'data-mail-classify-dialog': '' }}
    >
      <div className="space-y-1">
        <HtmlDialogTitle className="text-[16px] font-semibold" style={{ color: 'var(--text)' }}>
          Classificar remetente
        </HtmlDialogTitle>
        <HtmlDialogDescription className="text-[13px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          Os e-mails de {name} ({email}) vão para a categoria escolhida.
        </HtmlDialogDescription>
      </div>
      <label className="block space-y-1.5 text-[13px] font-medium" style={{ color: 'var(--text)' }}>
        Categoria
        <select
          data-mail-classify-category
          value={category}
          onChange={(e) => setCategory(e.target.value as MailCategory)}
          className="focus-ring block h-10 w-full rounded-[10px] px-3 text-[14px]"
          style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
        >
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABEL[c]}
            </option>
          ))}
        </select>
      </label>
      {category === 'professores' ? (
        <label className="block space-y-1.5 text-[13px] font-medium" style={{ color: 'var(--text)' }}>
          Cadeira (opcional)
          <select
            data-mail-classify-course
            value={courseId ?? ''}
            onChange={(e) => setCourseId(e.target.value === '' ? null : Number(e.target.value))}
            className="focus-ring block h-10 w-full rounded-[10px] px-3 text-[14px]"
            style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
          >
            <option value="">Sem cadeira</option>
            {options.map((c) => (
              <option key={c.id} value={c.moodleCourseId!}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {error ? (
        <p role="alert" className="text-[13px] font-medium" style={{ color: 'var(--text)' }}>
          {error}
        </p>
      ) : null}
      <div className="flex items-center justify-end gap-2.5">
        <button type="button" onClick={() => onOpenChange(false)} className={INBOX_BTN} style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}>
          Cancelar
        </button>
        <button
          type="button"
          data-mail-classify-save
          disabled={busy}
          onClick={() => void save()}
          className={INBOX_BTN_PRIMARY}
          style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
        >
          Salvar
        </button>
      </div>
    </HtmlDialog>
  );
}
