import type { MailCategory, MailDetail } from '@faculdoug/core';
import { useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { ArrowLeft, ArrowUpRight, ImageIcon, MoreHorizontal, Reply, ReplyAll, Tag } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { GlassSelect } from '@/components/app/GlassSelect';
import { HtmlDialog, HtmlDialogDescription, HtmlDialogTitle } from '@/components/app/HtmlDialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { fetchMailAttachment, getMailRules, putMailRules } from '@/lib/api';
import { autoLoadImage, normalizeCid, previewKind, referencedCids, replaceCids, visibleMailAttachments } from '@/lib/attachments';
import { CATEGORY_LABEL, mailFullDate, rulesWithSender } from '@/lib/mail';
import { buildMailSrcdoc, hasImages, MAIL_IFRAME_SANDBOX, type MailLook } from '@/lib/mail-html';
import { useCourses } from '@/lib/queries';
import { useTheme } from '@/lib/theme';
import { safeHttpUrl } from '@/lib/url';
import { AttachmentCard } from './AttachmentCard';
import { INBOX_BTN, INBOX_BTN_PRIMARY } from './InboxPage';
import { IFRAME_OVER_CANVAS_OPACITY } from '@/lib/iframe-layer';

// Leitura do e-mail (design §12.4 e §15): o HTML de terceiros vai num iframe sandbox sem script nem mesma origem,
// com `stripActiveTags` e CSP própria; imagens remotas só depois de "Mostrar imagens". No tema escuro o corpo é
// adaptado ao tema e no tema claro sai claro; a aparência segue o tema do app, sem alternância (pedido do usuário).
// Layout (pedido do usuário): no desktop o leitor ocupa a altura da coluna (MailTab) e o corpo fica com toda a altura
// livre; no celular o leitor é uma tela cheia que rola inteira, com Voltar fixo no topo e a barra de ações fixa
// embaixo, e o corpo do tamanho da tela entre as duas. Anexos abrem num visualizador próprio (AttachmentCard
// `preview="dialog"`), sem empurrar o corpo. Uma barra de ações só: Responder, Responder a todos e o menu "Mais ações".

/** Fundo do quadro do corpo em cada aparência, igual ao `body` do `srcdoc` (sem piscar branco ao carregar). */
const LOOK_BG: Record<MailLook, string> = { light: '#F5F6FB', dark: '#16162A', original: '#fff' };

/**
 * Altura do quadro do corpo: o resto do leitor, inteiro à vista com os quatro cantos arredondados. No celular, no
 * mínimo 55% da tela; se o cabeçalho for alto (muitos anexos), o leitor rola e as barras do topo e de baixo ficam fixas.
 */
const BODY_HEIGHT = 'min-h-[55dvh] flex-1 lg:min-h-[10rem]';

/** Botões da barra de ações: mesma altura, mesmo raio, ícone e texto centralizados na linha. */
const ACTION = 'focus-ring inline-flex h-11 items-center justify-center gap-2 rounded-[10px] text-[13px] font-semibold leading-none whitespace-nowrap transition-opacity hover:opacity-90 lg:h-10';

const MENU_STYLE = { backgroundColor: 'var(--surface)', color: 'var(--text)', boxShadow: '0 20px 50px -12px rgba(0,0,0,0.38), 0 0 0 1px var(--border)' } as const;
const MENU_ITEM = 'flex items-center gap-2 rounded-[8px] px-2.5 py-2 text-[13px] font-medium';

const CATEGORIES = Object.keys(CATEGORY_LABEL) as MailCategory[];

/** Imagens embutidas (`cid:`) carregadas no corpo (add-chat-mail-attachments §8.7): até 20, de até 5 MiB cada. */
const MAX_INLINE_IMAGES = 20;
const MAX_INLINE_IMAGE_BYTES = 5_242_880;

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error('read_failed'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Data URLs das imagens `cid:` citadas no HTML, por `normalizeCid(contentId)`; até terminar, `null` (o corpo sai sem a
 * troca). Imagem que falha fica fora do mapa e a `cid:` dela fica como está.
 */
function useInlineImages(d: MailDetail | undefined): ReadonlyMap<string, string> | null {
  const [loaded, setLoaded] = useState<{ id: string; map: ReadonlyMap<string, string> } | null>(null);
  const id = d?.id;
  const html = d?.html ?? null;
  const attachments = d?.attachments;
  useEffect(() => {
    if (id === undefined || html === null || attachments === undefined) return;
    const cited = referencedCids(html);
    if (cited.size === 0) return;
    let cancelled = false;
    const wanted = attachments
      .map((a, index) => ({ a, index }))
      .filter(({ a }) => a.contentId !== null && cited.has(normalizeCid(a.contentId)) && previewKind(a.mimeType) === 'image' && a.size <= MAX_INLINE_IMAGE_BYTES)
      .slice(0, MAX_INLINE_IMAGES);
    void Promise.allSettled(wanted.map(async ({ a, index }) => [normalizeCid(a.contentId!), await blobToDataUrl(await fetchMailAttachment(id, index, a.mimeType))] as const)).then((results) => {
      if (cancelled) return;
      const map = new Map<string, string>();
      for (const r of results) if (r.status === 'fulfilled') map.set(r.value[0], r.value[1]);
      setLoaded({ id, map });
    });
    return () => {
      cancelled = true;
    };
  }, [id, html, attachments]);
  return loaded !== null && loaded.id === id ? loaded.map : null;
}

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
  const inlineImages = useInlineImages(d);
  const { resolved } = useTheme();
  // o corpo segue o tema do app: escuro adaptado no tema escuro, claro no tema claro
  const look: MailLook = resolved === 'dark' ? 'dark' : 'light';
  const srcdoc = useMemo(
    () => (d?.html != null ? buildMailSrcdoc(inlineImages !== null ? replaceCids(d.html, inlineImages) : d.html, showImages, look) : null),
    [d?.html, inlineImages, showImages, look],
  );
  const visibleAttachments = d ? visibleMailAttachments(d.attachments, d.html) : [];

  const ghostBtn = { backgroundColor: 'var(--surface-2)', color: 'var(--text)' } as const;
  const gmailUrl = d ? safeHttpUrl(d.gmailUrl) : null;

  return (
    <article
      data-mail-reader
      className="glass-surface flex flex-col max-lg:flex-1 max-lg:rounded-none max-lg:bg-transparent! max-lg:shadow-none! lg:h-full lg:min-h-0 lg:rounded-[14px] lg:p-5"
    >
      {/* celular: barra fixa no topo com Voltar; a página (o leitor em tela cheia) rola por baixo */}
      <div
        className="sticky top-0 z-10 flex shrink-0 items-center gap-2 px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 lg:hidden"
        style={{ backgroundColor: 'var(--bg)' }}
      >
        <button type="button" data-mail-back onClick={onBack} className={INBOX_BTN} style={ghostBtn}>
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Voltar
        </button>
      </div>

      {query.isPending ? (
        <div aria-busy="true" className="m-3 h-64 animate-pulse rounded-[12px] lg:m-0" style={{ backgroundColor: 'var(--surface-2)' }} />
      ) : !d ? (
        <div role="alert" className="space-y-3 p-4 lg:p-0">
          <p className="text-[14px]" style={{ color: 'var(--text)' }}>
            Não consegui abrir este e-mail agora. Tente de novo.
          </p>
          <button type="button" onClick={() => void query.refetch()} className={INBOX_BTN} style={ghostBtn}>
            Tentar de novo
          </button>
        </div>
      ) : (
        <>
          <header className="shrink-0 px-4 pt-4 lg:px-0 lg:pt-0">
            <div className="min-w-0 space-y-2">
              <h2 data-mail-reader-subject className="break-words text-[20px] font-semibold leading-snug tracking-[-0.015em]" style={{ color: 'var(--text)' }}>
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
            </div>
          </header>

          {visibleAttachments.length > 0 ? (
            <ul data-mail-attachments aria-label="Anexos" className="mt-4 grid shrink-0 gap-1.5 px-4 sm:grid-cols-2 lg:max-h-[7.5rem] lg:overflow-y-auto lg:px-0">
              {visibleAttachments.map(({ item: a, index: i }) => (
                <li key={`${a.filename}-${i}`} data-mail-attachment className="min-w-0">
                  <AttachmentCard
                    name={a.filename}
                    mimeType={a.mimeType}
                    size={a.size}
                    load={() => fetchMailAttachment(d.id, i, a.mimeType)}
                    autoLoad={autoLoadImage(previewKind(a.mimeType), a.size)}
                    errorText="Não consegui baixar o anexo. Tente de novo ou abra no Gmail."
                    downloadProps={{ 'data-mail-attachment-download': String(i) }}
                    preview="dialog"
                  />
                </li>
              ))}
            </ul>
          ) : null}

          {d.html !== null && srcdoc !== null && hasImages(d.html) && !showImages ? (
            <div className="mt-3 flex shrink-0 items-center gap-2 px-4 text-[12px] lg:px-0" style={{ color: 'var(--text-muted)' }}>
              <ImageIcon className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>Imagens externas bloqueadas.</span>
              <button type="button" data-mail-show-images onClick={() => setShowImages(true)} className="focus-ring rounded-[6px] font-semibold underline underline-offset-2" style={{ color: 'var(--text)' }}>
                Mostrar imagens
              </button>
            </div>
          ) : null}

          {/* o corpo ocupa o resto: no desktop, a altura livre do painel; no celular, a tela entre as duas barras fixas */}
          <div className="mt-3 flex min-h-0 flex-1 flex-col px-2 lg:px-0">
            {d.html !== null && srcdoc !== null ? (
              <iframe
                data-mail-body
                title="Conteúdo do e-mail"
                sandbox={MAIL_IFRAME_SANDBOX}
                srcDoc={srcdoc}
                data-mail-look={look}
                className={`${BODY_HEIGHT} w-full rounded-[12px]`}
                style={{ backgroundColor: LOOK_BG[look], border: '1px solid var(--border)', opacity: IFRAME_OVER_CANVAS_OPACITY }}
              />
            ) : (
              <pre
                data-mail-body-text
                className={`${BODY_HEIGHT} overflow-auto rounded-[12px] p-4 text-[14px] leading-relaxed`}
                style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'system-ui, sans-serif', backgroundColor: LOOK_BG[resolved], color: 'var(--text)', border: '1px solid var(--border)' }}
              >
                {d.text ?? ''}
              </pre>
            )}
          </div>

          {/* barra de ações única: Responder em destaque, Responder a todos e o resto no menu; nunca quebra linha */}
          <div
            data-mail-actions
            className="sticky bottom-0 z-10 mt-3 flex shrink-0 items-center gap-2 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] max-lg:bg-bg lg:static lg:px-0 lg:pt-0 lg:pb-0"
          >
            <button type="button" data-mail-reply onClick={() => onReply('reply', d)} className={`${ACTION} min-w-0 flex-1 px-3 lg:flex-none lg:px-4`} style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}>
              <Reply className="h-4 w-4 shrink-0" aria-hidden />
              Responder
            </button>
            <button type="button" data-mail-reply-all onClick={() => onReply('replyAll', d)} className={`${ACTION} min-w-0 flex-1 px-3 lg:flex-none lg:px-4`} style={ghostBtn}>
              <ReplyAll className="h-4 w-4 shrink-0" aria-hidden />
              Responder a todos
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  data-mail-more
                  aria-label="Mais ações"
                  title="Mais ações"
                  className={`${ACTION} w-11 shrink-0 lg:w-10`}
                  style={ghostBtn}
                >
                  <MoreHorizontal className="h-4 w-4" aria-hidden />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" side="top" className="w-auto min-w-52 rounded-[12px] border-0 p-1.5" style={MENU_STYLE}>
                <DropdownMenuItem data-mail-classify onSelect={() => setClassifyOpen(true)} className={MENU_ITEM}>
                  <Tag className="h-4 w-4" aria-hidden />
                  Classificar remetente…
                </DropdownMenuItem>
                {gmailUrl ? (
                  <DropdownMenuItem asChild className={MENU_ITEM}>
                    <a href={gmailUrl} target="_blank" rel="noopener noreferrer" data-mail-open-gmail>
                      <ArrowUpRight className="h-4 w-4" aria-hidden />
                      Abrir no Gmail
                    </a>
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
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
      <div data-sheet-drag className="space-y-1">
        <HtmlDialogTitle className="text-[16px] font-semibold" style={{ color: 'var(--text)' }}>
          Classificar remetente
        </HtmlDialogTitle>
        <HtmlDialogDescription className="text-[13px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          Os e-mails de {name} ({email}) vão para a categoria escolhida.
        </HtmlDialogDescription>
      </div>
      <div className="block space-y-1.5 text-[13px] font-medium" style={{ color: 'var(--text)' }}>
        Categoria
        <GlassSelect
          value={category}
          label="Categoria"
          className="block"
          triggerProps={{ 'data-mail-classify-category': '' }}
          options={CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABEL[c] }))}
          onChange={setCategory}
        />
      </div>
      {category === 'professores' ? (
        <div className="block space-y-1.5 text-[13px] font-medium" style={{ color: 'var(--text)' }}>
          Cadeira (opcional)
          <GlassSelect<number | ''>
            value={courseId ?? ''}
            label="Cadeira (opcional)"
            className="block"
            triggerProps={{ 'data-mail-classify-course': '' }}
            options={[{ value: '', label: 'Sem cadeira' }, ...options.map((c) => ({ value: c.moodleCourseId!, label: c.name }))]}
            onChange={(v) => setCourseId(v === '' ? null : v)}
          />
        </div>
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
