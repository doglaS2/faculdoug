import { CornerDownRight, Lock, MousePointer2, RotateCcw, Search } from 'lucide-react'
import './scenes.css'

/* Cenas do lado Sem: o problema mostrado, não só dito. Cada cena tem 520 x 300 de desenho e é
   redesenhada em pé no celular (350 de largura, janelas uma sobre a outra, ver scenes.css). O tempo vem da rolagem suavizada do ato (useScrollStory):
   - data-on="a" ou "a b": recebe .on enquanto a <= p (< b); a transição CSS faz o movimento;
   - data-steps="a b n": publica --i (0..n) conforme p anda de a até b;
   - data-count="a b n": escreve o número (0..n) no texto.
   Tudo é ilustração com dados fictícios e fica fora da árvore de acessibilidade. */

function Win({ title, extra, className = '', children, ...rest }: { title: string; extra?: React.ReactNode; className?: string; children: React.ReactNode } & Record<string, unknown>) {
  return (
    <div className={`win ${className}`} {...rest}>
      <div className="win__bar"><i /><i /><i /><span>{title}</span>{extra}</div>
      <div className="win__body">{children}</div>
    </div>
  )
}

/* Início: contar faltas no GURI, depois abrir o Moodle cadeira por cadeira, e repetir na semana seguinte */
const FREQ: [string, string][] = [
  ['APS', 'PPFPPPFP'],
  ['POO', 'PPPPFPPP'],
  ['PI IV', 'PFPPFPFP'],
]
const MOODLE = ['Cálculo II', 'Banco de Dados', 'Análise e Projeto de Software', 'Programação Orientada a Objetos', 'Projeto Integrador IV']

export function SceneInicio() {
  let f = 0
  return (
    <div className="scene-fit" aria-hidden="true">
      <div className="scene scene--inicio">
        <div className="ghost" data-on="0.74" style={{ ['--g' as string]: 2 }}><span>semana 6</span></div>
        <div className="ghost" data-on="0.82" style={{ ['--g' as string]: 1 }}><span>semana 5</span></div>

        <Win title="GURI · Frequência" className="w-guri" data-on="0.34">
          <div className="att">
            <span className="att__h" />
            {['03', '05', '10', '12', '17', '19', '24', '26'].map((d) => <span key={d} className="att__h">{d}/3</span>)}
            <span className="att__h">F</span>
            {FREQ.map(([name, marks]) => (
              <div className="att__row" key={name}>
                <span className="att__n">{name}</span>
                {marks.split('').map((m, j) => {
                  if (m !== 'F') return <span key={j} className="att__c">P</span>
                  const at = (0.06 + f++ * 0.035).toFixed(3)
                  return <span key={j} className="att__c att__c--f" data-on={`${at} 0.7`}>F</span>
                })}
                <span className="att__t" data-on={`${(0.04 + f * 0.035).toFixed(3)} 0.7`}>{marks.split('F').length - 1}</span>
              </div>
            ))}
          </div>
          <p className="win__foot">
            <span data-on="0.04 0.29">contando à mão…</span>
            <b data-on="0.29 0.7">6 faltas em 3 cadeiras</b>
            <span data-on="0.7">semana nova, contar de novo</span>
          </p>
        </Win>

        <Win title="Moodle · Minhas cadeiras" className="w-moodle" data-on="0.34" extra={<em className="clicks"><b data-count="0.355 0.605 5">0</b> cliques</em>}>
          <ul className="lms">
            {MOODLE.map((c, i) => (
              <li key={c} className={i === 2 ? 'lms__hit' : ''} data-on={`${(0.38 + i * 0.05).toFixed(2)} 0.7`}>
                <CornerDownRight className="lms__ic" strokeWidth={1.6} />
                <span className="lms__n">{c}</span>
                <span className="lms__s">{i === 2 ? 'amanhã 23:59' : 'nada novo'}</span>
              </li>
            ))}
          </ul>
          <MousePointer2 className="cursor" data-steps="0.405 0.605 4" strokeWidth={1.4} />
        </Win>

        <div className="again" data-on="0.68"><RotateCcw strokeWidth={1.8} /><span>semana 4 de 17 · de novo</span></div>
      </div>
    </div>
  )
}

/* Grade: o PDF da matriz, o histórico em outra tela e a conta de cabeça */
const PDF_ROWS: [string, string, string][] = [
  ['ES0101', 'Algoritmos e Programação', '—'],
  ['ES0102', 'Cálculo I', '—'],
  ['ES0103', 'Lógica Matemática', '—'],
  ['ES0201', 'Cálculo II', 'ES0102'],
  ['ES0202', 'Estruturas de Dados', 'ES0101'],
  ['ES0203', 'Banco de Dados I', 'ES0103'],
  ['ES0301', 'Prog. Orientada a Objetos', 'ES0202'],
  ['ES0302', 'Probabilidade e Estatística', 'ES0201'],
  ['ES0401', 'Análise e Projeto de Software', 'ES0301'],
  ['ES0402', 'Projeto Integrador IV', 'ES0301'],
  ['ES0403', 'Inteligência Artificial', 'ES0302'],
]
const HIST: [string, string, string][] = [
  ['ES0101', '8,5', 'aprovado'],
  ['ES0102', '7,0', 'aprovado'],
  ['ES0103', '6,5', 'aprovado'],
  ['ES0201', '4,0', 'reprovado'],
  ['ES0202', '9,0', 'aprovado'],
]

export function SceneGrade() {
  return (
    <div className="scene-fit" aria-hidden="true">
      <div className="scene scene--grade">
        <Win title="grade-curricular.pdf" className="w-pdf" data-on="0.37" extra={<em className="pdf__pg">1/3 · 62%</em>}>
          <div className="paper">
            <p className="paper__h">Matriz curricular · curso de exemplo</p>
            <div className="paper__t">
              <span>código</span><span>componente</span><span>pré-req.</span>
              {PDF_ROWS.map(([c, n, r]) => (
                <div className="paper__r" key={c}><span>{c}</span><span>{n}</span><span>{r}</span></div>
              ))}
            </div>
            <i className="marker" data-steps="0.04 0.34 7" />
          </div>
        </Win>

        <Win title="GURI · Histórico" className="w-hist" data-on="0.37">
          <div className="hist">
            {HIST.map(([c, n, s], i) => (
              <div className={`hist__r${s === 'reprovado' ? ' is-bad' : ''}`} key={c} data-on={(0.4 + i * 0.03).toFixed(2)}>
                <span>{c}</span><b className="num">{n}</b><span>{s}</span>
              </div>
            ))}
          </div>
        </Win>

        {/* a conta de cabeça: a reprovada no histórico aponta para quem ela tranca na matriz, e daí para
            quem essa tranca. Duas setas em cadeia; no celular elas correm pela margem direita */}
        <svg className="think think--d" viewBox="0 0 520 300">
          <path pathLength={1} data-on="0.72" d="M318 195 C 292 195, 278 189, 252 189" />
          <path className="tip" data-on="0.76" d="M259 184 L 252 189 L 259 194" />
          <path pathLength={1} data-on="0.8" d="M252 193 C 282 197, 284 227, 252 231" />
          <path className="tip" data-on="0.84" d="M259 226 L 252 231 L 259 236" />
        </svg>
        <svg className="think think--m" viewBox="0 0 350 548">
          <path pathLength={1} data-on="0.72" d="M232 443 C 300 443, 340 400, 340 330 C 340 262, 340 212, 318 208" />
          <path className="tip" data-on="0.76" d="M325 203 L 318 208 L 325 213" />
          <path pathLength={1} data-on="0.8" d="M318 213 C 344 218, 344 250, 318 255" />
          <path className="tip" data-on="0.84" d="M325 250 L 318 255 L 325 260" />
        </svg>
        <span className="q q--1" data-on="0.75" style={{ left: 274, top: 172 }}>?</span>
        <span className="q q--2" data-on="0.83" style={{ left: 266, top: 202 }}>?</span>
        <p className="sum" data-on="0.88">ES0201 reprovada… então ES0302 atrasa? <b>e a ES0403?</b></p>
      </div>
    </div>
  )
}

/* Calendário e Biblioteca: cardápio, acervo e caderno, cada um num lugar, e cada vez mais longe */
export function SceneCalendario() {
  return (
    <div className="scene-fit" aria-hidden="true">
      <div className="scene scene--cal" data-on="0.5">
        <svg className="links" viewBox="0 0 520 300">
          <path data-on="0.56" d="M222 70 C 256 56, 270 56, 298 60" />
          <path data-on="0.62" d="M90 132 C 96 180, 120 206, 150 214" />
          <path data-on="0.68" d="M420 136 C 418 180, 396 206, 362 214" />
        </svg>

        <Win title="Cardápio do RU · semana" className="w-ru" data-on="0.02">
          <div className="ru">
            {['seg', 'ter', 'qua', 'qui', 'sex'].map((d) => <span key={d} className={`ru__d${d === 'qua' ? ' is-today' : ''}`}>{d}</span>)}
            {['arroz, feijão, frango', 'massa, molho, salada', 'arroz, feijão, carne', 'risoto, legumes', 'arroz, peixe, purê'].map((m, i) => <span key={i} className={`ru__m${i === 2 ? ' is-today' : ''}`}>{m}</span>)}
          </div>
        </Win>

        <Win title="Pergamum · busca" className="w-perg" data-on="0.08">
          <p className="perg__q"><Search strokeWidth={2} />engenharia de software</p>
          <div className="perg__r"><b>Engenharia de software</b><span>005.1 · 3 exemplares · Alegrete</span></div>
          <div className="perg__r"><b>Engenharia de software (e-book)</b><span>acesso pelo portal</span></div>
          <p className="gone" data-on="0.5">foi para o FaculDoug</p>
        </Win>

        <div className="paper-note" data-on="0.14">
          <p className="paper-note__d">qua</p>
          <p>levar o caderno de POO</p>
          <p>lista 3 até 23:59 (?)</p>
          <p className="strike">almoço no RU, ver cardápio</p>
          <p className="gone" data-on="0.3">foi para o FaculDoug</p>
        </div>

        <span className="far far--1" data-on="0.58" style={{ left: 222, top: 30 }}>outra aba</span>
        <span className="far far--2" data-on="0.64" style={{ left: 40, top: 174 }}>no bolso</span>
        <span className="far far--3" data-on="0.7" style={{ left: 404, top: 176 }}>outro login</span>
      </div>
    </div>
  )
}

/* Fecho: o "um login para cada sistema" do lado Sem */
export function SceneLogins() {
  return (
    <div className="logins" aria-hidden="true">
      {['GURI', 'Moodle', 'Conta Google', 'Pergamum'].map((s, i) => (
        <div className="login" key={s} style={{ ['--n' as string]: i }}>
          <p className="login__h"><Lock strokeWidth={1.8} />{s}</p>
          <span className="login__f"><span>usuário</span></span>
          <span className="login__f login__f--pw"><span>••••••••</span></span>
        </div>
      ))}
    </div>
  )
}

