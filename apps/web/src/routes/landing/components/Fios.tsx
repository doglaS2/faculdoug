// Derivado de React Bits (https://github.com/DavidHDev/react-bits), Copyright (c) 2026 David Haz, MIT + Commons Clause; ver LICENSE-react-bits.md
import { useEffect, useRef } from 'react'
import { bg, SCROLL_REST_MS } from '../bgState'

/* Fios: um feixe de linhas que atravessa a tela inteira e conta a mesma história da página.
   No lado escuro cada fio sai do feixe num ponto diferente e se embaraça; ao chegar na linha do meio
   eles se juntam e seguem pelo lado claro em paralelo, numa faixa calma. No fecho, quando o lado claro
   toma a tela, o emaranhado é empurrado para fora e sobra só a faixa.

   Adaptado de Threads, do React Bits (David Haz, MIT + Commons Clause): o ruído de Perlin, a tira
   instanciada por fio e a abertura dos fios em volta do ponteiro vêm de lá. Mudou: o embaraço cresce
   a partir da linha do meio (uSeam) em vez de crescer ao longo da tela, a cor é escolhida por lado, e
   o desenho vai direto para a tela (sem a passada extra de composição), para custar menos. */

const VERTEX = `#version 300 es
precision highp float;
in vec2 aPoint;
uniform float uTime;
uniform vec2 uResolution;
uniform float uCount;
uniform float uSeam;
uniform float uAmplitude;
uniform float uDistance;
uniform float uSpread;
uniform float uLift;
uniform float uBase;
uniform float uCalm;
uniform float uThickness;
uniform float uSoftness;
uniform float uWaves;
uniform float uFray;
uniform float uTaper;
uniform vec4 uPart;
out float vEdge;
out float vBand;
out float vDraw;
out float vAlpha;
out float vIndex;

float Perlin2D(vec2 P) {
  vec2 Pi = floor(P);
  vec4 Pf_Pfmin1 = P.xyxy - vec4(Pi, Pi + 1.0);
  vec4 Pt = vec4(Pi.xy, Pi.xy + 1.0);
  Pt = Pt - floor(Pt * (1.0 / 71.0)) * 71.0;
  Pt += vec2(26.0, 161.0).xyxy;
  Pt *= Pt;
  Pt = Pt.xzxz * Pt.yyww;
  vec4 hash_x = fract(Pt * (1.0 / 951.135664));
  vec4 hash_y = fract(Pt * (1.0 / 642.949883));
  vec4 grad_x = hash_x - 0.49999;
  vec4 grad_y = hash_y - 0.49999;
  vec4 grad_results = inversesqrt(grad_x * grad_x + grad_y * grad_y) * (grad_x * Pf_Pfmin1.xzxz + grad_y * Pf_Pfmin1.yyww);
  grad_results *= 1.4142135623730950;
  vec2 blend = Pf_Pfmin1.xy * Pf_Pfmin1.xy * Pf_Pfmin1.xy * (Pf_Pfmin1.xy * (Pf_Pfmin1.xy * 6.0 - 15.0) + 10.0);
  vec4 blend2 = vec4(blend, vec2(1.0 - blend));
  return dot(grad_results, blend2.zxzx * blend2.wwyy);
}

void main() {
  float perc = float(gl_InstanceID) / uCount;
  float x = aPoint.x;
  float pixel = 1.0 / max(uResolution.x, uResolution.y);
  // distância até a linha do meio, para dentro do lado escuro: 0 na linha, 1 na borda esquerda
  float dn = (uSeam - x) / 0.5;
  float start = 0.02 + perc * uFray;
  float tangle = smoothstep(start, max(0.78, start + 0.25), dn);
  float ts = uTime / 10.0;
  float knot = mix(
    Perlin2D(vec2(ts * 2.5, (x * uWaves + perc) * 2.5)),
    Perlin2D(vec2(ts * 3.5, (x * uWaves + ts) * 3.5)) / 1.5,
    clamp(dn, 0.0, 1.0) * 0.3
  );
  // no lado claro todos os fios seguem a mesma onda lenta: uma faixa, não um nó
  float sway = Perlin2D(vec2(ts * 1.2 + 31.0, x * 1.7 + ts * 0.5));
  // no lado claro o feixe se abre em leque a partir da linha do meio até ocupar a altura toda:
  // fios em ordem, cada um com a sua onda lenta (vizinhos ondulam parecido, então o campo flui)
  float fan = smoothstep(0.0, 0.9, (x - uSeam) / max(1.0 - uSeam, 0.001));
  float drift = Perlin2D(vec2(ts * 0.9 + perc * 1.4, x * 2.2 - ts * 0.3));
  float y = mix(uBase, 0.5, fan)
    + (perc - 0.5) * mix(uDistance * mix(1.0, uSpread, tangle), 0.94, fan)
    + knot * 0.25 * uAmplitude * tangle
    + tangle * uLift
    + sway * uCalm * (1.0 - fan)
    + drift * 0.06 * fan;
  vec2 local = vec2((x - 0.5) * uResolution.x, (y - 0.5) * uResolution.y);
  if (uPart.z > 0.0) {
    vec2 delta = local - uPart.xy;
    float pull = exp(-dot(delta, delta) / (uPart.w * uPart.w));
    local.y += delta.y * pull * uPart.z;
  }
  float blur = mix(0.3, 1.0, tangle) * perc;
  float width = 7.0 * uThickness * pixel * (1.0 - perc) * mix(1.0, 0.55, fan);
  float band = (width / 2.0 + 10.0 * uSoftness * pixel * blur) * uResolution.y;
  float draw = max(band, 1.0);
  local.y += aPoint.y * draw;
  gl_Position = vec4(local / (uResolution * 0.5), 0.0, 1.0);
  vEdge = aPoint.y * draw;
  vBand = band;
  vDraw = draw;
  vAlpha = (1.0 - smoothstep(0.0, 1.0, pow(perc, 0.3)) * uTaper) * mix(1.0, 0.5, fan);
  vIndex = perc;
}`

const FRAGMENT = `#version 300 es
precision highp float;
in float vEdge;
in float vBand;
in float vDraw;
in float vAlpha;
in float vIndex;
uniform float uSeamPx;
uniform vec3 uSemA;
uniform vec3 uSemB;
uniform vec3 uComA;
uniform vec3 uComB;
uniform vec2 uStrength;
out vec4 outColor;
void main() {
  float coverage = (1.0 - smoothstep(0.0, vDraw, abs(vEdge))) * (vBand / vDraw) * vAlpha;
  float side = smoothstep(uSeamPx - 0.5, uSeamPx + 0.5, gl_FragCoord.x);
  vec3 color = mix(mix(uSemA, uSemB, vIndex), mix(uComA, uComB, vIndex), side);
  float alpha = clamp(coverage * mix(uStrength.x, uStrength.y, side), 0.0, 1.0);
  outColor = vec4(color * alpha, alpha);
}`

const UNIFORMS = ['uTime', 'uResolution', 'uCount', 'uSeam', 'uAmplitude', 'uDistance', 'uSpread', 'uLift', 'uBase', 'uCalm', 'uThickness', 'uSoftness', 'uWaves', 'uFray', 'uTaper', 'uPart', 'uSeamPx', 'uSemA', 'uSemB', 'uComA', 'uComB', 'uStrength'] as const

/* Só tokens do app: lavender 200 e primary no lado escuro; primary e lavender 300 no lado claro. */
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
const SEM_A = rgb('#b8ccff'), SEM_B = rgb('#0131CD')
const COM_A = rgb('#0131CD'), COM_B = rgb('#86a7ff')

const LINES = 44
const SPEED = 0.6
// a deriva dos fios é lenta: 30 quadros por segundo bastam e custam metade
const IDLE_FRAME_MS = 1000 / 30 - 2
const MAX_RENDER_DIM = 1920
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader
  gl.deleteShader(shader)
  return null
}

export default function Fios({ paused = false }: { paused?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const pausedRef = useRef(paused)
  pausedRef.current = paused

  useEffect(() => {
    const canvas = canvasRef.current
    const gl = canvas?.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false })
    if (!canvas || !gl) return undefined
    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX)
    const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT)
    const program = gl.createProgram()
    if (!vertex || !fragment || !program) return undefined
    gl.attachShader(program, vertex)
    gl.attachShader(program, fragment)
    gl.linkProgram(program)
    gl.deleteShader(vertex)
    gl.deleteShader(fragment)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { gl.deleteProgram(program); return undefined }
    const u = {} as Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>
    UNIFORMS.forEach((name) => { u[name] = gl.getUniformLocation(program, name) })

    const vao = gl.createVertexArray()
    const buffer = gl.createBuffer()
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    const point = gl.getAttribLocation(program, 'aPoint')
    gl.enableVertexAttribArray(point)
    gl.vertexAttribPointer(point, 2, gl.FLOAT, false, 0, 0)

    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    const mobile = matchMedia('(max-width: 860px)')
    // o tempo não começa em zero: o emaranhado já aparece formado, também com movimento reduzido
    const state = { time: 12, cssW: 1, cssH: 1, segments: 0, pointer: [0, 0], target: [0, 0], presence: 0, inside: false, seam: -1, drawn: false }
    let raf = 0
    let last = 0
    let lastDraw = 0

    const buildStrip = (segments: number) => {
      if (segments === state.segments) return
      state.segments = segments
      const points = new Float32Array((segments + 1) * 4)
      for (let i = 0; i <= segments; i++) points.set([i / segments, -1, i / segments, 1], i * 4)
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW)
    }

    const render = () => {
      const w = canvas.width, h = canvas.height
      const scale = w / state.cssW
      gl.viewport(0, 0, w, h)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      gl.useProgram(program)
      gl.uniform1f(u.uTime, state.time)
      gl.uniform2f(u.uResolution, w, h)
      gl.uniform1f(u.uCount, LINES)
      gl.uniform1f(u.uSeam, bg.seam)
      gl.uniform1f(u.uSeamPx, bg.seam * w)
      gl.uniform1f(u.uAmplitude, 1.9)
      gl.uniform1f(u.uDistance, 0.14)
      gl.uniform1f(u.uSpread, 3.2)
      gl.uniform1f(u.uLift, 0.33)
      gl.uniform1f(u.uBase, 0.115)
      gl.uniform1f(u.uCalm, 0.05)
      gl.uniform1f(u.uThickness, 1.1)
      gl.uniform1f(u.uSoftness, 1.3)
      gl.uniform1f(u.uWaves, 2.3)
      gl.uniform1f(u.uFray, 0.42)
      gl.uniform1f(u.uTaper, 0.8)
      gl.uniform4f(u.uPart, state.pointer[0]! * scale, state.pointer[1]! * scale, state.presence * 1.1, Math.min(w, h) * 0.16)
      gl.uniform3f(u.uSemA, SEM_A[0], SEM_A[1], SEM_A[2])
      gl.uniform3f(u.uSemB, SEM_B[0], SEM_B[1], SEM_B[2])
      gl.uniform3f(u.uComA, COM_A[0], COM_A[1], COM_A[2])
      gl.uniform3f(u.uComB, COM_B[0], COM_B[1], COM_B[2])
      gl.uniform2f(u.uStrength, 0.78, 1.0)
      gl.bindVertexArray(vao)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (state.segments + 1) * 2, LINES)
      gl.bindVertexArray(null)
      state.seam = bg.seam
      state.drawn = true
    }

    const resize = () => {
      const width = Math.max(1, innerWidth), height = Math.max(1, innerHeight)
      const baseDpr = Math.min(devicePixelRatio || 1, 2)
      const longest = Math.max(width, height) * baseDpr
      const dpr = longest > MAX_RENDER_DIM ? (baseDpr * MAX_RENDER_DIM) / longest : baseDpr
      canvas.width = Math.max(1, Math.round(width * dpr))
      canvas.height = Math.max(1, Math.round(height * dpr))
      state.cssW = width
      state.cssH = height
      buildStrip(clamp(Math.round(width / 4), 96, 480))
      state.drawn = false
    }

    // o laço fica sempre de pé, mas só desenha quando algo mudou: o tempo, a linha do meio ou o ponteiro
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      if (document.hidden || mobile.matches) { last = 0; return }
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60
      last = now
      const scrolling = now - bg.scrollAt < SCROLL_REST_MS
      const moving = !pausedRef.current && !reduce && !scrolling
      if (moving) state.time += dt * SPEED
      const glide = 1 - Math.exp(-dt * 10)
      const dx = state.target[0]! - state.pointer[0]!, dy = state.target[1]! - state.pointer[1]!
      state.pointer[0]! += dx * glide
      state.pointer[1]! += dy * glide
      const want = state.inside && !reduce ? 1 : 0
      const dp = want - state.presence
      state.presence += dp * (1 - Math.exp(-dt * 4))
      const settling = Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05 || Math.abs(dp) > 0.002
      const due = moving && now - lastDraw >= IDLE_FRAME_MS
      if (due || settling || !state.drawn || state.seam !== bg.seam) { render(); lastDraw = now }
    }

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      state.target = [event.clientX - state.cssW / 2, state.cssH / 2 - event.clientY]
      if (!state.inside && state.presence < 0.01) state.pointer = [...state.target]
      state.inside = true
    }
    const onPointerLeave = () => { state.inside = false }
    const onResize = () => resize()

    resize()
    raf = requestAnimationFrame(frame)
    addEventListener('resize', onResize)
    addEventListener('pointermove', onPointerMove, { passive: true })
    document.documentElement.addEventListener('pointerleave', onPointerLeave)

    return () => {
      cancelAnimationFrame(raf)
      removeEventListener('resize', onResize)
      removeEventListener('pointermove', onPointerMove)
      document.documentElement.removeEventListener('pointerleave', onPointerLeave)
      gl.deleteBuffer(buffer)
      gl.deleteVertexArray(vao)
      gl.deleteProgram(program)
      if (!canvas.isConnected) gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  }, [])

  return <canvas ref={canvasRef} className="fios" aria-hidden="true" />
}
