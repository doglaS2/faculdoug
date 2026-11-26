import { useGSAP } from '@gsap/react';
import { useQueryClient } from '@tanstack/react-query';
import gsap from 'gsap';
import { SplitText } from 'gsap/SplitText';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { MeshBackground } from '@/components/app/MeshBackground';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError, login } from '@/lib/api';
import { queryKeys, useSession } from '@/lib/queries';
import { glassPanel } from '@/styles/tokens';

gsap.registerPlugin(useGSAP, SplitText);

const TITLE = 'Sua faculdade inteira, num lugar só.';
const FLOATING_CARDS = [
  'Vence em 2 dias · Trabalho de Estruturas',
  'Frequência 92%',
  'Nova tarefa em Cálculo',
];

/** Mensagens exatas por código de resposta (design.md §8.5). */
export function loginErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return 'Matrícula ou senha incorretas.';
    if (err.status === 502 && err.code === 'moodle_unreachable')
      return 'Não consegui falar com o Moodle. Verifique sua internet.';
    if (err.status === 502 && err.code === 'moodle_unexpected') {
      return 'O Moodle respondeu de um jeito inesperado. Tente de novo em alguns minutos.';
    }
  }
  return 'Algo deu errado. Tente de novo.';
}

/** Painel "vidro" de §8.3, com os valores de `glassPanel` (os mesmos do teste de contraste). */
const glass = 'rounded-[14px] text-text backdrop-blur-[16px] bg-[var(--glass-bg)]';
const glassVars = {
  '--glass-light': `rgb(${glassPanel.light.rgb.join(' ')} / ${glassPanel.light.alpha})`,
  '--glass-dark': `rgb(${glassPanel.dark.rgb.join(' ')} / ${glassPanel.dark.alpha})`,
} as CSSProperties;

function Hero() {
  const scope = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion() ?? false;

  useGSAP(
    () => {
      if (reduced) return;
      const title = scope.current?.querySelector<HTMLElement>('[data-login-title]');
      if (!title) return;
      const split = SplitText.create(title, { type: 'words,chars', aria: 'auto' });
      for (const ch of split.chars) ch.setAttribute('data-split-char', '');
      gsap.from(split.chars, { opacity: 0, yPercent: 40, stagger: 0.02, duration: 0.6, ease: 'power3.out' });
      gsap.utils.toArray<HTMLElement>('[data-floating-card]', scope.current).forEach((card, i) => {
        gsap.fromTo(
          card,
          { y: -8 },
          { y: 8, duration: 4, ease: 'sine.inOut', yoyo: true, repeat: -1, delay: i * 1.3 },
        );
      });
      return () => split.revert();
    },
    { scope, dependencies: [reduced] },
  );

  return (
    <div
      ref={scope}
      style={glassVars}
      className="relative flex h-full flex-col justify-center gap-8 p-6 [--glass-bg:var(--glass-light)] lg:p-14 dark:[--glass-bg:var(--glass-dark)]"
    >
      <div className={`${glass} max-w-xl self-start px-6 py-5 lg:px-8 lg:py-7`}>
        <p className="mb-2 text-sm font-medium tracking-wide">faculdoug</p>
        <h1 data-login-title className="font-serif text-2xl lg:text-4xl">
          {TITLE}
        </h1>
      </div>
      {/* Abaixo de 1024 px a faixa tem 200 px: os cards flutuantes ficam só no desktop. */}
      <ul className="hidden flex-col gap-4 lg:flex" aria-label="Exemplos do que aparece no faculdoug">
        {FLOATING_CARDS.map((label, i) => (
          <li
            key={label}
            data-floating-card
            className={`${glass} w-fit px-4 py-3 text-sm font-medium shadow-[0_8px_24px_rgb(17_20_57/0.10)]`}
            style={{ marginLeft: `${[0, 72, 24][i]}px` }}
          >
            {label}
          </li>
        ))}
      </ul>
    </div>
  );
}

function LoginForm({ initialUsername }: { initialUsername: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [username, setUsername] = useState(initialUsername);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (initialUsername) setUsername(initialUsername);
  }, [initialUsername]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(username.trim(), password);
      await queryClient.invalidateQueries({ queryKey: queryKeys.session });
      await queryClient.invalidateQueries({ queryKey: queryKeys.syncStatus });
      await navigate('/app', { replace: true });
    } catch (err) {
      setError(loginErrorMessage(err));
      setBusy(false);
    }
  };

  return (
    <div className="w-full max-w-[400px] rounded-[14px] border border-border bg-surface p-7 shadow-card sm:p-8">
      <h2 className="text-2xl font-semibold text-text">Entrar</h2>
      <p className="mt-2 text-sm text-text-muted">
        Use sua matrícula e a senha da Unipampa — a mesma do GURI e do Moodle.
      </p>
      <form className="mt-7 flex flex-col gap-5" onSubmit={(e) => void submit(e)} noValidate>
        <div className="flex flex-col gap-2">
          <Label htmlFor="matricula">Matrícula</Label>
          <Input
            id="matricula"
            name="username"
            inputMode="numeric"
            autoComplete="username"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="h-10"
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="senha">Senha</Label>
          <div className="relative">
            <Input
              id="senha"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-10 pr-11"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
              aria-pressed={showPassword}
              className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-[10px] text-text-muted hover:text-text"
            >
              {showPassword ? (
                <EyeOff className="size-4" aria-hidden />
              ) : (
                <Eye className="size-4" aria-hidden />
              )}
            </button>
          </div>
        </div>
        {error ? (
          <p
            role="alert"
            data-login-error
            className="rounded-[10px] bg-surface-2 px-3 py-2 text-sm text-danger"
          >
            {error}
          </p>
        ) : null}
        <Button type="submit" size="lg" className="h-10 w-full text-sm" disabled={busy}>
          {busy ? 'Entrando…' : 'Entrar'}
        </Button>
      </form>
      <p className="mt-6 flex items-center gap-2 text-xs text-text-muted">
        <Lock className="size-3.5 shrink-0" aria-hidden />
        Sua senha fica só no chaveiro deste computador.
      </p>
    </div>
  );
}

/** Tela de login (design.md §8.5). Autenticado vai para /app, exceto com ?reauth=1. */
export default function LoginPage() {
  const [params] = useSearchParams();
  const reauth = params.get('reauth') === '1';
  const { data: session, isPending } = useSession();

  if (isPending) return <div className="min-h-svh bg-bg" aria-busy="true" />;
  if (session?.authenticated && !reauth) return <Navigate to="/app" replace />;

  return (
    <div className="flex min-h-svh flex-col bg-bg text-text lg:grid lg:grid-cols-[55%_45%]">
      <section
        className="relative h-[200px] shrink-0 overflow-hidden lg:h-auto lg:min-h-svh"
        aria-label="Apresentação"
      >
        <MeshBackground />
        <div className="relative h-full">
          <Hero />
        </div>
      </section>
      <main className="flex flex-1 items-center justify-center px-5 py-10 lg:px-12">
        <LoginForm initialUsername={reauth ? (session?.username ?? '') : ''} />
      </main>
    </div>
  );
}
