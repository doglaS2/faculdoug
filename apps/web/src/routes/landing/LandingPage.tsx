import { ArrowRight, CalendarClock, Copy, GitBranch, GraduationCap, LayoutDashboard, MoonStar, Sparkles, Sun } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import { useTheme } from '@/lib/theme';
import { CloudShader } from './CloudShader';
import { DashboardPreview } from './DashboardPreview';
import { CLONE_COMMAND, REPO_URL } from './demo-data';
import { LoginBackdrop, LoginPanel } from './LoginPanel';
import { useLandingStylesheet } from './useLandingStylesheet';
import './landing.css';

// Landing portada de docs/designs/landing/landingpage.html (design.md §13.4 item 7): botão de tema flutuante,
// hero com o shader de nuvens e o wordmark FACULDADE→FACULDOUG, prévia do dashboard, "unificação", open source e
// rodapé. O modal de login é o do design (item 8). Fica em chunk próprio, carregado por React.lazy.

type ViewTransitionDocument = Document & {
  startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> };
};

// Classes de atraso próprias (sem colidir com `ml-*` do Tailwind) para o rolamento 3D de cada letra.
const LETTER_DELAY_CLASS = ['morph-d1', 'morph-d2', 'morph-d3', 'morph-d4'] as const;

const COMPARISON_ACTIVE =
  'px-3 sm:px-4 py-2 rounded-full text-xs sm:text-sm font-medium text-center whitespace-nowrap bg-ink text-white dark:bg-white dark:text-ink transition-all';
const COMPARISON_IDLE =
  'px-3 sm:px-4 py-2 rounded-full text-xs sm:text-sm font-medium text-center whitespace-nowrap text-neutral-600 dark:text-neutral-300 hover:text-ink dark:hover:text-white transition-all';

const COMPARISON = {
  after: {
    banner: 'border-lavender-500/30 bg-lavender-500/10',
    title: 'Um login, uma tela, visão completa do semestre',
    desc: 'Frequência e horas do GURI aparecem lado a lado com as tarefas, os prazos e o calendário do Moodle.',
    badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
    badgeText: '1 painel unificado',
  },
  before: {
    banner: 'border-rose-500/30 bg-rose-500/10',
    title: 'Dois portais desconectados e prazos perdidos',
    desc: 'Você abre o GURI para checar suas faltas, depois entra no Moodle disciplina por disciplina para descobrir o que vence amanhã.',
    badge: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
    badgeText: '2 sistemas separados',
  },
} as const;

function spotlightMove(e: PointerEvent<HTMLElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--mouse-x', `${e.clientX - r.left}px`);
  e.currentTarget.style.setProperty('--mouse-y', `${e.clientY - r.top}px`);
}

/** Classe `reveal` do design: some até entrar na viewport. */
function useReveal(rootRef: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const els = rootRef.current?.querySelectorAll('.reveal') ?? [];
    if (!('IntersectionObserver' in window)) {
      els.forEach((el) => el.classList.add('visible'));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12 },
    );
    els.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [rootRef]);
}

export default function LandingPage() {
  const rootRef = useRef<HTMLDivElement>(null);
  const prefersReducedMotion = useReducedMotion() ?? false;
  const { resolved, setChoice } = useTheme();
  const isDark = resolved === 'dark';
  const [loginOpen, setLoginOpen] = useState(false);
  const [morphed, setMorphed] = useState(prefersReducedMotion);
  const [comparison, setComparison] = useState<'after' | 'before'>('after');
  const [copied, setCopied] = useState(false);
  const morphTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const themeTransitioning = useRef(false);
  useReveal(rootRef);
  useLandingStylesheet();

  useEffect(() => {
    document.documentElement.classList.add('scroll-smooth');
    return () => document.documentElement.classList.remove('scroll-smooth');
  }, []);

  // Wordmark: FACULDADE ↔ FACULDOUG em laço (1,4 s no início; 3,2 s em FACULDOUG e 2,2 s em FACULDADE).
  // Com movimento reduzido, fica parado em FACULDOUG.
  const scheduleNextMorph = (isDoug: boolean) => {
    if (morphTimer.current) clearTimeout(morphTimer.current);
    morphTimer.current = setTimeout(
      () => {
        setMorphed(!isDoug);
        scheduleNextMorph(!isDoug);
      },
      isDoug ? 3200 : 2200,
    );
  };
  useEffect(() => {
    if (prefersReducedMotion) {
      setMorphed(true);
      return;
    }
    morphTimer.current = setTimeout(() => {
      setMorphed(true);
      scheduleNextMorph(true);
    }, 1400);
    return () => {
      if (morphTimer.current) clearTimeout(morphTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefersReducedMotion]);

  const toggleWordmark = () => {
    if (prefersReducedMotion) return;
    const next = !morphed;
    setMorphed(next);
    scheduleNextMorph(next);
  };

  const toggleTheme = (event: MouseEvent<HTMLButtonElement>) => {
    if (themeTransitioning.current) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const endRadius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    const next = isDark ? 'light' : 'dark';
    const doc = document as ViewTransitionDocument;

    if (prefersReducedMotion) {
      setChoice(next);
      return;
    }
    if (typeof doc.startViewTransition === 'function') {
      themeTransitioning.current = true;
      document.documentElement.classList.add('theme-switching');
      const transition = doc.startViewTransition(() => setChoice(next));
      transition.ready
        .then(() => {
          document.documentElement.animate(
            { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${endRadius}px at ${x}px ${y}px)`] },
            { duration: 540, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', pseudoElement: '::view-transition-new(root)' },
          );
        })
        .catch(() => {});
      void transition.finished.finally(() => {
        document.documentElement.classList.remove('theme-switching');
        themeTransitioning.current = false;
      });
      return;
    }
    const wave = document.createElement('div');
    wave.className = 'theme-wave-fallback';
    wave.style.background = next === 'dark' ? '#07070C' : '#F8F8FB';
    rootRef.current?.appendChild(wave);
    const anim = wave.animate(
      [
        { clipPath: `circle(0px at ${x}px ${y}px)`, opacity: 0.95 },
        { clipPath: `circle(${endRadius}px at ${x}px ${y}px)`, opacity: 0.95 },
      ],
      { duration: 480, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
    );
    anim.onfinish = () => {
      setChoice(next);
      wave.animate([{ opacity: 0.95 }, { opacity: 0 }], { duration: 180 }).onfinish = () => wave.remove();
    };
  };

  useEffect(() => {
    if (!loginOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLoginOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [loginOpen]);

  const copyCommand = () => {
    const done = () => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    };
    const fallback = () => {
      const textarea = document.createElement('textarea');
      textarea.value = CLONE_COMMAND;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
      } catch {
        // sem área de transferência
      }
      document.body.removeChild(textarea);
      done();
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(CLONE_COMMAND).then(done).catch(fallback);
    else fallback();
  };

  const comp = COMPARISON[comparison];

  return (
    <div
      ref={rootRef}
      data-landing
      className="landing-root min-h-svh antialiased selection:bg-lavender-500/30 selection:text-lavender-600 dark:selection:text-lavender-200"
    >
      {/* ===================== FLOATING THEME TOGGLE (NO NAVBAR / NO HEADER) ===================== */}
      <div className="fixed top-[max(1rem,env(safe-area-inset-top))] right-4 sm:top-6 sm:right-6 z-40">
        <button
          id="theme-toggle"
          type="button"
          aria-label="Alternar modo escuro"
          title="Alternar tema"
          onClick={toggleTheme}
          className="uiverse-theme-btn"
        >
          {isDark ? (
            <span id="icon-sun" className="flex items-center justify-center text-amber-300">
              <Sun className="w-5 h-5" />
            </span>
          ) : (
            <span id="icon-moon" className="flex items-center justify-center">
              <MoonStar className="w-5 h-5" />
            </span>
          )}
        </button>
      </div>

      {/* ===================== HERO WITH CLOUD SHADER ===================== */}
      <main id="topo">
        <section className="relative pt-20 pb-16 sm:pt-28 sm:pb-24 flex flex-col justify-center overflow-x-clip">
          <CloudShader dark={isDark} paused={loginOpen} reducedMotion={prefersReducedMotion} />

          <div className="relative z-10 w-full max-w-5xl mx-auto px-4 sm:px-6 text-center">
            {/* ELEGANT 3D KINETIC WORDMARK: FACULDADE -> FACULDOUG */}
            <div className="flex flex-col items-center justify-center">
              <h1
                id="hero-wordmark"
                title="Clique para alternar FACULDADE ↔ FACULDOUG"
                className={`wordmark-wrap ${morphed ? 'wordmark-morphed' : ''}`}
                aria-label="FACULDOUG"
                onClick={toggleWordmark}
              >
                <span className="wordmark-base text-ink dark:text-white">FACUL</span>
                <span className="morph-suffix-wrap">
                  {(
                    [
                      ['D', 'D'],
                      ['O', 'A'],
                      ['U', 'D'],
                      ['G', 'E'],
                    ] as const
                  ).map(([next, old], i) => (
                    <span key={i} className={`wordmark-base morph-letter ${LETTER_DELAY_CLASS[i]}`}>
                      <span className="morph-letter-sizer" aria-hidden="true">
                        {next}
                      </span>
                      <span className="morph-old text-ink dark:text-white" aria-hidden="true">
                        {old}
                      </span>
                      <span className="morph-new">{next}</span>
                    </span>
                  ))}
                </span>
              </h1>
            </div>

            <p className="mt-6 sm:mt-7 text-[22px] sm:text-4xl md:text-[46px] tracking-[-0.03em] leading-[1.16] sm:leading-[1.14] font-bold text-ink dark:text-white text-balance">
              Uma visão geral e completa <span className="purple-highlight block sm:inline">de tudo que o estudante precisa.</span>
            </p>

            <p className="mt-4 sm:mt-5 max-w-2xl mx-auto text-[15px] sm:text-lg text-neutral-600 dark:text-neutral-300 leading-relaxed text-balance">
              <strong className="text-ink dark:text-white">GURI e Moodle reunidos em um só sistema.</strong> Acompanhe prazos,
              frequência, horas complementares e o calendário de entregas sem trocar de aba.
            </p>

            <div className="mt-7 sm:mt-8 flex items-center justify-center">
              <button id="open-login-hero" type="button" data-open-login onClick={() => setLoginOpen(true)} className="uiverse-glow-btn">
                <span className="uiverse-glow-btn-inner px-8! py-3.5! text-sm! sm:text-base!">
                  <span>Entrar no sistema</span>
                  <ArrowRight className="w-4 h-4 text-lavender-400" />
                </span>
              </button>
            </div>
          </div>

          {/* ===================== DASHBOARD PREVIEW ===================== */}
          <DashboardPreview />
        </section>

        {/* ===================== UNIFICAÇÃO SECTION (SPOTLIGHT CARDS) ===================== */}
        <section
          id="unificacao"
          className="py-14 sm:py-28 border-t border-black/[0.06] dark:border-white/[0.07]"
          style={{ backgroundColor: 'var(--bg-section-alt)' }}
        >
          <div className="max-w-5xl mx-auto px-4 sm:px-6">
            <div className="reveal flex flex-col md:flex-row md:items-end justify-between gap-5 md:gap-6 mb-8 sm:mb-12">
              <div className="min-w-0">
                <p className="font-mono text-xs uppercase tracking-widest text-lavender-600 dark:text-lavender-400 mb-2.5 sm:mb-3">
                  Dois sistemas. Uma visão.
                </p>
                <h2 className="text-[28px] sm:text-5xl font-bold tracking-tight leading-[1.12] sm:leading-[1.1] text-balance">
                  Tudo que o estudante precisa, <span className="purple-highlight block sm:inline">sem ruído.</span>
                </h2>
              </div>

              <div className="grid grid-cols-2 w-full sm:inline-flex sm:w-auto items-center p-1 rounded-full bg-black/[0.06] dark:bg-white/[0.08] border border-black/[0.08] dark:border-white/10 md:self-auto shrink-0">
                <button
                  type="button"
                  id="mode-after-btn"
                  onClick={() => setComparison('after')}
                  className={comparison === 'after' ? COMPARISON_ACTIVE : COMPARISON_IDLE}
                >
                  Com FACULDOUG
                </button>
                <button
                  type="button"
                  id="mode-before-btn"
                  onClick={() => setComparison('before')}
                  className={comparison === 'before' ? COMPARISON_ACTIVE : COMPARISON_IDLE}
                >
                  Antes (2 abas)
                </button>
              </div>
            </div>

            <div
              id="comparison-banner"
              className={`reveal mb-6 sm:mb-10 rounded-2xl border ${comp.banner} p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 sm:gap-4 transition-all`}
            >
              <div className="flex items-start gap-3 sm:gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-lavender-500/20 text-lavender-600 dark:text-lavender-300 flex items-center justify-center shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 id="comparison-title" className="font-semibold text-base sm:text-lg">
                    {comp.title}
                  </h3>
                  <p id="comparison-desc" className="text-sm text-neutral-600 dark:text-neutral-300 mt-1">
                    {comp.desc}
                  </p>
                </div>
              </div>
              <span
                id="comparison-badge"
                className={`font-mono text-xs px-3 py-1.5 rounded-full ${comp.badge} self-start sm:self-center shrink-0`}
              >
                {comp.badgeText}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
              <article className="spotlight-card reveal rounded-2xl p-5 sm:p-6" onPointerMove={spotlightMove}>
                <div className="w-11 h-11 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 flex items-center justify-center mb-4 sm:mb-5">
                  <GraduationCap className="w-5 h-5" />
                </div>
                <h3 className="text-lg font-semibold">Frequência por cadeira</h3>
                <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  Veja quantas faltas você tem em cada cadeira e saiba quando a frequência entra em risco.
                </p>
              </article>

              <article className="spotlight-card reveal rounded-2xl p-5 sm:p-6" onPointerMove={spotlightMove}>
                <div className="w-11 h-11 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-300 flex items-center justify-center mb-4 sm:mb-5">
                  <CalendarClock className="w-5 h-5" />
                </div>
                <h3 className="text-lg font-semibold">Prazos e Calendário</h3>
                <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  Sua semana inteira organizada com as tarefas e os prazos do Moodle, dia a dia.
                </p>
              </article>

              <article className="spotlight-card reveal rounded-2xl p-5 sm:p-6" onPointerMove={spotlightMove}>
                <div className="w-11 h-11 rounded-xl bg-lavender-500/15 text-lavender-600 dark:text-lavender-300 flex items-center justify-center mb-4 sm:mb-5">
                  <LayoutDashboard className="w-5 h-5" />
                </div>
                <h3 className="text-lg font-semibold">Visão geral real</h3>
                <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  Tudo que importa em um painel rápido, bonito e sem precisar ficar caçando menus antigos.
                </p>
              </article>
            </div>
          </div>
        </section>

        {/* ===================== OPEN SOURCE CTA ===================== */}
        <section id="open-source" className="py-14 sm:py-28 border-t border-black/[0.06] dark:border-white/[0.07]">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 text-center reveal">
            <span className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-lavender-100 dark:bg-lavender-500/15 border border-lavender-200 dark:border-lavender-500/30 font-mono text-xs text-lavender-700 dark:text-lavender-300 mb-5 sm:mb-6">
              <GitBranch className="w-3.5 h-3.5 shrink-0" />
              <span>Open Source · Feito por doglaS2</span>
            </span>

            <h2 className="text-[28px] sm:text-5xl md:text-6xl font-extrabold tracking-tight leading-[1.1] sm:leading-[1.08] text-balance">
              Simples de usar. <span className="purple-highlight block">Pronto para evoluir.</span>
            </h2>

            <p className="mt-4 sm:mt-5 max-w-xl mx-auto text-[15px] sm:text-lg text-neutral-600 dark:text-neutral-300 leading-relaxed text-balance">
              Clone a base, conecte suas rotas do GURI e Moodle e tenha sua faculdade inteira em um painel rápido e moderno.
            </p>

            <div className="mt-7 sm:mt-8 w-full min-w-0 max-w-xl mx-auto rounded-2xl bg-ink dark:bg-[#12121F] border border-black/10 dark:border-white/10 text-white p-2 pl-3.5 sm:pl-4 flex items-center justify-between gap-2.5 sm:gap-3 shadow-xl shadow-lavender-600/10">
              <code id="clone-cmd" className="font-mono text-xs sm:text-sm text-neutral-200 truncate text-left min-w-0 flex-1">
                {CLONE_COMMAND}
              </code>
              <button
                id="copy-cmd-btn"
                type="button"
                onClick={copyCommand}
                className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl bg-lavender-600 hover:bg-lavender-500 text-white text-xs sm:text-sm font-medium shrink-0 transition-colors"
              >
                <Copy className="w-3.5 h-3.5" />
                <span id="copy-cmd-label">{copied ? 'Copiado!' : 'Copiar'}</span>
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* ===================== MINIMAL FOOTER ===================== */}
      <footer className="border-t border-black/[0.06] dark:border-white/[0.07] pt-8 pb-[calc(2.25rem+env(safe-area-inset-bottom))] sm:py-9">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 flex flex-col items-center justify-center gap-2 text-center">
          <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400">
            Desenvolvido por
            <a
              href={REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="ml-1 font-semibold font-mono text-lavender-600 dark:text-lavender-400 hover:underline underline-offset-4 transition-colors"
            >
              faculdoug
            </a>
          </p>
          <p data-disclaimer className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400">
            Projeto independente de um aluno. Não é um sistema oficial da Unipampa.
          </p>
        </div>
      </footer>

      {/* ===================== APPLE LIQUID GLASS + ANIMATED SPLIT LOGIN MODAL ===================== */}
      {loginOpen ? (
        <LoginBackdrop onBackdropClick={() => setLoginOpen(false)}>
          <LoginPanel onClose={() => setLoginOpen(false)} />
        </LoginBackdrop>
      ) : null}
    </div>
  );
}
