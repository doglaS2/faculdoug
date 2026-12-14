import { useEffect, useRef, useState } from 'react'
import Aurora from './components/reactbits/Aurora'
import Fios from './components/Fios'
import { bg, SCROLL_REST_MS } from './bgState'

/* O fundo da página, em três camadas de WebGL atrás do conteúdo (só no desktop):
   - lado escuro: Aurora do React Bits subindo de baixo, em azul;
   - lado claro: a mesma Aurora no modo claro, descendo de cima, em lavanda;
   - por cima das duas, os fios (components/Fios), embaraçados no escuro e em faixa no claro.
   As auroras são desenhadas a 40% da resolução: são manchas suaves, e isso corta o custo por seis.

   Enquanto a página rola, as auroras e os fios param (voltam a andar 220 ms depois que ela para), e
   parados animam a 30 quadros por segundo.
   Guarda de desempenho: se a tela ficar abaixo de ~40 quadros por segundo com o fundo ligado, ele
   congela em dois degraus (primeiro as auroras, depois os fios) em vez de pesar na rolagem. O quadro
   congelado continua na tela.
   Na URL: ?bg=off tira o fundo, ?bg=full desliga a guarda, ?fps mostra o contador. */

const params = new URLSearchParams(location.search)
const MODE = params.get('bg')
const SHOW_FPS = params.has('fps')
const LEVELS = ['parado', 'só os fios', 'ligado']

export default function Backdrop() {
  const [desktop, setDesktop] = useState(() => matchMedia('(min-width: 861px)').matches)
  // 2: tudo animado · 1: auroras paradas · 0: tudo parado
  const [level, setLevel] = useState(2)
  const [scrolling, setScrolling] = useState(false)
  const meter = useRef<HTMLParagraphElement>(null)
  const on = desktop && MODE !== 'off'

  useEffect(() => {
    const mq = matchMedia('(min-width: 861px)')
    const onChange = () => setDesktop(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    let t = 0, on = false
    const onScroll = () => {
      bg.scrollAt = performance.now()
      if (!on) { on = true; setScrolling(true) }
      clearTimeout(t)
      t = window.setTimeout(() => { on = false; setScrolling(false) }, SCROLL_REST_MS)
    }
    addEventListener('scroll', onScroll, { passive: true })
    return () => { removeEventListener('scroll', onScroll); clearTimeout(t) }
  }, [])

  useEffect(() => {
    const guard = on && MODE !== 'full'
    if (!guard && !SHOW_FPS) return undefined
    let raf = 0, last = 0, n = 0, slow = 0, sum = 0, lvl = 2
    let from = performance.now() + 1500
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      if (document.hidden) { last = 0; return }
      const d = last ? now - last : 0
      last = now
      if (!d || now < from) return
      // aba que voltou do segundo plano: descarta a janela
      if (d > 250) { n = slow = sum = 0; return }
      n++; sum += d
      if (d > 25) slow++
      if (n < 90) return
      if (guard && lvl > 0 && slow / n > 0.4) { lvl--; setLevel(lvl); from = now + 1500 }
      if (meter.current) meter.current.textContent = `${Math.round(1000 / (sum / n))} fps · fundo ${on ? LEVELS[lvl] : 'desligado'}`
      n = slow = sum = 0
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [on])

  return (
    <>
      <div className="bg bg-sem" aria-hidden="true">
        {on && (
          <Aurora className="aur" colorStops={['#0131CD', '#86a7ff', '#0131CD']} direction="bottom" height={0.4} amplitude={1.4} blend={0.75} glow={0.8} layers={2} speed={1.2} brightness={0.85} dpr={0.4} fps={30} paused={level < 2 || scrolling} />
        )}
      </div>
      <div className="bg bg-com" aria-hidden="true">
        {on && (
          <Aurora className="aur" lightMode colorStops={['#dce6ff', '#86a7ff', '#b8ccff']} direction="top" height={0.42} amplitude={1.3} blend={0.8} glow={0.7} layers={2} speed={1} dpr={0.4} fps={30} paused={level < 2 || scrolling} />
        )}
      </div>
      {on && <Fios paused={level < 1} />}
      {SHOW_FPS && <p ref={meter} className="fps num" aria-hidden="true">medindo</p>}
    </>
  )
}
