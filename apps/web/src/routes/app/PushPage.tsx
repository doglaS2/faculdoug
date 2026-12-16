// Página "Avisos no celular" (design §10.1 da change add-push-notifications): porte literal do que está marcado com
// `data-push-new` em docs/designs/inbox/notificacoes.html.
import { formatTz, type PushDevice, type PushPrefs, type PushTypeKey } from '@faculdoug/core';
import { useQueryClient } from '@tanstack/react-query';
import { Ban, BellOff, BellRing, Moon, MonitorSmartphone, Send, ServerOff, Share, Smartphone, SquarePlus, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { GlassSelect } from '@/components/app/GlassSelect';
import { Switch } from '@/components/ui/switch';
import { ApiError, deletePushDevice, putPushSettings, sendPushTest } from '@/lib/api';
import { disableThisDevice, enableThisDevice, pushPageState, pushSupport, type PushPageState } from '@/lib/push';
import { queryKeys, usePushConfig, usePushDeviceId, usePushSettings, useSession } from '@/lib/queries';

const dayMonth = (seconds: number) => formatTz(seconds * 1000, 'dd/MM');

const QUIET_OPTIONS = Array.from({ length: 48 }, (_, i) => {
  const v = `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 === 0 ? '00' : '30'}`;
  return { value: v, label: v };
});

const TYPES: { key: PushTypeKey; title: string; hint: string }[] = [
  { key: 'deadline', title: 'Prazos de tarefas', hint: '24 h e 2 h antes, se ainda não entregue.' },
  { key: 'new_activity', title: 'Tarefas e avaliações novas', hint: 'Quando o professor posta no Moodle.' },
  { key: 'grade', title: 'Notas novas', hint: 'Do Moodle e do GURI. O valor só aparece no app.' },
  { key: 'library', title: 'Livros da biblioteca', hint: 'Um dia antes da devolução.' },
  { key: 'chat_dm', title: 'Mensagens diretas no Chat', hint: 'Só conversas individuais. Não avisa com o app aberto.' },
  { key: 'morning', title: 'Resumo da manhã', hint: 'Às 7 h: aulas do dia e prazos da semana.' },
  { key: 'connection', title: 'Conexão parada', hint: 'Quando o login expira ou a sincronização para.' },
];

/** Passos do iPhone e do iPad fora da Tela de Início (estado `ios-install`). */
const IOS_STEPS: { text: string; Icon?: typeof Share }[] = [
  { text: 'No Safari ou no Chrome, toque em Compartilhar.', Icon: Share },
  { text: 'Toque em “Adicionar à Tela de Início”.', Icon: SquarePlus },
  { text: 'Abra o FaculDoug pelo ícone novo.' },
  { text: 'Volte a esta página e toque em Ativar.' },
];

function Section({ id, icon, title, children, section }: { id: string; icon: ReactNode; title: string; children: ReactNode; section: string }) {
  return (
    <section aria-labelledby={id} data-push-section={section} className="glass-surface space-y-5 rounded-[14px] p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-[10px]" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}>
            {icon}
          </span>
          <h2 id={id} className="text-[18px] font-semibold tracking-[-0.015em]">
            {title}
          </h2>
        </div>
      </div>
      {children}
    </section>
  );
}

function SwitchRow({
  title,
  hint,
  checked,
  onChange,
  disabled,
  type,
  className = 'rounded-[12px] p-3.5',
  surface = true,
}: {
  title: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  type: string;
  className?: string;
  /** Sem fundo próprio quando a linha está dentro de um cartão que agrupa outras (Chat e trecho). */
  surface?: boolean;
}) {
  return (
    <div data-push-type={type} className={`flex items-center justify-between gap-4 ${className}`} style={surface ? { backgroundColor: 'var(--surface-2)' } : undefined}>
      <div className="min-w-0">
        <p className="text-[14px] font-semibold">{title}</p>
        <p className="mt-0.5 text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
          {hint}
        </p>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} disabled={disabled} aria-label={title} data-push-type-switch={type} />
    </div>
  );
}

export default function PushPage() {
  const qc = useQueryClient();
  const session = useSession();
  const config = usePushConfig();
  const enabled = config.data?.enabled === true;
  const settings = usePushSettings(enabled);
  const deviceId = usePushDeviceId(enabled).data ?? null;
  const [permission, setPermission] = useState<NotificationPermission>(() => ('Notification' in window ? Notification.permission : 'default'));
  const [testResult, setTestResult] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  /** Depois de ativar ou desativar: permissão, id deste navegador (compartilhado com o shell) e lista. */
  const refreshDevice = async () => {
    if ('Notification' in window) setPermission(Notification.permission);
    await qc.invalidateQueries({ queryKey: queryKeys.pushDevice });
  };

  const devices: PushDevice[] = settings.data?.devices ?? [];
  const prefs = settings.data?.prefs;
  const state: PushPageState | null = config.data ? pushPageState({ config: config.data, support: pushSupport(), permission, browserDeviceId: deviceId, devices }) : null;
  const thisDevice = devices.find((d) => d.id === deviceId);

  const reloadSettings = () => qc.invalidateQueries({ queryKey: queryKeys.pushSettings });

  const enable = async () => {
    const publicKey = config.data?.publicKey;
    const matricula = session.data?.authenticated ? session.data.username : null;
    if (!publicKey || !matricula || busy) return;
    setBusy(true);
    try {
      await enableThisDevice(publicKey, matricula);
    } catch {
      toast('Não consegui ativar neste aparelho agora. Tente de novo.');
    } finally {
      setBusy(false);
      await refreshDevice();
      await reloadSettings();
    }
  };

  const disable = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await disableThisDevice();
    } catch {
      toast('Não consegui desativar neste aparelho agora. Tente de novo.');
    } finally {
      setBusy(false);
      setTestResult(null);
      await refreshDevice();
      await reloadSettings();
    }
  };

  const test = async () => {
    if (!deviceId) return;
    try {
      setTestResult((await sendPushTest(deviceId)).delivered);
    } catch (err) {
      toast(err instanceof ApiError && err.status === 429 ? 'Espere alguns segundos para testar de novo.' : 'Não consegui enviar o teste agora.');
    }
    await reloadSettings();
  };

  const remove = async (id: string) => {
    await deletePushDevice(id).catch(() => undefined);
    await reloadSettings();
  };

  const save = async (next: PushPrefs) => {
    qc.setQueryData(queryKeys.pushSettings, (old: { prefs: PushPrefs; devices: PushDevice[] } | undefined) => (old ? { ...old, prefs: next } : old));
    try {
      await putPushSettings(next);
      toast('Preferências salvas');
    } catch {
      toast('Não consegui salvar as preferências. Tente de novo.');
    } finally {
      await reloadSettings();
    }
  };

  const setType = (key: PushTypeKey, value: boolean) => prefs && void save({ ...prefs, types: { ...prefs.types, [key]: value } });

  if (state === null) return <main data-push-page className="enter-fade mx-auto w-full max-w-[980px] flex-1 space-y-6 px-4 py-4 lg:px-8" />;
  const serverOn = state !== 'server-off';

  return (
    <main data-push-page className="enter-fade mx-auto w-full max-w-[980px] flex-1 space-y-6 px-4 py-4 lg:px-8">
      <Section id="sec-push-device" section="device" title="Este aparelho" icon={<Smartphone className="h-4 w-4" aria-hidden="true" />}>
        {state === 'off' && (
          <div className="space-y-4">
            <p className="text-[14px]" style={{ color: 'var(--text-muted)' }}>
              Receba os avisos com o app fechado, na tela de bloqueio.
            </p>
            <button
              type="button"
              data-push-enable
              onClick={() => void enable()}
              disabled={busy}
              className="focus-ring inline-flex h-10 items-center gap-2 rounded-[10px] px-4 text-[14px] font-semibold transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
            >
              <BellRing className="h-4 w-4" aria-hidden="true" />
              Ativar neste aparelho
            </button>
          </div>
        )}
        {state === 'on' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] p-3.5" style={{ backgroundColor: 'var(--surface-2)' }}>
              <div className="min-w-0">
                <p className="text-[15px] font-semibold">Avisos neste aparelho</p>
                {thisDevice && (
                  <p className="mt-0.5 text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                    Ativo desde {dayMonth(thisDevice.createdAt)}.
                  </p>
                )}
              </div>
              <Switch checked onCheckedChange={(v) => !v && void disable()} disabled={busy} aria-label="Avisos neste aparelho" data-push-device-switch />
            </div>
            <button
              type="button"
              data-push-test
              onClick={() => void test()}
              className="focus-ring inline-flex h-9 items-center gap-2 rounded-[10px] px-3 text-[13px] font-medium transition-opacity hover:opacity-85"
              style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              Enviar teste
            </button>
            {testResult !== null && (
              <p data-push-test-result role="status" className="rounded-[12px] p-3 text-[13px]" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}>
                {testResult ? 'Teste enviado. Deve chegar em alguns segundos.' : 'O serviço de push não aceitou o teste. Desative e ative de novo neste aparelho.'}
              </p>
            )}
          </div>
        )}
        {state === 'denied' && (
          <div>
            <div style={{ color: 'var(--warning)' }} className="flex items-start gap-3 rounded-[12px] p-4">
              <BellOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p className="text-[13px]" style={{ color: 'var(--text)' }}>
                As notificações estão bloqueadas para o FaculDoug neste navegador. Libere nas configurações do site, no ícone ao lado do endereço, e volte aqui.
              </p>
            </div>
          </div>
        )}
        {state === 'ios-install' && (
          <div data-push-ios-install className="space-y-3">
            <div>
              <p className="text-[14px] font-semibold">No iPhone e no iPad, os avisos só funcionam com o FaculDoug na Tela de Início.</p>
              <p className="mt-0.5 text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Precisa do iOS 16.4 ou mais novo. Leva menos de um minuto:
              </p>
            </div>
            <ol className="space-y-2.5">
              {IOS_STEPS.map(({ text, Icon }, i) => (
                <li key={text} className="flex items-center gap-3 rounded-[12px] p-3.5" style={{ backgroundColor: 'var(--surface-2)' }}>
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[999px] text-[13px] font-semibold" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}>
                    {i + 1}
                  </span>
                  <span className="text-[14px]">{text}</span>
                  {Icon && (
                    <span className="ml-auto" style={{ color: 'var(--text-muted)' }}>
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </div>
        )}
        {state === 'unsupported' && (
          <div>
            <div className="flex items-start gap-3 rounded-[12px] p-4" style={{ backgroundColor: 'var(--surface-2)' }}>
              <span style={{ color: 'var(--text-muted)' }}>
                <Ban className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              </span>
              <p className="text-[13px]">Este navegador não recebe notificações push. Use Chrome, Edge, Firefox ou Safari atualizados.</p>
            </div>
          </div>
        )}
        {state === 'server-off' && (
          <div>
            <div className="flex items-start gap-3 rounded-[12px] p-4" style={{ backgroundColor: 'var(--surface-2)' }}>
              <span style={{ color: 'var(--warning)' }}>
                <ServerOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              </span>
              <p className="text-[13px]">O servidor ainda não foi configurado para enviar notificações push. Fale com quem administra o FaculDoug.</p>
            </div>
          </div>
        )}
      </Section>

      {serverOn && (
        <Section id="sec-push-devices" section="devices" title="Aparelhos" icon={<MonitorSmartphone className="h-4 w-4" aria-hidden="true" />}>
          <div className="space-y-2.5">
            {devices.length === 0 && (
              <p className="text-[14px]" style={{ color: 'var(--text-muted)' }}>
                Nenhum aparelho inscrito.
              </p>
            )}
            {devices.map((d) => {
              const isThis = d.id === deviceId;
              return (
                <div key={d.id} data-push-device className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] p-3.5" style={{ backgroundColor: 'var(--surface-2)' }}>
                  <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                    <span className="truncate text-[14px] font-semibold">{d.label}</span>
                    {isThis && (
                      <span className="inline-flex shrink-0 items-center rounded-[999px] px-2.5 py-0.5 text-[11px] font-medium" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-2)' }}>
                        este aparelho
                      </span>
                    )}
                    <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                      {d.lastSuccessAt === null ? 'Nenhum aviso ainda' : `Último aviso ${dayMonth(d.lastSuccessAt)}`}
                    </span>
                  </div>
                  {!isThis && (
                    <button
                      type="button"
                      data-push-remove
                      onClick={() => void remove(d.id)}
                      className="focus-ring inline-flex h-9 items-center gap-2 rounded-[10px] px-3 text-[13px] font-medium transition-opacity hover:opacity-85"
                      style={{ backgroundColor: 'var(--surface)', color: 'var(--danger)' }}
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                      Remover
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </Section>
      )}

      {serverOn && prefs && (
        <Section id="sec-push-types" section="types" title="O que avisar" icon={<BellRing className="h-4 w-4" aria-hidden="true" />}>
          <div className="space-y-2.5">
            {TYPES.map((t) =>
              t.key === 'chat_dm' ? (
                // O trecho é opção do Chat: mesmo cartão, mesma largura, separado só pelo espaçamento.
                <div key={t.key} data-push-group="chat" className="rounded-[12px]" style={{ backgroundColor: 'var(--surface-2)' }}>
                  <SwitchRow type={t.key} title={t.title} hint={t.hint} checked={prefs.types[t.key]} onChange={(v) => setType(t.key, v)} surface={false} className="p-3.5 pb-2" />
                  <SwitchRow
                    type="chat_excerpt"
                    surface={false}
                    className="p-3.5 pt-2"
                    title="Mostrar trecho da mensagem"
                    hint="Aparece na tela de bloqueio. Desligado, mostra só quem mandou."
                    checked={prefs.chatExcerpt}
                    disabled={!prefs.types.chat_dm}
                    onChange={(v) => void save({ ...prefs, chatExcerpt: v })}
                  />
                </div>
              ) : (
                <SwitchRow key={t.key} type={t.key} title={t.title} hint={t.hint} checked={prefs.types[t.key]} onChange={(v) => setType(t.key, v)} />
              ),
            )}
          </div>
        </Section>
      )}

      {serverOn && prefs && (
        <Section id="sec-push-quiet" section="quiet" title="Horário de silêncio" icon={<Moon className="h-4 w-4" aria-hidden="true" />}>
          <div className="space-y-3 rounded-[12px] p-3.5" style={{ backgroundColor: 'var(--surface-2)' }}>
            <div className="flex items-center justify-between gap-4">
              <p className="text-[14px] font-semibold">Silenciar à noite</p>
              <Switch checked={prefs.quiet.enabled} onCheckedChange={(v) => void save({ ...prefs, quiet: { ...prefs.quiet, enabled: v } })} aria-label="Silenciar à noite" data-push-quiet-switch />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1.5">
                <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  Das
                </span>
                <GlassSelect
                  value={prefs.quiet.start}
                  label="Das"
                  options={QUIET_OPTIONS.filter((o) => o.value !== prefs.quiet.end)}
                  onChange={(v) => void save({ ...prefs, quiet: { ...prefs.quiet, start: v } })}
                  triggerProps={{ 'data-push-quiet-start': true, disabled: !prefs.quiet.enabled }}
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  Até
                </span>
                <GlassSelect
                  value={prefs.quiet.end}
                  label="Até"
                  options={QUIET_OPTIONS.filter((o) => o.value !== prefs.quiet.start)}
                  onChange={(v) => void save({ ...prefs, quiet: { ...prefs.quiet, end: v } })}
                  triggerProps={{ 'data-push-quiet-end': true, disabled: !prefs.quiet.enabled }}
                />
              </label>
            </div>
          </div>
          <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
            Os avisos desse período chegam juntos quando ele acaba. Prazo de 24 h que cairia nesse período entra no resumo da manhã.
          </p>
        </Section>
      )}

      {serverOn && (
        <p className="px-1 text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
          As preferências valem para todos os seus aparelhos.
        </p>
      )}
    </main>
  );
}
