import { ArrowRight, CalendarClock, Copy, GitBranch, GraduationCap, LayoutDashboard, MoonStar, Sparkles, Sun } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import { useTheme } from '@/lib/theme';
import { triggerWaveThemeChange } from '@/lib/theme-wave';
import { CloudShader } from './CloudShader';
import { DashboardPreview } from './DashboardPreview';
import { CLONE_COMMAND, REPO_URL } from './demo-data';
import { useRouteStylesheet } from '@/lib/route-stylesheet';
import { LoginBackdrop, LoginPanel } from '@/routes/login/LoginPanel';
import '@/routes/login/login.css';

// Landing portada de docs/designs/landing/landingpage.html (design.md §13.4 item 7): botão de tema flutuante,
// hero com o shader de nuvens e o wordmark FACULDADE→FACULDOUG, prévia do dashboard, "unificação", open source e
// rodapé. O modal de login é o do design (item 8). Fica em chunk próprio, carregado por React.lazy.

// Classes de atraso próprias (sem colidir com `ml-*` do Tailwind) para o rolamento 3D de cada letra.
const LETTER_DELAY_CLASS = ['morph-d1', 'morph-d2', 'morph-d3', 'morph-d4'] as const;

const COMPARISON_BTN =
  'relative z-10 px-3 sm:px-4 py-2.5 rounded-full text-xs sm:text-sm font-semibold text-center whitespace-nowrap transition-colors';

const COMPARISON = {
  after: {
    banner: 'border-[#B9FC01]/50 bg-[#0A227A]/80 dark:bg-[#0C1D54]/90 text-white',
    iconBg: 'bg-[#B9FC01] text-[#0131CD]',
    title: 'Um login, uma tela, visão completa do semestre',
    desc: 'Frequência e horas do GURI aparecem lado a lado com as tarefas, os prazos e o calendário do Moodle.',
    badge: 'bg-[#B9FC01] text-[#0131CD] font-bold',
    badgeText: '1 painel unificado',
  },
  before: {
    banner: 'border-rose-300/45 bg-[#040D2E]/85 text-white',
    iconBg: 'bg-rose-500/25 text-rose-200',
    title: 'Dois portais desconectados e prazos perdidos',
    desc: 'Você abre o GURI para checar suas faltas, depois entra no Moodle disciplina por disciplina para descobrir o que vence amanhã.',
    badge: 'bg-rose-500/25 text-rose-200 border border-rose-400/40',
    badgeText: '2 sistemas separados',
  },
} as const;

function spotlightMove(e: PointerEvent<HTMLElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--mouse-x', `${e.clientX - r.left}px`);
  e.currentTarget.style.setProperty('--mouse-y', `${e.clientY - r.top}px`);
}

/** Classe `reveal` do design: revela ao entrar na viewport usando `data-revealed` para não perder visibilidade em re-render. */
function useReveal(rootRef: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const els = rootRef.current?.querySelectorAll('.reveal') ?? [];
    const show = (el: Element) => {
      el.classList.add('visible');
      el.setAttribute('data-revealed', 'true');
    };
    if (!('IntersectionObserver' in window)) {
      els.forEach(show);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            show(entry.target);
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.01 },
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
  useReveal(rootRef);
  useRouteStylesheet('.landing-root');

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
    const next = isDark ? 'light' : 'dark';
    triggerWaveThemeChange(event, () => setChoice(next), prefersReducedMotion, 540);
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

      {/* ===================== FULL-VIEWPORT CLOUD SHADER ===================== */}
      <CloudShader key="klein-lime-v3" dark={isDark} paused={loginOpen} reducedMotion={prefersReducedMotion} />

      {/* ===================== HERO WITH CLOUD SHADER ===================== */}
      <main id="topo" className="relative z-10">
        <section className="relative pt-20 pb-16 sm:pt-28 sm:pb-24 flex flex-col justify-center overflow-x-clip">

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

        {/* ===================== UNIFICAÇÃO SECTION (SOLID KLEIN BLUE BAND + ANIMATED SWITCHER) ===================== */}
        <section
          id="unificacao"
          className="relative py-16 sm:py-28 bg-[#0131CD] dark:bg-[#06133D] text-white border-y border-white/10"
        >
          <div className="max-w-5xl mx-auto px-4 sm:px-6">
            <div className="reveal flex flex-col md:flex-row md:items-end justify-between gap-5 md:gap-6 mb-8 sm:mb-12">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#B9FC01] mb-2.5 sm:mb-3">
                  Dois sistemas. Uma visão.
                </p>
                <h2 className="text-[28px] sm:text-5xl font-bold tracking-tight leading-[1.12] sm:leading-[1.1] text-white text-balance">
                  Tudo que o estudante precisa, <span className="text-[#B9FC01] block sm:inline">sem ruído.</span>
                </h2>
              </div>

              <div
                role="group"
                aria-label="Comparar experiência"
                className="relative grid grid-cols-2 w-full sm:inline-grid sm:w-auto items-center p-1 rounded-full bg-[#040D2E]/55 border border-white/15 md:self-auto shrink-0"
              >
                {(['after', 'before'] as const).map((mode) => {
                  const active = comparison === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      id={mode === 'after' ? 'mode-after-btn' : 'mode-before-btn'}
                      aria-pressed={active}
                      onClick={() => setComparison(mode)}
                      className={`${COMPARISON_BTN} ${active ? 'text-[#0131CD]' : 'text-white/80 hover:text-white'}`}
                    >
                      {active ? (
                        <motion.span
                          layoutId="comparison-pill"
                          aria-hidden="true"
                          transition={
                            prefersReducedMotion
                              ? { duration: 0 }
                              : { type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }
                          }
                          className="absolute inset-0 -z-10 rounded-full bg-[#B9FC01] shadow-[0_6px_20px_-6px_rgba(185,252,1,0.55)]"
                        />
                      ) : null}
                      <span>{mode === 'after' ? 'Com FACULDOUG' : 'Antes (2 abas)'}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="reveal mb-6 sm:mb-10 min-h-[104px]">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={comparison}
                  id="comparison-banner"
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReducedMotion ? undefined : { opacity: 0, y: -8 }}
                  transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  className={`rounded-2xl border ${comp.banner} p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 sm:gap-4`}
                >
                  <div className="flex items-start gap-3 sm:gap-3.5 min-w-0">
                    <div className={`w-10 h-10 rounded-xl ${comp.iconBg} flex items-center justify-center shrink-0`}>
                      <Sparkles className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 id="comparison-title" className="font-semibold text-base sm:text-lg text-white">
                        {comp.title}
                      </h3>
                      <p id="comparison-desc" className="text-sm text-white/80 mt-1">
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
                </motion.div>
              </AnimatePresence>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
              <article
                className="spotlight-card reveal rounded-2xl p-5 sm:p-6 !bg-white !text-[#06123B] dark:!bg-[#0B1B52] dark:!text-white !border-white/15 shadow-lg"
                onPointerMove={spotlightMove}
              >
                <div className="w-11 h-11 rounded-xl bg-[#0131CD] text-[#B9FC01] flex items-center justify-center mb-4 sm:mb-5">
                  <GraduationCap className="w-5 h-5" />
                </div>
                <h3 className="text-lg font-semibold">Frequência por cadeira</h3>
                <p className="mt-2 text-sm text-[#41517D] dark:text-[#9EB2E8] leading-relaxed">
                  Veja quantas faltas você tem em cada cadeira e saiba quando a frequência entra em risco.
                </p>
              </article>

              <article
                className="spotlight-card reveal rounded-2xl p-5 sm:p-6 !bg-white !text-[#06123B] dark:!bg-[#0B1B52] dark:!text-white !border-white/15 shadow-lg"
                onPointerMove={spotlightMove}
              >
                <div className="w-11 h-11 rounded-xl bg-[#B9FC01] text-[#0131CD] flex items-center justify-center mb-4 sm:mb-5">
                  <CalendarClock className="w-5 h-5" />
                </div>
                <h3 className="text-lg font-semibold">Prazos e Calendário</h3>
                <p className="mt-2 text-sm text-[#41517D] dark:text-[#9EB2E8] leading-relaxed">
                  Sua semana inteira organizada com as tarefas e os prazos do Moodle, dia a dia.
                </p>
              </article>

              <article
                className="spotlight-card reveal rounded-2xl p-5 sm:p-6 !bg-white !text-[#06123B] dark:!bg-[#0B1B52] dark:!text-white !border-white/15 shadow-lg"
                onPointerMove={spotlightMove}
              >
                <div className="w-11 h-11 rounded-xl bg-[#0131CD] text-white flex items-center justify-center mb-4 sm:mb-5">
                  <LayoutDashboard className="w-5 h-5" />
                </div>
                <h3 className="text-lg font-semibold">Visão geral real</h3>
                <p className="mt-2 text-sm text-[#41517D] dark:text-[#9EB2E8] leading-relaxed">
                  Tudo que importa em um painel rápido, bonito e sem precisar ficar caçando menus antigos.
                </p>
              </article>
            </div>
          </div>
        </section>

        {/* ===================== OPEN SOURCE CTA ===================== */}
        <section id="open-source" className="py-16 sm:py-28">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 text-center reveal">
            <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#0131CD] text-[#B9FC01] font-mono text-xs font-semibold mb-5 sm:mb-6">
              <GitBranch className="w-3.5 h-3.5 shrink-0" />
              <span>Open Source · Feito por doglaS2</span>
            </span>

            <h2 className="text-[28px] sm:text-5xl md:text-6xl font-extrabold tracking-tight leading-[1.1] sm:leading-[1.08] text-balance">
              Simples de usar. <span className="purple-highlight block">Pronto para evoluir.</span>
            </h2>

            <p className="mt-4 sm:mt-5 max-w-xl mx-auto text-[15px] sm:text-lg text-[#41517D] dark:text-[#9EB2E8] leading-relaxed text-balance">
              Clone a base, conecte suas rotas do GURI e Moodle e tenha sua faculdade inteira em um painel rápido e moderno.
            </p>

            <div className="mt-7 sm:mt-8 w-full min-w-0 max-w-xl mx-auto rounded-2xl bg-[#040D2E] border border-[#0131CD]/25 dark:border-[#B9FC01]/25 text-white p-2 pl-3.5 sm:pl-4 flex items-center justify-between gap-2.5 sm:gap-3 shadow-xl">
              <code id="clone-cmd" className="font-mono text-xs sm:text-sm text-white/90 truncate text-left min-w-0 flex-1">
                {CLONE_COMMAND}
              </code>
              <button
                id="copy-cmd-btn"
                type="button"
                onClick={copyCommand}
                className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl bg-[#B9FC01] hover:brightness-95 text-[#0131CD] text-xs sm:text-sm font-bold shrink-0 transition-[filter]"
              >
                <Copy className="w-3.5 h-3.5" />
                <span id="copy-cmd-label">{copied ? 'Copiado!' : 'Copiar'}</span>
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* ===================== ARCHITECTURAL FOOTER ===================== */}
      <footer className="relative z-10 bg-[#0131CD] dark:bg-[#06133D] text-white border-t border-white/15">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-12 pb-[calc(2.5rem+env(safe-area-inset-bottom))] sm:py-14">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-8 pb-8 border-b border-white/15">
            <div className="space-y-2.5 max-w-md">
              <p className="font-display text-2xl font-extrabold tracking-tight">
                FACUL<span className="text-[#B9FC01]">DOUG</span>
              </p>
              <p className="text-sm text-white/80 leading-relaxed">
                GURI e Moodle reunidos em um só painel para acompanhar prazos, frequência, horas complementares e calendário.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <a
                href="#topo"
                className="inline-flex min-h-[40px] items-center rounded-full border border-white/25 px-4 text-xs font-medium text-white/90 hover:border-[#B9FC01] hover:text-[#B9FC01] transition-colors"
              >
                Início
              </a>
              <a
                href="#unificacao"
                className="inline-flex min-h-[40px] items-center rounded-full border border-white/25 px-4 text-xs font-medium text-white/90 hover:border-[#B9FC01] hover:text-[#B9FC01] transition-colors"
              >
                Unificação
              </a>
              <a
                href="#open-source"
                className="inline-flex min-h-[40px] items-center rounded-full border border-white/25 px-4 text-xs font-medium text-white/90 hover:border-[#B9FC01] hover:text-[#B9FC01] transition-colors"
              >
                Open Source
              </a>
              <button
                type="button"
                onClick={() => setLoginOpen(true)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#B9FC01] px-4 text-xs font-bold text-[#0131CD] hover:brightness-95 transition-[filter]"
              >
                <span>Entrar</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="pt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-white/80">
            <p>
              Desenvolvido por
              <a
                href={REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="ml-1 font-semibold font-mono text-[#B9FC01] hover:underline underline-offset-4 transition-colors"
              >
                faculdoug
              </a>
            </p>
            <p data-disclaimer>
              Projeto independente de um aluno. Não é um sistema oficial da Unipampa.
            </p>
          </div>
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
