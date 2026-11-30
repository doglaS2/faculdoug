import { useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { useTheme } from '@/lib/theme';

// Shader de nuvens em WebGL dos `.html` de Início, Cadeiras, Calendário e Horas (`#cloud-shader-canvas` com a
// `.cloud-mask`; design.md §13.4 item 9): mesmo shader, escala 0.4 da resolução, máscara e troca de tema do `.html`.
// Em todas as rotas /app/* desde a emenda F5.9, com a linha colLight rosa-lilás do aprovador no tema claro.
// Pausa com a aba oculta, durante a onda de troca de tema e com um pop-up aberto (`pauseCloud`); com movimento
// reduzido desenha um quadro só e expõe `data-shader-speed="0"`.

const VS = `attribute vec2 a_pos; void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }`;
const FS = `
  precision mediump float;
  uniform vec2 u_res;
  uniform float u_time;
  uniform float u_dark;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
  float noise(vec2 p){
    vec2 i = floor(p), f = fract(p), u = f*f*(3.0-2.0*f);
    return mix(mix(hash(i), hash(i+vec2(1,0)), u.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y);
  }
  float fbm(vec2 p){
    float v = 0.0, a = 0.54;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for(int i=0;i<3;i++){ v += a*noise(p); p = rot*p*2.02+vec2(1.7,9.2); a*=0.5; }
    return v;
  }
  void main(){
    vec2 p = (gl_FragCoord.xy - 0.5*u_res.xy)/min(u_res.x, u_res.y);
    float t = u_time * 0.06;
    vec2 q = vec2(fbm(p*1.5 + vec2(t, t*0.2)), fbm(p*1.5 + vec2(5.2,1.3) - t*0.4));
    float cloud = smoothstep(0.28, 0.88, fbm(p*2.0 + 2.2*q + vec2(t*0.35, -t*0.15)));
    vec3 colLight = mix(vec3(0.97,0.94,0.99), vec3(0.91,0.66,0.88), cloud*0.7);
    vec3 colDark = mix(vec3(0.03,0.03,0.06), vec3(0.25,0.16,0.48), cloud*0.75);
    gl_FragColor = vec4(mix(colLight, colDark, u_dark), 1.0);
  }
`;

let pauses = 0;
/** Pausa o shader enquanto `active` (os pop-ups de Calendário e Horas fazem isso no `.html`). */
export function usePauseCloud(active: boolean) {
  useEffect(() => {
    if (!active) return;
    pauses += 1;
    return () => {
      pauses -= 1;
    };
  }, [active]);
}

export function CloudBackdrop() {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion() ?? false;
  const { resolved } = useTheme();
  const renderOnce = useRef<((d: number) => void) | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const gl = canvas.getContext('webgl', { alpha: true });
    if (!gl) return;
    const mk = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, mk(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, mk(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const uRes = gl.getUniformLocation(prog, 'u_res');
    const uTime = gl.getUniformLocation(prog, 'u_time');
    const uDark = gl.getUniformLocation(prog, 'u_dark');
    let lastElapsed = 0;
    let targetDark = document.documentElement.classList.contains('dark') ? 1 : 0;
    let currentDark = targetDark;

    const draw = (dark: number) => {
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, lastElapsed);
      gl.uniform1f(uDark, dark);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };
    const resize = () => {
      canvas.width = Math.max(160, Math.floor(canvas.clientWidth * 0.4));
      canvas.height = Math.max(90, Math.floor(canvas.clientHeight * 0.4));
      gl.viewport(0, 0, canvas.width, canvas.height);
      draw(currentDark);
    };
    resize();
    window.addEventListener('resize', resize);

    renderOnce.current = (d) => {
      targetDark = d;
      currentDark = d;
      draw(d);
    };
    setReady(true);

    let raf = 0;
    if (!reduced) {
      const start = performance.now();
      const loop = (now: number) => {
        const switching = document.documentElement.classList.contains('theme-switching');
        if (pauses === 0 && !switching && !document.hidden) {
          lastElapsed = (now - start) * 0.001;
          currentDark += (targetDark - currentDark) * 0.16;
          draw(currentDark);
        }
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    }
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      renderOnce.current = null;
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    };
  }, [reduced]);

  useEffect(() => {
    renderOnce.current?.(resolved === 'dark' ? 1 : 0);
  }, [resolved, ready]);

  return (
    <canvas
      ref={ref}
      id="cloud-shader-canvas"
      aria-hidden="true"
      data-cloud-backdrop
      data-shader-speed={reduced ? '0' : '1'}
      className="cloud-mask pointer-events-none absolute inset-x-0 top-0 h-[340px] w-full"
    />
  );
}
