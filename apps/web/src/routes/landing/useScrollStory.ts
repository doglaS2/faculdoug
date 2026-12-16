import { useEffect } from 'react'
import { bg } from './bgState'

/* A história da rolagem. O único sistema de rolagem é o ScrollCraft (src/engine, intocado): ele publica
   --sc-p em cada ato, e este hook lê esse valor num único laço de rAF para mover o que é da página:
   a órbita da abertura, as abas que atravessam a linha (pilha e docas), o caminho da grade, a busca
   digitada, o pico, o colapso do divisor, o trilho de progresso, o ritmo das manchas do fundo e o brilho
   que segue o ponteiro. Nada de Lenis.

   Regras de desempenho (v6), depois de medir com trace do Chrome:
   - nenhuma leitura de layout por quadro: posições vêm de offsetLeft/offsetTop medidos no carregamento
     e no resize (sem transform, então a paralaxe e as revelações são somadas na conta, não lidas);
   - escrita só quando o valor muda (cache por elemento e propriedade);
   - variáveis CSS escritas só nos elementos que as usam, nunca no :root (antes, cada quadro invalidava
     o estilo da página inteira);
   - cada parte só trabalha quando o ato dela está na tela;
   - só transform e opacidade por quadro; largura apenas na aba que está em voo.
   v7: o progresso de cada ato é suavizado (persegue o --sc-p com constante de tempo de 110 ms) e
   publicado como --sp, que move a paralaxe, as abas, as docas e as cenas do lado Sem. A roda do mouse
   anda em degraus; sem isso, cada degrau virava um tranco na animação.
   v9: o trilho de progresso serpenteia pela linha do meio (um ciclo por ato: primeiro o lado escuro,
   depois o claro). O caminho sobe com a rolagem e a conta fica na altura do meio; só transform.
   O fundo passou para WebGL (Backdrop.tsx); daqui ele recebe só a posição da linha do meio (bg.seam)
   e o ritmo dos atos (--ba, --bb).
   Com movimento reduzido, tudo salta para o estado final sem trajeto. */

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x)
const c01 = (x: number) => clamp(x, 0, 1)
const smooth = (x: number) => { x = c01(x); return x * x * (3 - 2 * x) }
const easeOutCubic = (x: number) => { x = c01(x); return 1 - Math.pow(1 - x, 3) }
const pOf = (el: HTMLElement) => parseFloat(el.style.getPropertyValue('--sc-p')) || 0

/* Pilha: duas colunas intercaladas, em três profundidades. x e y são frações da área livre,
   r é o giro em graus e d a profundidade (1 = na frente). A coluna da direita fica por cima, e a
   distância vertical dentro de cada coluna é maior que a altura de uma aba: nenhum rótulo some. */
const PILE: { x: number; y: number; r: number; d: number }[] = [
  { x: 0.02, y: 0.00, r: -2.5, d: 1 },
  { x: 0.92, y: 0.10, r: 2, d: 0.86 },
  { x: 0.12, y: 0.25, r: 1.5, d: 0.92 },
  { x: 0.80, y: 0.36, r: -1.5, d: 1 },
  { x: 0.00, y: 0.50, r: -1, d: 0.86 },
  { x: 0.96, y: 0.61, r: 2.5, d: 0.92 },
  { x: 0.16, y: 0.75, r: 2, d: 1 },
  { x: 0.74, y: 0.86, r: -2, d: 0.86 },
  { x: 0.04, y: 1.00, r: -1.5, d: 0.92 },
]
const STEPS = ['Algoritmos é pré-requisito de Estruturas de Dados.', 'Estruturas de Dados tranca POO.', 'POO tranca Análise e Projeto de Software.', 'E também Projeto Integrador IV.']

/* órbita da abertura: a de fora leva a maioria das abas; a de dentro, três, perto de "você" */
const RINGS = [
  { rx: 0.42, ry: 0.34, tilt: -8 * Math.PI / 180, w: (2 * Math.PI) / 90 },
  { rx: 0.19, ry: 0.15, tilt: 14 * Math.PI / 180, w: -(2 * Math.PI) / 60 },
]

/* no celular, um anel só, mais largo em proporção e um pouco mais rápido */
const RING_M = { rx: 0.31, ry: 0.4, tilt: -6 * Math.PI / 180, w: (2 * Math.PI) / 48 }

type Box = { x: number; y: number; w: number; h: number }

/** Posição de layout (sem transform) de el dentro de anc, somando offsetLeft/offsetTop. */
function offsetIn(el: HTMLElement, anc: HTMLElement): Box {
  let x = 0, y = 0
  let n: HTMLElement | null = el
  while (n && n !== anc) {
    x += n.offsetLeft; y += n.offsetTop
    n = n.offsetParent as HTMLElement | null
  }
  if (n !== anc) {
    const a = anc.getBoundingClientRect(), b = el.getBoundingClientRect()
    return { x: b.left - a.left, y: b.top - a.top, w: b.width, h: b.height }
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight }
}

/** Fator de paralaxe do .pl mais próximo (o deslocamento é (origem - p) * fator, ver index.css). */
function plOf(el: HTMLElement): { f: number; o: number } {
  const pl = el.closest<HTMLElement>('.pl')
  if (!pl) return { f: 0, o: 0.5 }
  const f = parseFloat(pl.style.getPropertyValue('--pl') || getComputedStyle(pl).getPropertyValue('--pl')) || 0
  const o = parseFloat(getComputedStyle(pl).getPropertyValue('--pl-o'))
  return { f, o: isNaN(o) ? 0.5 : o }
}

export function useScrollStory() {
  useEffect(() => {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    const mobile = matchMedia('(max-width: 860px)')
    const q = <T extends Element = HTMLElement>(s: string, r: ParentNode = document) => r.querySelector(s) as T
    const qa = <T extends Element = HTMLElement>(s: string, r: ParentNode = document) => Array.from(r.querySelectorAll<T>(s))

    // escrita com cache: só toca no DOM quando o valor muda
    const memo = new WeakMap<Element, Record<string, string>>()
    const put = (el: Element, key: string, val: string, write: () => void) => {
      let m = memo.get(el)
      if (!m) { m = {}; memo.set(el, m) }
      if (m[key] === val) return
      m[key] = val
      write()
    }
    const css = (el: HTMLElement, prop: string, val: string) => put(el, prop, val, () => el.style.setProperty(prop, val))
    const tf = (el: HTMLElement | SVGElement, val: string) => put(el, 'transform', val, () => { el.style.transform = val })
    const op = (el: HTMLElement, val: string) => put(el, 'opacity', val, () => { el.style.opacity = val })
    const txt = (el: Element, val: string) => put(el, 'text', val, () => { el.textContent = val })

    const bgSem = q('.bg-sem'), bgCom = q('.bg-com'), divider = q('.divider'), mrail = q('.mrail')
    // trilho que serpenteia: o caminho (duas cópias: o que passou e o que falta), as paradas e a conta
    const rail = q('.rail', divider)
    const railFlows = qa('.rail__flow', rail)
    const railPaths = qa<SVGPathElement>('.rail__path path', rail)
    const railStops = qa('.rail__stop', rail)
    const puck = q('.rail__puck', rail)
    const railN = qa('[data-rail-n]'), railName = qa('[data-rail-name]')
    let lam = 1, amp = 40, endLen = 1, pyOn = false
    let last = 0
    // último trecho do trilho: meia onda que se apaga até chegar na linha do meio, no ponto final
    const xEnd = (t: number) => -amp * 1.3 * Math.sin(Math.PI * t) * (1 - t)
    const acts = qa('[data-sc-act]')
    const heroAct = acts[0]

    // travessia
    const trav = q('#travessia')
    const stage = q('.trav', trav)
    const pile = q('.pile', trav)
    const tabs = qa('.tab', trav)
    const tabsLayer = q('.tabs-layer', trav)
    const openEl = q('[data-open]', trav)
    const logEl = q('[data-log]', trav)
    const dst: Record<string, HTMLElement> = {}
    qa('.dst[data-k]', trav).forEach((d) => { dst[d.dataset.k!] = d })
    const badges: Record<string, HTMLElement> = {}
    Object.keys(dst).forEach((k) => { badges[k] = dst[k]!.querySelector('.dst__n') as HTMLElement })
    let geo: { sx: number; sy: number; dx: number; dy: number }[] = []
    let restW = 0, rowW = 0, restH = 0, rowH = 0, pileY0 = 0
    let gsx = 0

    // docas
    type Flyer = { el: HTMLElement; act: HTMLElement; a: number; b: number; seed: number; src: HTMLElement; dst: HTMLElement; s: Box; d: Box; pl: { f: number; o: number } }
    const flyers: Flyer[] = qa('.flyer').map((el, i) => {
      const act = el.closest('[data-sc-act]') as HTMLElement
      const id = el.dataset.fly!
      const [a, b] = el.dataset.at!.split(' ').map(Number) as [number, number]
      const srcEl = q(`.fly-src[data-fly="${id}"]`, act)
      const dstEl = q(`[data-fly-dst="${id}"]`, act)
      return { el, act, a, b, seed: i * 1.7, src: srcEl, dst: dstEl, s: { x: 0, y: 0, w: 0, h: 0 }, d: { x: 0, y: 0, w: 0, h: 0 }, pl: { f: 0, o: 0.5 } }
    })

    // órbita
    const orbit = q('.orbit')
    const orbs = qa('.orb', orbit)
    const rings = qa('.orbit__ring', orbit)
    let ow = 0, oh = 0, fit = 1
    const ringOf = (i: number) => (mobile.matches ? RING_M : RINGS[i])
    let orbW: number[] = []
    let slot: ({ ring: number; n: number; of: number } | undefined)[] = []

    // grade
    const grade = q('#grade')
    const legs = qa<SVGPathElement>('.legs path', grade)
    const legLen = legs.map((p) => p.getTotalLength())
    const rider = q<SVGGElement>('.rider', grade)
    const km = q('.km', grade)
    const stepEl = q('.step', grade)
    const nodes = qa<SVGGElement>('.node[data-k]', grade)
    const gradeScroll = q('.grade-scroll', grade)

    // cenas do lado Sem (SemScenes.tsx): .on por limiar, --i por degrau, número por contagem
    type On = { el: Element; a: number; b: number }
    type Steps = { el: HTMLElement | SVGElement; a: number; b: number; n: number }
    const scenes = qa('.scene').map((sc) => {
      const act = sc.closest('[data-sc-act]') as HTMLElement
      const nums = (el: Element, k: string) => el.getAttribute(k)!.trim().split(/\s+/).map(Number)
      const ons: On[] = [sc, ...qa('[data-on]', sc)].filter((el) => el.hasAttribute('data-on')).map((el) => { const [a, b] = nums(el, 'data-on') as [number, number]; return { el, a, b: isNaN(b) ? 9 : b } })
      const steps: Steps[] = qa('[data-steps]', sc).map((el) => { const [a, b, n] = nums(el, 'data-steps') as [number, number, number]; return { el, a, b, n } })
      const counts: Steps[] = qa('[data-count]', sc).map((el) => { const [a, b, n] = nums(el, 'data-count') as [number, number, number]; return { el, a, b, n } })
      return { act, fit: (sc.closest('.scene-fit') ?? sc), ons, steps, counts }
    })

    const closeAct = q('#entrar')
    const typed = q('.typed')
    const typeAct = typed.closest('[data-sc-act]') as HTMLElement
    const word = typed.dataset.type!

    // medidas em cache
    let docMax = 1, vh = innerHeight
    let actTop: number[] = [], actH: number[] = []
    // celular: os atos correm em fluxo, então cada peça anima pela própria posição na tela
    const gradeSvg = q('.grade-svg', grade), menuWrap = q('.menu-wrap', trav)
    const top = { grade: 0, menu: 0, typed: 0, scenes: [] as number[] }
    const docY = (el: Element) => el.getBoundingClientRect().top + scrollY
    // celular, cortina: por ato, o bloco escuro preso e o claro que sobe por cima (ver index.css)
    type MBlock = { sem: HTMLElement; com: HTMLElement; stickAt: number; end: number; maxOff: number; comY: number }
    let mBlocks: MBlock[] = []
    // peças que entram pela rolagem, fora da abertura (que já está na tela ao carregar)
    const RV_SEM = '.argument p, .side.sem > h2, .side.sem > .hero-sem, .logins > *, .side.sem .scene-fit'
    const RV_COM = '.com .eyebrow, .com .h-sec, .com .lede, .com .fine, .mock > *, .twin > *, .com [data-sc-reveal], .menu-wrap, .signature, .close-h, .close-actions, .bento-wrap > * > *'
    const mRv: { el: HTMLElement; y: number; d: number }[] = []
    acts.slice(1).forEach((a) => {
      const seen = new Set<HTMLElement>()
      const add = (el: HTMLElement, cls: string, d: number) => {
        if (seen.has(el) || el.closest('.hide-sm')) return
        seen.add(el); el.classList.add('m-rv'); if (cls) el.classList.add(cls)
        mRv.push({ el, y: 0, d })
      }
      qa(RV_SEM, a).forEach((el) => add(el, el.matches('.argument p') ? 'm-rv--l' : el.matches('.logins > *') ? (qa('.logins > *').indexOf(el) % 2 ? 'm-rv--r' : 'm-rv--l') : '', 0))
      qa(RV_COM, a).forEach((el) => add(el, '', 0))
    })
    // nos cartões do fecho, a coluna da direita chega um pouco depois da esquerda
    qa('.bento-wrap > * > *').forEach((el, i) => { const r = mRv.find((x) => x.el === el); if (r) r.d = (i % 2) * 0.08 })
    let sceneSpan: { a: number; b: number }[] = []
    let travB: MBlock | null = null

    const measure = () => {
      vh = innerHeight
      docMax = Math.max(1, document.documentElement.scrollHeight - vh)
      actTop = acts.map((a) => a.getBoundingClientRect().top + scrollY)
      const root = document.documentElement
      if (mobile.matches) {
        // mede com os blocos soltos e sem o deslocamento das entradas
        root.classList.add('m-measure')
        root.style.setProperty('--sz', Math.min(1.12, (root.clientWidth - 40) / 350).toFixed(3))
        top.grade = docY(gradeSvg); top.menu = docY(menuWrap); top.typed = docY(typed)
        top.scenes = scenes.map((sc) => docY(sc.fit))
        mBlocks = acts.map((a) => {
          const sem = q('.side.sem', a), com = q('.side.com', a)
          const H = sem.offsetHeight, semY = docY(sem), comY = docY(com)
          const st = Math.min(0, vh - H)
          sem.style.setProperty('--st', st + 'px')
          // a camada das abas prende junto com o bloco escuro da travessia (ver landing.css)
          if (a === trav) { tabsLayer.style.setProperty('--st', st + 'px'); tabsLayer.style.setProperty('--sh', H + 'px') }
          const stickAt = semY - st
          return { sem, com, stickAt, end: stickAt + Math.max(0, comY - (semY + H)), maxOff: comY + com.offsetHeight - (semY + H), comY }
        })
        travB = mBlocks[acts.indexOf(trav)]!
        // o que fica perto do fim da página precisa terminar de entrar antes de a rolagem acabar
        const yMax = document.documentElement.scrollHeight - vh * 0.4
        mRv.forEach((r) => { r.y = Math.min(docY(r.el), yMax - r.d * 4 * vh * 0.34) })
        // a cena toca do momento em que aparece até o fim do tempo em que o bloco escuro está sozinho
        sceneSpan = scenes.map((sc, si) => {
          const b = mBlocks[acts.indexOf(sc.act)]
          const a0 = top.scenes[si]! - vh * 0.9
          return { a: a0, b: Math.max(a0 + vh * 0.4, b!.end) }
        })
      }
      actH = acts.map((a) => a.offsetHeight)
      root.classList.remove('m-measure')
      // trilho: um ciclo da onda por ato, de altura lam; a amplitude é a faixa livre entre as colunas
      lam = Math.round(vh * 0.64)
      rail.style.setProperty('--lam', lam + 'px')
      const half = innerWidth / 2
      const gutter = clamp(innerWidth * 0.046, 20, 80)
      const colOf = (sel: string) => { const el = document.querySelector(sel); return el ? parseFloat(getComputedStyle(el).getPropertyValue('--col')) || 0 : 0 }
      const col = Math.max(colOf('.split .sem'), colOf('.split .com'), colOf('.hero .side'))
      const gap = (half - Math.min(col, half - 2 * gutter)) / 2
      amp = clamp(gap - 32, 16, 80)
      let d = ''
      const per = 32
      last = acts.length - 1
      endLen = Math.round(vh * 0.2)
      rail.style.setProperty('--last', String(last))
      rail.style.setProperty('--endlen', endLen + 'px')
      for (let k = 0; k <= last * per; k++) {
        const t = k / per
        d += (k ? 'L' : 'M') + (-amp * Math.sin(2 * Math.PI * t)).toFixed(1) + ' ' + (t * lam).toFixed(1)
      }
      for (let k = 1; k <= per; k++) {
        const t = k / per
        d += 'L' + xEnd(t).toFixed(1) + ' ' + (last * lam + t * endLen).toFixed(1)
      }
      railPaths.forEach((path) => path.setAttribute('d', d))

      // pilha e linhas do menu, no sistema do palco
      const pr = offsetIn(pile, stage)
      pileY0 = pr.y
      const row = offsetIn(dst.cadeiras!, stage)
      rowW = row.w; rowH = row.h
      restW = Math.min(rowW, 260, pr.w * 0.56); restH = Math.min(rowH, 40)
      const freeW = Math.max(0, pr.w - restW)
      const freeH = Math.max(0, pr.h - restH - 32)
      geo = tabs.map((t, i) => {
        const s = PILE[i]
        const b = offsetIn(dst[t.dataset.to!]!, stage)
        t.style.zIndex = String((s!.x > 0.5 ? 20 : 10) + Math.round(s!.d * 5))
        return { sx: pr.x + s!.x * freeW, sy: pr.y + s!.y * freeH, dx: b.x, dy: b.y }
      })

      flyers.forEach((f) => {
        const st = f.el.closest('[data-sc-stage]') as HTMLElement
        f.s = offsetIn(f.src, st)
        f.d = offsetIn(f.dst, st)
        f.pl = plOf(f.dst)
      })

      ow = orbit.clientWidth; oh = orbit.clientHeight
      fit = ow < 500 && !mobile.matches ? 0.74 : 1
      orbW = orbs.map((o) => o.offsetWidth)
      const vis = orbs.map((_, i) => i).filter((i) => orbW[i]! > 0)
      const inner = mobile.matches ? [] : vis.slice(-3)
      const outer = vis.filter((i) => !inner.includes(i))
      slot = []
      outer.forEach((i, n) => { slot[i] = { ring: 0, n, of: outer.length } })
      inner.forEach((i, n) => { slot[i] = { ring: 1, n, of: inner.length } })
      rings.forEach((r, i) => {
        const R = ringOf(i)
        r.style.width = (2 * R!.rx * ow * fit).toFixed(1) + 'px'
        r.style.height = (2 * R!.ry * oh).toFixed(1) + 'px'
      })
    }

    let lastLog = ''
    let curStep = -1
    const was: boolean[] = []
    let raf = 0
    const sp: number[] = []
    let prev = 0
    let dsp = -1

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      // no celular a pilha está no bloco escuro preso (sticky) e encolhe com ele: a leitura vem antes
      // de qualquer escrita deste quadro, então custa um layout só
      let tOff = 0, dOff = 0
      if (mobile.matches && geo.length) {
        const r = trav.getBoundingClientRect()
        if (r.bottom > 0 && r.top < innerHeight) {
          // a camada prende com a pilha: tOff fica só com a escala do bloco escuro; dOff leva o menu,
          // que rola, para o sistema da camada
          const lt = tabsLayer.getBoundingClientRect().top
          tOff = pile.getBoundingClientRect().top - lt - pileY0
          dOff = stage.getBoundingClientRect().top - lt
        }
      }
      const s = now / 1000
      const dt = prev ? Math.min(0.064, (now - prev) / 1000) : 0
      prev = now
      const sy = scrollY
      const vis = acts.map((_, i) => c01((Math.min(actTop[i]! + actH[i]!, sy + vh) - Math.max(actTop[i]!, sy)) / vh))
      // progresso suavizado: fora da tela salta; na tela persegue o valor da rolagem
      const kLerp = reduce || !dt ? 1 : 1 - Math.exp(-dt / 0.11)
      acts.forEach((a, i) => {
        const raw = pOf(a)
        let v = sp[i] === undefined || vis[i] === 0 ? raw : sp[i] + (raw - sp[i]) * kLerp
        if (Math.abs(raw - v) < 0.0004) v = raw
        sp[i] = v
        if (vis[i]! > 0) css(a, '--sp', v.toFixed(4))
      })
      // cada parte trabalha enquanto o ato está na tela e mais um quadro depois, para assentar o estado final
      const live = (i: number) => { const on = vis[i]! > 0; const r = on || was[i]; was[i] = on; return r }
      const liveActs = acts.map((_, i) => live(i))
      const idx = (el: HTMLElement) => acts.indexOf(el)
      const P = (el: HTMLElement) => sp[acts.indexOf(el)] ?? pOf(el)
      // progresso pela posição: 0 quando o topo da peça está a 85% da tela, 1 quando chega a 30%
      const mob = mobile.matches
      const MP = (y: number) => c01((sy + vh * 0.85 - y) / (vh * 0.55))

      // rolagem da página, suavizada como os atos: é ela que move a alça do trilho
      const rawDoc = c01(sy / docMax)
      dsp = dsp < 0 ? rawDoc : dsp + (rawDoc - dsp) * kLerp
      if (Math.abs(rawDoc - dsp) < 0.0002) dsp = rawDoc
      const docP = dsp.toFixed(4)
      const cp = P(closeAct)
      const collapseN = reduce ? (cp > 0.3 ? 1 : 0) : smooth((cp - 0.02) / 0.5)
      const collapse = collapseN.toFixed(4)
      // trilho: em qual ato a página está
      const at = dsp * docMax + 1
      let cur = 0
      for (let i = 1; i < actTop.length; i++) if (actTop[i]! <= at) cur = i
      const a0 = actTop[cur], a1 = cur + 1 < actTop.length ? actTop[cur + 1] : docMax
      const local = a1! > a0! ? c01((dsp * docMax - a0!) / (a1! - a0!)) : 1
      // no último ato o caminho para e a bolinha desce até o ponto final, que alcança com o fim da página
      const atEnd = cur === last
      const flow = `translate3d(0,${(-(atEnd ? last : cur + local) * lam).toFixed(1)}px,0)`
      railFlows.forEach((el) => tf(el, flow))
      const py = atEnd ? local * endLen : 0
      tf(puck, atEnd
        ? `translate3d(${xEnd(local).toFixed(1)}px,${py.toFixed(1)}px,0)`
        : `translate3d(${(-amp * Math.sin(2 * Math.PI * local)).toFixed(1)}px,0,0)`)
      if (atEnd || pyOn) { rail.style.setProperty('--py', py.toFixed(1) + 'px'); pyOn = atEnd }
      put(puck, 'end', atEnd && local > 0.985 ? '1' : '0', () => puck.classList.toggle('is-end', atEnd && local > 0.985))
      railN.forEach((el) => txt(el, String(cur + 1)))
      railName.forEach((el) => txt(el, railStops[cur]?.dataset.short ?? ''))
      railStops.forEach((el, i) => put(el, 'done', i <= cur ? '1' : '0', () => el.classList.toggle('is-done', i <= cur)))
      put(divider, 'light', collapseN > 0.5 ? '1' : '0', () => divider.classList.toggle('is-light', collapseN > 0.5))
      const p = P(trav)
      const peakN = reduce ? (p > 0.86 ? 1 : 0) : smooth((p - 0.8) / 0.14)
      const peak = peakN.toFixed(4)

      css(divider, '--collapse', collapse); css(divider, '--peak', peak)
      if (mob) {
        css(mrail, '--doc-p', docP)
        // cortina: quanto do bloco escuro o claro já cobriu, e a entrada de cada peça
        mBlocks.forEach((b) => css(b.sem, '--cv', reduce ? '0' : c01((vh - (b.comY - sy)) / vh).toFixed(3)))
        mRv.forEach((r) => css(r.el, '--m', reduce ? '1' : smooth((sy + vh * 0.94 - r.y) / (vh * 0.34) - r.d * 4).toFixed(3)))
      }
      css(closeAct, '--collapse', collapse)
      css(trav, '--peak', peak)
      if (!mobile.matches) {
        const [b0, b1, b2, b3, b4, b5] = vis
        bg.seam = 0.5 * (1 - collapseN)
        css(bgSem, '--collapse', collapse); css(bgCom, '--collapse', collapse)
        css(bgSem, '--ba', c01(Math.max(b0!, b1! * 0.8, b2! * 0.6, b4! * 0.5)).toFixed(3))
        css(bgSem, '--bb', c01(b3! * 0.6 + peakN * 0.4 + b5! * 0.5).toFixed(3))
        css(bgCom, '--ba', c01(Math.max(b0!, b2! * 0.8, b4! * 0.8)).toFixed(3))
        css(bgCom, '--bb', c01(Math.max(b3! * 0.5, b5!)).toFixed(3))
      }

      // órbita
      if (liveActs[0] && ow) {
        const hp = mob ? c01(sy / (vh * 0.7)) : P(heroAct!)
        const spread = 1 + smooth(hp) * (mob ? 0.08 : 0.3)
        const lift = smooth(hp) * (mob ? 8 : 24)
        const ts = reduce ? 0 : s
        orbs.forEach((el, i) => {
          const sl = slot[i]
          if (!orbW[i] || !sl) return
          const R = ringOf(sl.ring)
          const th = sl.n * ((2 * Math.PI) / sl.of) + sl.ring * 0.9 + ts * R!.w
          const ex = Math.cos(th) * R!.rx * ow * spread * fit
          const ey = Math.sin(th) * R!.ry * oh * spread
          const x = ex * Math.cos(R!.tilt) - ey * Math.sin(R!.tilt)
          const y = ex * Math.sin(R!.tilt) + ey * Math.cos(R!.tilt) - lift
          const z = (Math.sin(th) + 1) / 2
          tf(el, `translate3d(${(ow / 2 + x - orbW[i] / 2).toFixed(1)}px,${(oh / 2 + y - 20).toFixed(1)}px,0) scale(${(0.72 + z * 0.3).toFixed(3)})`)
          op(el, ((0.34 + z * 0.66) * (1 - smooth(hp) * 0.35)).toFixed(2))
          put(el, 'z', String(Math.round(10 + z * 80)), () => { el.style.zIndex = String(Math.round(10 + z * 80)) })
        })
        rings.forEach((r, i) => tf(r, `translate(-50%, calc(-50% - ${lift.toFixed(1)}px)) rotate(${ringOf(i)!.tilt}rad) scale(${spread.toFixed(3)})`))
      }

      // travessia
      if (liveActs[idx(trav)] && geo.length) {
        let landed = 0
        let last: HTMLElement | null = null
        const counts: Record<string, number> = {}
        const idle = reduce ? 0 : 1
        const tp = mob ? MP(top.menu) : p
        // no celular as abas vão sendo abertas na pilha enquanto o bloco escuro chega e fica sozinho
        const openP = mob && travB ? c01((sy - (travB.stickAt - vh * 0.6)) / Math.max(1, travB.end - (travB.stickAt - vh * 0.6))) : 1
        let opened = 0
        tabs.forEach((el, i) => {
          const g = geo[i]
          const k = PILE[i]
          const raw = (tp - 0.12 - i * 0.07) / 0.17
          const t = reduce ? (raw >= 1 ? 1 : 0) : smooth(raw)
          const rest = 1 - t
          const fy = idle * (Math.sin(s * 0.9 + i * 1.3) * 4 + (mob ? 0 : (k!.d - 0.93) * -220 * c01(p / 0.3)))
          const fr = idle * Math.sin(s * 0.7 + i) * 0.6
          const x = g!.sx + (g!.dx - g!.sx) * t
          const pop = mob && !reduce ? smooth((openP - i * 0.08) / 0.18) : 1
          if (pop > 0.5) opened++
          const sy0 = g!.sy + tOff
          const y = sy0 + (g!.dy + dOff - sy0) * t - Math.sin(Math.PI * t) * 48 + fy * rest - (1 - pop) * 72
          const sc = (k!.d + (1 - k!.d) * t) * (0.7 + 0.3 * pop)
          tf(el, `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) rotate(${((k!.r + fr) * rest).toFixed(2)}deg) scale(${sc.toFixed(3)})`)
          css(el, '--t', t.toFixed(2))
          css(el, '--tc', t > 0.5 ? '1' : '0')
          css(el, '--tb', smooth((t - 0.44) / 0.12).toFixed(2))
          css(el, '--d', (k!.d + (1 - k!.d) * t).toFixed(2))
          css(el, 'width', (restW + (rowW - restW) * t).toFixed(0) + 'px')
          css(el, 'height', (restH + (rowH - restH) * t).toFixed(0) + 'px')
          op(el, ((1 - smooth((t - 0.9) / 0.1)) * pop).toFixed(2))
          if (t >= 0.98) {
            landed++
            last = el
            counts[el.dataset.to!] = (counts[el.dataset.to!] || 0) + 1
          }
        })
        Object.keys(dst).forEach((k) => {
          const n = counts[k] || 0
          dst[k]!.classList.toggle('is-filled', n > 0)
          txt(badges[k]!, n > 1 ? `${n} fontes` : n === 1 ? '1 fonte' : '')
        })
        txt(openEl, String((mob ? opened : tabs.length) - landed))
        css(pile, '--empty', landed === tabs.length ? '1' : '0')
        const l = last as HTMLElement | null
        const log = l ? `${l.textContent.trim()} entrou em ${dst[l.dataset.to!]!.querySelector('.dst__label')!.textContent}` : 'As abas ainda estão do outro lado'
        if (log !== lastLog) { lastLog = log; logEl.textContent = log }
      }

      // docas: posições do cache, mais a paralaxe do destino calculada (não lida)
      if (!mobile.matches) {
        const idle = reduce ? 0 : 1
        flyers.forEach((f) => {
          if (!liveActs[idx(f.act)]) return
          const ap = P(f.act)
          const raw = (ap - f.a) / (f.b - f.a)
          const t = reduce ? (raw >= 1 ? 1 : 0) : smooth(raw)
          const plOff = (f.pl.o - ap) * f.pl.f
          const dx = f.d.x + Math.min(24, f.d.w * 0.1)
          const dy = f.d.y + plOff + Math.min(16, f.d.h * 0.2)
          const fy = idle * Math.sin(s * 0.9 + f.seed) * 3 * (1 - t)
          const x = f.s.x + (dx - f.s.x) * t
          const y = f.s.y + (dy - f.s.y) * t - Math.sin(Math.PI * t) * 56 + fy
          const sc = 1 - 0.18 * smooth((t - 0.6) / 0.4)
          tf(f.el, `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) rotate(${(-3 * Math.sin(Math.PI * t)).toFixed(2)}deg) scale(${sc.toFixed(3)})`)
          css(f.el, '--t', t.toFixed(2))
          css(f.el, '--tc', t > 0.5 ? '1' : '0')
          css(f.el, '--tb', smooth((t - 0.44) / 0.12).toFixed(2))
          op(f.el, (1 - smooth((t - 0.86) / 0.14)).toFixed(2))
          const hit = reduce ? 0 : smooth((raw - 0.86) / 0.14) * (1 - smooth((raw - 1.15) / 0.5))
          css(f.dst, '--hit', hit.toFixed(2))
        })
      }

      // grade: caminho que se desenha (padrão "drawn" do Scrolltide AI Studio), depois que o PDF entra
      if (liveActs[idx(grade)]) {
        // no celular a grade só começa quando o cartão já está no meio da tela (topo do desenho a 62%)
        const u = (mob ? c01((sy + vh * 0.62 - top.grade) / (vh * 0.5)) : c01((P(grade) - 0.2) / 0.64)) * legs.length
        const active = clamp(Math.floor(u), 0, legs.length - 1)
        legs.forEach((path, j) => {
          const k = reduce ? (u - j >= 1 ? 1 : 0) : easeOutCubic(u - j)
          put(path, 'dash', k.toFixed(3), () => { path.style.strokeDashoffset = String(1 - k) })
          if (j === active) {
            const pt = path.getPointAtLength(legLen[j]! * k)
            const v = `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)})`
            put(rider, 'tr', v, () => rider.setAttribute('transform', v))
          }
        })
        const lit = Math.round(c01(u / legs.length) * legs.length)
        txt(km, String(lit))
        nodes.forEach((n) => n.classList.toggle('lit', Number(n.dataset.k) <= lit && lit > 0))
        if (active !== curStep) { curStep = active; stepEl.textContent = STEPS[active]! }
        // no celular a grade não cabe: a rolagem lateral segue a bolinha, sem precisar arrastar
        if (mob) {
          // o desenho desliza (transform, com subpixel) por uma curva contínua do progresso, suavizada
          // no tempo: não segue os saltos da bolinha a cada trecho
          const room = Math.max(0, gradeSvg.getBoundingClientRect().width - (gradeScroll.clientWidth - 40))
          const want = reduce ? room * (u >= legs.length ? 1 : 0) : room * smooth(c01((u - 0.4) / (legs.length - 1.1)))
          const kG = reduce || !dt ? 1 : 1 - Math.exp(-dt / 0.3)
          gsx += (want - gsx) * kG
          if (Math.abs(want - gsx) < 0.05) gsx = want
          tf(gradeSvg, `translate3d(${(-gsx).toFixed(2)}px,0,0)`)
        } else if (gsx) { gsx = 0; tf(gradeSvg, 'none') }
      }

      // cenas do lado Sem
      scenes.forEach((sc, si) => {
        if (!liveActs[idx(sc.act)]) return
        const v = mob ? c01((sy - sceneSpan[si]!.a) / (sceneSpan[si]!.b - sceneSpan[si]!.a)) : P(sc.act)
        sc.ons.forEach((o) => { const on = v >= o.a && v < o.b; put(o.el, 'on', on ? '1' : '0', () => o.el.classList.toggle('on', on)) })
        sc.steps.forEach((o) => css(o.el as HTMLElement, '--i', String(Math.round(c01((v - o.a) / (o.b - o.a)) * o.n))))
        sc.counts.forEach((o) => txt(o.el, String(Math.round(c01((v - o.a) / (o.b - o.a)) * o.n))))
      })

      // busca do acervo digitada pela rolagem, depois que a aba do Pergamum entra
      if (liveActs[idx(typeAct)]) {
        const n2 = reduce ? word.length : Math.round((mob ? c01((MP(top.typed) - 0.15) / 0.6) : c01((P(typeAct) - 0.56) / 0.28)) * word.length)
        txt(typed, word.slice(0, n2))
      }
    }

    let alive = true
    let late = 0
    ;void (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => {
      if (!alive) return
      measure()
      raf = requestAnimationFrame(frame)
      // segunda medida depois que imagens e componentes terminam de montar
      late = window.setTimeout(measure, 1200)
    })
    let rz = 0
    const onResize = () => { cancelAnimationFrame(rz); rz = requestAnimationFrame(measure) }
    addEventListener('resize', onResize)
    const ro = new ResizeObserver(onResize)
    ro.observe(document.body)
    return () => {
      ro.disconnect()
      alive = false
      cancelAnimationFrame(raf)
      cancelAnimationFrame(rz)
      clearTimeout(late)
      removeEventListener('resize', onResize)
      document.documentElement.style.removeProperty('--sz')
    }
  }, [])
}
