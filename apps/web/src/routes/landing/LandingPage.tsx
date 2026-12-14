import './engine/scrollcraft.css'
import './landing.css'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { Link } from 'react-router'
import { ArrowRight, BookOpen, Bell, Calendar, Check, Clock, FileText, GitBranch, House, Inbox, Library, NotebookPen, Search } from 'lucide-react'
import './engine/scrollcraft.js'
import { useScrollStory } from './useScrollStory'
import { SceneCalendario, SceneGrade, SceneInicio, SceneLogins } from './SemScenes'
import Backdrop from './Backdrop'
import { useRouteStylesheet } from '../../lib/route-stylesheet'

import { BentoCard, BentoGrid } from './components/magicui/bento-grid'
import { MagicCard } from './components/magicui/magic-card'
import { NumberTicker } from './components/magicui/number-ticker'
import BlurText from './components/reactbits/BlurText'
import CountUp from './components/reactbits/CountUp'
import GlareHover from './components/reactbits/GlareHover'
import SpotlightCard from './components/reactbits/SpotlightCard'
import { GlowingEffect } from './components/aceternity/glowing-effect'
import { TextGenerateEffect } from './components/aceternity/text-generate-effect'

declare global {
  interface Window {
    ScrollCraft: { mount: (root: Element) => { destroy: () => void }; reduce: boolean }
  }
}

/* Cores de componente: só tokens do app (tokens.css, design-glass.css, landing.css). */
const PRIMARY = '#0131CD'
const LIME = '#B9FC01'

const CARD = 'card p-5! rounded-[20px]!'

/* Os atos da página, para o trilho de progresso que serpenteia pela linha entre os dois lados */
const ACTS = [
  { id: 'abertura', short: 'Abertura', long: 'Abertura' },
  { id: 'inicio', short: 'Início', long: 'Início' },
  { id: 'grade', short: 'Grade', long: 'Grade curricular' },
  { id: 'travessia', short: 'Menu', long: 'Tudo no mesmo lugar' },
  { id: 'calendario', short: 'Calendário', long: 'Calendário e Biblioteca' },
  { id: 'entrar', short: 'Entrar', long: 'Entrar' },
]

/* Os sistemas que giram em volta de quem estuda, cada um na sua órbita */
const ORBIT = ['GURI · Frequência', 'Moodle · Prazos', 'Gmail', 'Pergamum', 'Cardápio do RU', 'Google Agenda', 'GURI · Grade', 'Google Chat', 'Moodle · Entregas', 'GURI · Horas']

const TABS: { label: string; to: string }[] = [
  { label: 'GURI · Frequência', to: 'cadeiras' },
  { label: 'Moodle · Prazos', to: 'calendario' },
  { label: 'GURI · Grade', to: 'grade' },
  { label: 'Gmail', to: 'caixa' },
  { label: 'Google Chat', to: 'caixa' },
  { label: 'Google Agenda', to: 'calendario' },
  { label: 'Cardápio do RU', to: 'calendario' },
  { label: 'Pergamum', to: 'biblioteca' },
  { label: 'GURI · Horas', to: 'horas' },
]

const MENU = [
  { k: null, label: 'Início', Icon: House },
  { k: 'cadeiras', label: 'Cadeiras', Icon: BookOpen },
  { k: 'calendario', label: 'Calendário', Icon: Calendar },
  { k: 'caixa', label: 'Caixa de entrada', Icon: Inbox },
  { k: 'grade', label: 'Grade curricular', Icon: GitBranch },
  { k: 'horas', label: 'Horas', Icon: Clock },
  { k: 'biblioteca', label: 'Biblioteca', Icon: Library },
  { k: null, label: 'Notificações', Icon: Bell },
]

const FEATURES = [
  { name: 'Início', Icon: House, description: 'O prazo mais próximo, a frequência de cada cadeira, as horas complementares e a semana', className: 'col-span-2' },
  { name: 'Cadeiras', Icon: BookOpen, description: 'Conteúdos, tarefas e frequência de cada cadeira, com entrega de trabalhos pelo app', className: 'col-span-2' },
  { name: 'Calendário', Icon: Calendar, description: 'Prazos, anotações e o cardápio do RU', className: 'col-span-1' },
  { name: 'Caixa de entrada', Icon: Inbox, description: 'E-mail e chat da Unipampa', className: 'col-span-1' },
  { name: 'Grade curricular', Icon: GitBranch, description: 'O que você já cursou, o que está cursando e o que cada cadeira tranca', className: 'col-span-2' },
  { name: 'Horas', Icon: Clock, description: 'Horas complementares por grupo', className: 'col-span-1' },
  { name: 'Biblioteca', Icon: Library, description: 'O acervo do Pergamum', className: 'col-span-1' },
  { name: 'Notificações', Icon: Bell, description: 'Avisos de prazos e novidades do Moodle', className: 'col-span-2' },
]

function Tag({ children }: { children: string }) {
  return <span className="tag" aria-hidden="true">{children}</span>
}

type FlyItem = { id: string; label: string; Icon?: typeof FileText }
const flyFace = ({ label, Icon }: FlyItem) => (<>{Icon ? <Icon className="ic" strokeWidth={1.8} /> : <i className="fav" />}{label}</>)

/** Uma aba que sai do lado Sem e entra num cartão do lado Com. A doca marca a partida; o .flyer é quem voa. */
function Dock({ items }: { items: FlyItem[] }) {
  return (
    <div className="dock" aria-hidden="true">
      {items.map((it) => <span key={it.id} className="chip fly-src" data-fly={it.id}>{flyFace(it)}</span>)}
    </div>
  )
}
function Flyers({ items }: { items: (FlyItem & { at: string })[] }) {
  return (
    <div className="fly-layer" aria-hidden="true">
      {items.map((it) => <span key={it.id} className="chip flyer" data-fly={it.id} data-at={it.at}>{flyFace(it)}</span>)}
    </div>
  )
}

const pl = (n: number) => ({ ['--pl' as string]: n }) as React.CSSProperties

export default function LandingPage() {
  const rootRef = useRef<HTMLDivElement>(null)
  useRouteStylesheet('html.sc-landing')
  useLayoutEffect(() => {
    document.documentElement.classList.add('sc-landing')
    return () => document.documentElement.classList.remove('sc-landing')
  }, [])
  useEffect(() => {
    const sc = window.ScrollCraft.mount(rootRef.current!)
    return () => sc.destroy()
  }, [])
  useScrollStory()

  const go = (href: string) => (e: React.MouseEvent) => {
    e.preventDefault()
    document.querySelector(href)?.scrollIntoView({ behavior: 'smooth' })
  }

  return (
    <div ref={rootRef} data-landing>
      {/* Fundo: um plano fixo por lado, contínuo da primeira à última seção, com as auroras e os fios */}
      <Backdrop />

      {/* O trilho de progresso serpenteia pela linha entre os dois lados: em cada ato ele desce primeiro
          pelo lado escuro (o jeito de hoje) e cruza para o lado claro (o jeito do faculdoug). O caminho
          corre para cima com a rolagem e a conta fica na altura do meio, indo de um lado para o outro.
          As paradas são os atos e levam a eles. */}
      <nav className="divider" aria-label="Progresso da página">
        <i className="divider__line" aria-hidden="true" />
        <div className="rail">
          <svg className="rail__defs" aria-hidden="true">
            <defs>
              <linearGradient id="rail-todo" gradientUnits="userSpaceOnUse" x1="-1" y1="0" x2="1" y2="0"><stop offset="0.5" className="rail-todo-l" /><stop offset="0.5" className="rail-todo-r" /></linearGradient>
              <linearGradient id="rail-done" gradientUnits="userSpaceOnUse" x1="-1" y1="0" x2="1" y2="0"><stop offset="0.5" className="rail-done-l" /><stop offset="0.5" className="rail-done-r" /></linearGradient>
            </defs>
          </svg>
          <div className="rail__clip rail__clip--todo" aria-hidden="true"><svg className="rail__flow rail__path"><path /></svg></div>
          <div className="rail__clip rail__clip--done" aria-hidden="true"><svg className="rail__flow rail__path"><path /></svg></div>
          <div className="rail__flow rail__stops">
            {ACTS.map((a, i) => (
              <a key={a.id} className="rail__stop" href={`#${a.id}`} data-short={a.short} style={{ ['--i' as string]: i }} onClick={go(`#${a.id}`)} aria-label={`Ir para ${a.long}`}><span aria-hidden="true">{a.long}</span></a>
            ))}
            <i className="rail__end" aria-hidden="true" />
          </div>
          <div className="rail__puck num" aria-hidden="true"><b data-rail-n>1</b><Check className="rail__check" strokeWidth={3} /></div>
        </div>
      </nav>

      {/* No celular os lados empilham e não há linha do meio: o progresso vira uma barra no topo */}
      <div className="mrail num" aria-hidden="true">
        <i className="mrail__fill" />
      </div>

      <main id="topo">
        {/* 1 · Abertura */}
        <section id="abertura" data-sc-act="pin" data-sc-span="1.5" aria-label="Abertura">
          <div data-sc-stage className="split hero" style={{ ['--pl-o' as string]: 0 }}>
            <div className="side sem">
              <Tag>sem</Tag>
              <div className="pl" style={pl(50)}>
                <div data-sc-cue="0 0.8 0">
                  <p className="display hero-sem">GURI numa aba. Moodle na outra.</p>
                  <p className="lede">E ainda o e-mail, a agenda, o chat, o Pergamum e o cardápio do RU, cada um no seu canto.</p>
                </div>
              </div>
              <div className="orbit" aria-hidden="true">
                <i className="orbit__ring" />
                <i className="orbit__ring" />
                <span className="orbit__you"><i />você</span>
                {ORBIT.map((l, i) => (
                  <span key={l} className={`chip orb${i >= 6 ? ' hide-sm' : ''}`}><i className="fav" />{l}</span>
                ))}
              </div>
            </div>
            <div className="side com">
              <Tag>com</Tag>
              <div className="pl" style={pl(90)}>
                <div data-sc-cue="0 0.8 0">
                  <p className="eyebrow"><i aria-hidden="true" />Para quem estuda na Unipampa</p>
                  <h1 className="display hero-h1">O semestre numa tela só</h1>
                  <TextGenerateEffect className="lede" duration={0.6} words="Frequência, prazos, entregas, horas complementares e a grade curricular, lado a lado." />
                  <div className="hero-actions">
                    <Link className="btn-primary btn-primary--lg" to="/login" data-open-login="hero">Entrar<ArrowRight strokeWidth={2} aria-hidden="true" /></Link>
                    <span className="hero-note">A senha não é guardada</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2 · Início */}
        <section id="inicio" data-sc-act="pin" data-sc-span="2.6" aria-label="Início">
          <div data-sc-stage className="split">
            <div className="side sem">
              <Tag>sem</Tag>
              <div className="pl" style={pl(-60)}>
                <div className="argument">
                  <p data-sc-cue="0 0.34 0 0.12">Abrir o GURI, achar a cadeira, <span className="hl">contar as faltas</span>.</p>
                  <p data-sc-cue="0.34 0.67 0.12 0.12">Entrar no Moodle cadeira por cadeira para ver <span className="hl">o que vence amanhã</span>.</p>
                  <p data-sc-cue="0.67 1 0.12 0.06">Repetir tudo <span className="hl">na semana seguinte</span>.</p>
                </div>
              </div>
              <SceneInicio />
              <Dock items={[{ id: 'freq', label: 'GURI · Frequência' }, { id: 'prazo', label: 'Moodle · Prazos' }]} />
            </div>
            <div className="side com">
              <Tag>com</Tag>
              <div className="pl" style={pl(40)}>
                <BlurText text="Início" className="display h-sec" animateBy="letters" delay={40} />
                <p className="lede">O prazo mais próximo, a frequência de cada cadeira, as horas complementares e a semana.</p>
              </div>
              <div className="pl" style={pl(110)}>
              <div className="mock" aria-label="Ilustração do Início com dados fictícios">
                <div className="wide" data-fly-dst="prazo">
                  <SpotlightCard theme="light" spotlightColor={PRIMARY} className={CARD}>
                    <p className="card-title"><span>Prazo mais próximo</span><span>seg · Moodle</span></p>
                    <div className="deadline"><strong>Diagrama de Classes (UML)</strong><span className="when">23:59</span></div>
                    <p className="fine">Análise e Projeto de Software · entrega pelo app</p>
                  </SpotlightCard>
                </div>
                <div data-fly-dst="freq">
                  <SpotlightCard theme="light" spotlightColor={PRIMARY} className={`${CARD} h-full`}>
                    <p className="card-title"><span>Frequência</span></p>
                    <div className="freq">
                      {[
                        ['Análise e Projeto de Software', 94, false],
                        ['Programação Orientada a Objetos', 90, false],
                        ['Projeto Integrador IV', 83, true],
                      ].map(([name, pct, warn]) => (
                        <div className="freq__row" key={name as string}>
                          <span className="freq__name">{name}</span>
                          <span className="freq__pct num"><NumberTicker value={pct as number} className="text-ink" />%</span>
                          <span className={`bar${warn ? ' bar--warn' : ''}`} style={{ ['--f' as string]: (pct as number) / 100 }}><i /></span>
                        </div>
                      ))}
                    </div>
                  </SpotlightCard>
                </div>
                <SpotlightCard theme="light" spotlightColor={PRIMARY} className={`${CARD} hide-sm`}>
                  <p className="card-title"><span>Horas complementares</span></p>
                  <div className="hours-ring">
                    <svg viewBox="0 0 120 120" aria-hidden="true"><circle className="track" cx="60" cy="60" r="50" /><circle className="val" cx="60" cy="60" r="50" pathLength={1} /></svg>
                    <div className="ring__fig"><b className="num"><CountUp to={210} duration={1.6} /> h</b><span className="of">de 240 h</span></div>
                  </div>
                  <div className="legend">
                    <span><i className="dot bg-primary" />ACG <b className="num">120</b></span>
                    <span><i className="dot bg-lav-300" />ACEE <b className="num">60</b></span>
                    <span><i className="dot bg-accent" />Pesquisa <b className="num">30</b></span>
                  </div>
                </SpotlightCard>
              </div>
              <p className="fine">Ilustração com dados fictícios</p>
              </div>
            </div>
            <Flyers items={[{ id: 'freq', label: 'GURI · Frequência', at: '0.06 0.3' }, { id: 'prazo', label: 'Moodle · Prazos', at: '0.36 0.6' }]} />
          </div>
        </section>

        {/* 3 · Grade curricular */}
        <section id="grade" data-sc-act="pin" data-sc-span="2.4" aria-label="Grade curricular">
          <div data-sc-stage className="split">
            <div className="side sem">
              <Tag>sem</Tag>
              <div className="pl" style={pl(-60)}>
                <div className="argument">
                  <p data-sc-cue="0 0.37 0 0.12">A grade curricular <span className="hl">num PDF</span>.</p>
                  <p data-sc-cue="0.37 0.7 0.12 0.12">O histórico em <span className="hl">outra tela</span> do GURI.</p>
                  <p data-sc-cue="0.7 1 0.12 0.06">E a conta de qual cadeira tranca qual, <span className="hl">de cabeça</span>.</p>
                </div>
              </div>
              <SceneGrade />
              <Dock items={[{ id: 'pdf', label: 'grade-curricular.pdf', Icon: FileText }]} />
            </div>
            <div className="side com">
              <Tag>com</Tag>
              <div className="pl" style={pl(40)}>
                <BlurText text="Grade curricular" className="display h-sec" delay={80} />
                <p className="lede">O que você já cursou, o que está cursando e o que cada cadeira tranca.</p>
              </div>
              <div className="pl mt-[clamp(20px,3vh,32px)] max-w-xl" style={pl(100)}>
                <div data-sc-reveal="up" data-sc-reveal-at="0 0.14" data-fly-dst="pdf">
                  <SpotlightCard theme="light" spotlightColor={PRIMARY} className={CARD}>
                    <div className="grade-scroll"><svg className="grade-svg" viewBox="0 0 560 230" role="img" aria-label="Grade curricular de exemplo: Algoritmos tranca Estruturas de Dados, que tranca Programação Orientada a Objetos, que tranca Análise e Projeto de Software e Projeto Integrador IV.">
                      <text className="sem-head" x="12" y="16">1º semestre</text>
                      <text className="sem-head" x="152" y="16">2º semestre</text>
                      <text className="sem-head" x="292" y="16">3º semestre</text>
                      <text className="sem-head" x="432" y="16">4º semestre</text>
                      <g fill="none" stroke="#D2DCF7" strokeWidth="1.2">
                        <path d="M128 60 H152" /><path d="M268 60 H292" /><path d="M408 60 H432" /><path d="M408 60 C 420 60, 420 196, 432 196" />
                      </g>
                      <g className="legs" fill="none" stroke={PRIMARY} strokeWidth="2.2" strokeLinecap="round">
                        <path pathLength={1} strokeDasharray="1 1" strokeDashoffset="1" d="M128 60 H152" />
                        <path pathLength={1} strokeDasharray="1 1" strokeDashoffset="1" d="M268 60 H292" />
                        <path pathLength={1} strokeDasharray="1 1" strokeDashoffset="1" d="M408 60 H432" />
                        <path pathLength={1} strokeDasharray="1 1" strokeDashoffset="1" d="M408 60 C 420 60, 420 196, 432 196" />
                      </g>
                      {[
                        ['done', 0, 12, 34, 'Algoritmos', 'cursada'], ['done', -1, 12, 102, 'Cálculo I', 'cursada'],
                        ['done', 1, 152, 34, 'Estruturas', 'cursada'], ['done', -1, 152, 102, 'Cálculo II', 'cursada'],
                        ['now', 2, 292, 34, 'POO', 'cursando'], ['now', -1, 292, 102, 'Banco de Dados', 'cursando'],
                        ['', 3, 432, 34, 'APS', 'a cursar'], ['', 4, 432, 170, 'Projeto Int. IV', 'a cursar'],
                      ].map(([st, k, x, y, name, label]) => (
                        <g key={name as string} className={`node ${st}`} data-k={(k as number) >= 0 ? k : undefined}>
                          <rect x={x as number} y={y as number} width="116" height="52" rx="12" />
                          <text x={(x as number) + 12} y={(y as number) + 23}>{name}</text>
                          <text className="st" x={(x as number) + 12} y={(y as number) + 40}>{label}</text>
                        </g>
                      ))}
                      <g className="rider" transform="translate(128 60)"><circle r="11" fill={LIME} opacity="0.45" /><circle r="5" fill={LIME} stroke="#06123B" strokeWidth="1.5" /></g>
                    </svg></div>
                    <div className="readout">
                      <p className="step" aria-live="polite">Algoritmos é pré-requisito de Estruturas de Dados.</p>
                      <span className="num font-mono text-[11px] text-muted" aria-live="off"><b className="km text-primary">0</b> de 4 pré-requisitos</span>
                    </div>
                  </SpotlightCard>
                </div>
                <p className="fine">Grade de exemplo, com dados fictícios</p>
              </div>
            </div>
            <Flyers items={[{ id: 'pdf', label: 'grade-curricular.pdf', at: '0.03 0.17', Icon: FileText }]} />
          </div>
        </section>

        {/* 4 · Pico: as abas atravessam a linha e viram o menu */}
        <section id="travessia" data-sc-act="pin" data-sc-span="4.4" aria-label="Tudo no mesmo lugar">
          <div data-sc-stage className="split trav">
            <div className="side sem">
              <Tag>sem</Tag>
              <h2 className="display h-sec text-night-text">Cada coisa num sistema</h2>
              <div className="pile" aria-hidden="true">
                <div className="pile__empty"><p>Nenhuma aba aberta</p><span>tudo foi para o FaculDoug</span></div>
                <p className="pile__count"><b className="num" data-open>9</b> abas abertas</p>
              </div>
            </div>
            <div className="side com">
              <Tag>com</Tag>
              <h2 className="display h-sec" data-sc-cue="0.45 1 0.12 0.04">Cada coisa no seu lugar</h2>
              <div className="menu-wrap">
                <div className="menu-bloom" aria-hidden="true" />
                <nav className="menu" aria-label="Menu do FaculDoug (ilustração)">
                  <MagicCard className="rounded-[20px] [--color-background:rgba(255,255,255,0.9)] [box-shadow:0_14px_36px_-8px_rgba(15,16,28,.18),0_2px_10px_-2px_rgba(15,16,28,.08)]" gradientSize={220} gradientColor="#EEF3FF" gradientOpacity={0.7}>
                    <div className="menu__inner">
                      <div className="menu__list">
                        {MENU.map(({ k, label, Icon }) => (
                          <div key={label} className={`dst${k ? '' : ' static'}`} data-k={k ?? undefined}>
                            <Icon strokeWidth={1.6} aria-hidden="true" />
                            <span className="dst__label">{label}</span>
                            <span className="dst__n" />
                          </div>
                        ))}
                      </div>
                      <p className="menu__log" aria-live="polite"><i aria-hidden="true" /><span data-log>As abas ainda estão do outro lado</span></p>
                    </div>
                  </MagicCard>
                </nav>
              </div>
            </div>
            <div className="tabs-layer" aria-hidden="true">
              {TABS.map((t) => (
                <div key={t.label} className="chip tab" data-to={t.to}><i className="fav" />{t.label}</div>
              ))}
            </div>
            <p className="sr-only">GURI, Moodle, Gmail, Google Chat, Google Agenda, o cardápio do RU e o Pergamum viram as seções Cadeiras, Calendário, Caixa de entrada, Grade curricular, Horas e Biblioteca do FaculDoug.</p>
          </div>
        </section>

        {/* 5 · Calendário e Biblioteca */}
        <section id="calendario" data-sc-act="pin" data-sc-span="2.4" aria-label="Calendário e Biblioteca">
          <div data-sc-stage className="split">
            <div className="side sem">
              <Tag>sem</Tag>
              <div className="pl" style={pl(-60)}>
                <div className="argument">
                  <p data-sc-cue="0 0.5 0 0.1">O cardápio numa página, o livro no Pergamum, <span className="hl">a anotação no caderno</span>.</p>
                  <p data-sc-cue="0.5 1 0.1 0.06">O que tem dia e o que tem estante, <span className="hl">longe um do outro</span>.</p>
                </div>
              </div>
              <SceneCalendario />
              <Dock items={[{ id: 'nota', label: 'Caderno', Icon: NotebookPen }, { id: 'acervo', label: 'Pergamum' }]} />
            </div>
            <div className="side com">
              <Tag>com</Tag>
              <div className="pl" style={pl(40)}>
                <BlurText text="Calendário e Biblioteca" className="display h-sec" delay={80} />
                <p className="lede">Prazos do Moodle, as suas anotações e o cardápio do RU por dia. O acervo do Pergamum com busca no app.</p>
              </div>
              <div className="pl" style={pl(100)}>
              <div className="twin">
                <div data-sc-reveal="up" data-sc-reveal-at="0 0.16">
                  <GlareHover width="100%" height="100%" background="rgba(255, 255, 255, 0.84)" borderColor="rgba(1, 49, 205, 0.12)" borderRadius="20px" glareColor="#FFFFFF" glareOpacity={0.7} className="card shadow-[0_14px_36px_-8px_rgba(15,16,28,.18)] place-items-stretch!">
                    <div className="w-full p-5">
                      <p className="card-title"><span>Quarta</span><span>Calendário</span></p>
                      <div className="day">
                        <div className="ev"><b>Lista 3, Herança e Exceções</b><span>POO · 23:59</span></div>
                        <div className="ev" style={{ ['--c' as string]: '#A15100' }}><b>Relatório Parcial</b><span>Projeto Integrador IV · 18:00</span></div>
                        <div className="ev" style={{ ['--c' as string]: '#86a7ff' }} data-fly-dst="nota"><b>Anotação</b><span>Levar o caderno de POO</span></div>
                        <div className="ev hide-sm" style={{ ['--c' as string]: '#047857' }}><b>Almoço e Janta</b><span>Cardápio do RU no dia</span></div>
                      </div>
                    </div>
                  </GlareHover>
                </div>
                <div data-sc-reveal="up" data-sc-reveal-at="0.1 0.3">
                  <GlareHover width="100%" height="100%" background="rgba(255, 255, 255, 0.84)" borderColor="rgba(1, 49, 205, 0.12)" borderRadius="20px" glareColor="#FFFFFF" glareOpacity={0.7} className="card shadow-[0_14px_36px_-8px_rgba(15,16,28,.18)] place-items-stretch!">
                    <div className="w-full p-5">
                      <p className="card-title"><span>Biblioteca</span><span>Pergamum · Alegrete</span></p>
                      <div className="search" data-fly-dst="acervo"><Search className="size-3.5 shrink-0 text-muted" strokeWidth={2} aria-hidden="true" /><span className="typed" data-type="engenharia de software" /><i className="caret" /></div>
                      <div className="mt-2">
                        <div className="hit"><b>Engenharia de software (físico)</b><span className="badge bg-lib-ok text-success">Disponível em Alegrete</span></div>
                        <div className="hit"><b>Engenharia de software (físico)</b><span className="badge bg-lib-warn text-warning">Emprestado com previsão</span></div>
                        <div className="hit hide-sm"><b>Engenharia de software (e-book)</b><span className="badge bg-lib-ebook text-ink">E-book com link direto</span></div>
                      </div>
                    </div>
                  </GlareHover>
                </div>
              </div>
              <p className="fine">Ilustração com dados fictícios</p>
              </div>
            </div>
            <Flyers items={[{ id: 'nota', label: 'Caderno', at: '0.14 0.36', Icon: NotebookPen }, { id: 'acervo', label: 'Pergamum', at: '0.36 0.56' }]} />
          </div>
        </section>

        {/* 6 · Fecho */}
        <section id="entrar" data-sc-act="pin" data-sc-span="2" aria-label="Entrar">
          <div data-sc-stage className="close-stage">
            <div className="side com">
              <div>
                <p className="signature" data-sc-cue="0.24"><span className="signature__name">FaculDoug</span></p>
                <h2 className="display close-h" data-sc-cue="0.3">Um login, uma tela, o semestre inteiro</h2>
                <p className="lede" data-sc-cue="0.36">Entre com a sua matrícula e a sua senha da Unipampa. A senha não é guardada.</p>
                <div className="close-actions" data-sc-cue="0.4" data-sc-rise="0">
                  <Link className="btn-primary btn-primary--lg" to="/login" data-open-login="close">
                    Entrar
                    <ArrowRight strokeWidth={2} aria-hidden="true" />
                  </Link>
                </div>
              </div>
              <div className="bento-wrap">
                <BentoGrid className="h-full auto-rows-fr grid-cols-4 gap-3 max-[860px]:grid-cols-2 max-[860px]:auto-rows-auto max-[860px]:gap-2">
                  {FEATURES.map((f) => (
                    <BentoCard
                      key={f.name}
                      name={f.name}
                      Icon={f.Icon}
                      description={f.description}
                      className={`${f.className} rounded-[20px] max-[860px]:col-span-1 [&_p]:max-[860px]:hidden [&_svg]:max-[860px]:size-6`}
                      background={<GlowingEffect spread={36} glow proximity={64} inactiveZone={0.05} borderWidth={2} disabled={false} />}
                    />
                  ))}
                </BentoGrid>
              </div>
              <footer className="foot">
                <p>Projeto independente de <a href="https://github.com/doglaS2" target="_blank" rel="noopener noreferrer">Douglas Siqueira</a></p>
              </footer>
            </div>
            <div className="side sem">
              <p className="display hero-sem max-w-[10ch]">Um login para cada sistema</p>
              <SceneLogins />
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}
