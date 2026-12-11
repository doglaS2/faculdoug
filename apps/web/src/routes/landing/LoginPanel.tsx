import { TERMS_VERSION } from '@faculdoug/core';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Eye, EyeOff, Lock, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { HtmlDialog, HtmlDialogTitle } from '@/components/app/HtmlDialog';
import { TermsText } from '@/components/app/TermsText';
import { ApiError, login } from '@/lib/api';
import { loginErrorMessage, partialLoginMessage } from '@/lib/login-error';

// Painel de login do modal da landing (docs/designs/landing/landingpage.html, "APPLE LIQUID GLASS + ANIMATED
// SPLIT LOGIN MODAL"), com o envio real de design.md §13.4 item 8. Serve ao modal e à página /login.

export function LoginPanel({ initialUsername = '', onClose }: { initialUsername?: string; onClose: () => void }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const matriculaRef = useRef<HTMLInputElement>(null);
  const ribbonTextRef = useRef<HTMLDivElement>(null);
  const [username, setUsername] = useState(initialUsername);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [partial, setPartial] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Matrícula nova ou termos desatualizados (409 terms_required): o mesmo login volta com o aceite (design §12.2).
  const [termsOpen, setTermsOpen] = useState(false);
  const [termsChecked, setTermsChecked] = useState(false);

  useEffect(() => {
    if (initialUsername) setUsername(initialUsername);
  }, [initialUsername]);

  useEffect(() => {
    // Ao abrir: reinicia a revelação do texto das fitas e foca a matrícula, como o design.
    const el = ribbonTextRef.current;
    if (el) {
      el.classList.remove('login-text-active');
      void el.offsetWidth;
      el.classList.add('login-text-active');
    }
    const id = setTimeout(() => matriculaRef.current?.focus(), 60);
    return () => clearTimeout(id);
  }, []);

  // O cache já foi limpo em `send`: `/app` monta observers novos, que buscam a sessão e o resto do zero.
  const enterApp = async () => {
    await navigate('/app', { replace: true });
  };

  const send = async (acceptTerms?: string) => {
    setBusy(true);
    setError(null);
    setPartial(null);
    try {
      const created = await login(username.trim(), password, acceptTerms);
      // Outra conta pode ter usado este navegador: nada do cache anterior aparece para quem entrou agora, nem antes
      // de Continuar (um foco da janela refaria a sessão e levaria a /app com o cache antigo).
      queryClient.clear();
      setTermsOpen(false);
      const notice = partialLoginMessage(created.sources);
      if (notice !== null) {
        // Não invalida a sessão aqui: /login e / redirecionariam para /app e o aviso não apareceria.
        setPartial(notice);
        setPassword('');
        setBusy(false);
        return;
      }
      await enterApp();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.code === 'terms_required') {
        // A senha fica só no estado do formulário até o aceite.
        setTermsChecked(false);
        setTermsOpen(true);
        setBusy(false);
        return;
      }
      setTermsOpen(false);
      setError(loginErrorMessage(err));
      setPassword('');
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password.trim()) return;
    void send();
  };

  return (
    <div
      data-login-panel
      className="modal-pop apple-glass-modal relative w-full max-w-3xl max-h-[calc(100dvh-2rem)] overflow-y-auto md:max-h-none md:overflow-hidden rounded-[28px] grid grid-cols-1 md:grid-cols-12 text-white"
    >
      {/* Close button cleanly inset inside the component */}
      <button
        id="close-login-modal"
        type="button"
        aria-label="Fechar login"
        onClick={onClose}
        className="absolute top-4 right-4 md:top-7 md:right-7 z-20 w-10 h-10 md:w-9 md:h-9 rounded-full bg-white/12 hover:bg-white/22 border border-white/25 backdrop-blur-md text-white flex items-center justify-center transition-[transform,opacity,background-color,border-color,color,box-shadow]"
      >
        <X className="w-4 h-4" />
      </button>

      {/* LEFT COLUMN: Ultra-clean Apple Glass Login Form */}
      <div className="md:col-span-6 p-6 sm:p-10 flex flex-col justify-center">
        <h3 id="login-modal-title" className="text-2xl sm:text-4xl font-bold tracking-tight text-white pr-10 md:pr-0">
          Bem-vindo
        </h3>
        <p className="mt-2 text-sm text-white/65 leading-relaxed">
          Acesse sua conta para sincronizar seu GURI e Moodle em uma só interface.
        </p>

        <form id="login-form" className="mt-7 space-y-4" onSubmit={submit}>
          <div>
            <label htmlFor="login-matricula" className="block text-xs font-medium text-white/80 mb-1.5">
              Matrícula
            </label>
            <input
              ref={matriculaRef}
              id="login-matricula"
              name="username"
              type="text"
              inputMode="numeric"
              autoComplete="username"
              required
              placeholder="Digite sua matrícula"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="apple-glass-input w-full px-4 py-3 rounded-2xl text-base sm:text-sm text-white placeholder:text-white/40"
            />
          </div>

          <div>
            <label htmlFor="login-password" className="block text-xs font-medium text-white/80 mb-1.5">
              Senha
            </label>
            <div className="relative">
              <input
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                placeholder="Digite sua senha"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="apple-glass-input w-full pl-4 pr-11 py-3 rounded-2xl text-base sm:text-sm text-white placeholder:text-white/40"
              />
              <button
                id="toggle-password-btn"
                type="button"
                aria-label="Mostrar ou ocultar senha"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-white/55 hover:text-white transition-colors"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full mt-6! py-3.5 rounded-2xl bg-white text-ink font-semibold text-sm hover:bg-lavender-100 active:scale-[0.99] transition-[transform,opacity,background-color,border-color,color,box-shadow] shadow-lg shadow-white/10"
          >
            {busy ? 'Entrando…' : 'Entrar'}
          </button>
        </form>

        <p className="mt-4 flex items-center gap-2 text-xs text-white/65">
          <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Sua senha não é guardada: ela só é usada agora, para entrar no Moodle e no GURI.
        </p>
        <p className="mt-2 text-xs opacity-65" style={{ color: 'var(--primary-fg)' }}>
          <Link data-terms-link to="/termos" className="underline underline-offset-2 hover:opacity-100">
            Termos de uso
          </Link>
        </p>

        {error ? (
          <div
            role="alert"
            className="mt-4 p-3.5 rounded-2xl bg-rose-500/20 border border-rose-400/35 text-rose-100 text-xs sm:text-sm flex items-center gap-2.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span data-login-error>{error}</span>
          </div>
        ) : null}

        {partial ? (
          <div data-login-partial className="mt-4 space-y-3">
            <div
              role="status"
              className="p-3.5 rounded-2xl bg-amber-500/20 border border-amber-400/35 text-amber-100 text-xs sm:text-sm flex items-center gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span data-login-partial-text>{partial}</span>
            </div>
            <button
              type="button"
              data-login-continue
              onClick={() => void enterApp()}
              className="w-full py-3.5 rounded-2xl bg-white text-ink font-semibold text-sm hover:bg-lavender-100 active:scale-[0.99] transition-[transform,opacity,background-color,border-color,color,box-shadow] shadow-lg shadow-white/10"
            >
              Continuar
            </button>
          </div>
        ) : null}
      </div>

      <HtmlDialog
        open={termsOpen}
        onOpenChange={(open) => {
          if (!open) setPassword('');
          setTermsOpen(open);
        }}
        backdropClassName="modal-backdrop open fixed inset-0 z-[60] flex items-center justify-center p-4"
        backdropStyle={{ background: 'var(--scrim)', backdropFilter: 'blur(8px)' }}
        panelClassName="modal-panel glass-surface relative w-full max-w-[560px] space-y-5 rounded-[14px] p-6 text-left"
        contentProps={{ 'data-terms-dialog': '', 'aria-describedby': undefined }}
      >
        <HtmlDialogTitle className="text-[18px] font-semibold">Termos de uso do faculdoug</HtmlDialogTitle>
        <div data-terms-text tabIndex={0} role="region" aria-label="Texto dos termos de uso" className="focus-ring rounded-[8px] max-h-[45vh] space-y-3 overflow-y-auto pr-1" style={{ color: 'var(--text)' }}>
          <TermsText />
        </div>
        <label className="flex items-center gap-2.5 text-[14px]">
          <input data-terms-accept type="checkbox" checked={termsChecked} onChange={(e) => setTermsChecked(e.target.checked)} />
          Li e aceito os termos de uso
        </label>
        <div className="flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            data-terms-cancel
            onClick={() => {
              setTermsOpen(false);
              setPassword('');
            }}
            className="focus-ring min-h-[44px] sm:h-10 sm:min-h-0 rounded-[10px] px-4 text-[14px] font-medium transition-opacity hover:opacity-85"
            style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text)' }}
          >
            Cancelar
          </button>
          <button
            type="button"
            data-terms-submit
            disabled={!termsChecked || busy}
            onClick={() => void send(TERMS_VERSION)}
            className="focus-ring min-h-[44px] sm:h-10 sm:min-h-0 rounded-[10px] px-4 text-[14px] font-semibold transition-opacity hover:opacity-90 disabled:opacity-50"
            style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-fg)' }}
          >
            Aceitar e entrar
          </button>
        </div>
      </HtmlDialog>

      {/* RIGHT COLUMN: GPU-Accelerated Flowing Iridescent Ribbons + Animated Floating Typography */}
      <div className="hidden md:block md:col-span-6 p-3.5">
        <div className="ribbon-stage relative w-full h-full min-h-[410px] rounded-[22px] overflow-hidden border border-white/20 shadow-inner flex items-end p-7">
          <div className="silk-ribbon silk-r1" aria-hidden="true" />
          <div className="silk-ribbon silk-r2" aria-hidden="true" />
          <div className="silk-ribbon silk-r3" aria-hidden="true" />
          <div className="silk-ribbon silk-r4" aria-hidden="true" />
          <div className="pointer-events-none absolute inset-0 bg-linear-to-t from-[#0B1221]/80 via-transparent to-transparent" />
          <div ref={ribbonTextRef} id="login-ribbon-text" className="relative z-10 text-left select-none">
            <p className="font-display text-3xl lg:text-[34px] font-extrabold tracking-tight leading-[1.08] text-white drop-shadow-[0_4px_20px_rgba(0,0,0,0.45)]">
              <span className="login-ribbon-word rw-1 login-shimmer-text">GURI</span>{' '}
              <span className="login-ribbon-word rw-2 text-white/75 font-semibold text-2xl mx-1">e</span>{' '}
              <span className="login-ribbon-word rw-3 login-shimmer-text">MOODLE,</span>
            </p>
            <p className="login-ribbon-word rw-4 mt-1.5 font-accent text-lg lg:text-xl font-medium tracking-tight text-lavender-200/95 drop-shadow-[0_2px_12px_rgba(0,0,0,0.45)]">
              em um só lugar.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Fundo do modal do design: véu escuro e aurora estática. Em `page`, ocupa a página inteira (rota /login). */
export function LoginBackdrop({
  page = false,
  onBackdropClick,
  children,
}: {
  page?: boolean;
  onBackdropClick?: () => void;
  children: ReactNode;
}) {
  return (
    <div
      id="login-modal"
      className={`${page ? 'relative min-h-svh' : 'fixed inset-0'} z-50 flex items-center justify-center p-4 sm:p-5 overflow-y-auto bg-black/70`}
      role={page ? undefined : 'dialog'}
      aria-modal={page ? undefined : true}
      aria-labelledby="login-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onBackdropClick?.();
      }}
    >
      {/* Static ambient aurora glow (no per-frame re-blur cost) */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden flex items-center justify-center">
        <div className="w-[520px] h-[520px] rounded-full bg-linear-to-tr from-[#0131CD]/35 via-[#0131CD]/25 to-[#B9FC01]/25 blur-3xl" />
      </div>
      {children}
    </div>
  );
}
