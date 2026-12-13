import { useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { useTheme } from '@/lib/theme';

// Shader de nuvens em WebGL nas rotas `/app/*` (`#cloud-shader-canvas`, tela inteira `fixed inset-0`).
// Paleta global #0131CD (Klein Blue) + #FFFFFF + #B9FC01 (Acid Lime) em claro e escuro.
// Suspende o loop requestAnimationFrame quando pausado/oculto/theme-switching.
// will-change: transform dá ao canvas a própria camada composta: sem ela, sob áreas roláveis e controles com
// backdrop-filter, o Chromium deixava faixas do canvas sem pintar e o `--bg` da página aparecia por elas.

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
    float t = u_time * 0.065;
    vec2 q = vec2(fbm(p*1.4 + vec2(t, t*0.22)), fbm(p*1.4 + vec2(5.2,1.3) - t*0.38));
    float cloud = smoothstep(0.22, 0.86, fbm(p*1.85 + 2.3*q + vec2(t*0.35, -t*0.18)));
    float wisp = smoothstep(0.35, 0.92, fbm(p*2.8 - vec2(t*0.42, -t*0.22)));
    float band = smoothstep(0.42, 0.90, fbm(p*1.3 + q*1.6 - vec2(t*0.25, t*0.30)));

    vec3 limeWhite = vec3(0.992, 0.996, 1.000);
    vec3 kleinBlue = vec3(0.004, 0.192, 0.804);
    vec3 acidLime = vec3(0.725, 0.988, 0.004);
    float lightBlueMask = smoothstep(0.22, 0.80, cloud) * 0.44 + smoothstep(0.35, 0.86, band) * 0.16;
    float lightLimeMask = smoothstep(0.30, 0.86, wisp) * 0.66;
    vec3 colLight = mix(limeWhite, kleinBlue, clamp(lightBlueMask, 0.0, 0.56));
    colLight = mix(colLight, acidLime, lightLimeMask);

    vec3 darkKleinBase = vec3(0.016, 0.043, 0.141);
    float limeGlow = smoothstep(0.42, 0.90, wisp);
    vec3 colDark = mix(darkKleinBase, kleinBlue, cloud * 0.80);
    colDark = mix(colDark, acidLime, limeGlow * 0.62);

    gl_FragColor = vec4(mix(colLight, colDark, u_dark), 1.0);
  }
`;

let pauses = 0;
const pauseListeners = new Set<() => void>();
function notifyPauseListeners() {
  for (const listener of pauseListeners) listener();
}

/** Pausa síncrona imediata do shader (antes de iniciar animações pesadas como a sidebar). */
export function pauseCloudSync() {
  pauses += 1;
  notifyPauseListeners();
}

export function resumeCloudSync() {
  pauses = Math.max(0, pauses - 1);
  notifyPauseListeners();
}

/** Pausa o shader enquanto `active` (suspende o RAF até retomar). */
export function usePauseCloud(active: boolean) {
  useEffect(() => {
    if (!active) return;
    pauseCloudSync();
    return () => {
      resumeCloudSync();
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
    const vs = mk(gl.VERTEX_SHADER, VS);
    const fs = mk(gl.FRAGMENT_SHADER, FS);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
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

    let elapsed = 0;
    let lastNow: number | null = null;
    let targetDark = document.documentElement.classList.contains('dark') ? 1 : 0;
    let currentDark = targetDark;
    let raf = 0;

    const draw = (dark: number) => {
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, elapsed);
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

    const canRun = () =>
      !reduced &&
      pauses === 0 &&
      !document.hidden &&
      !document.documentElement.classList.contains('theme-switching');

    const stopLoop = () => {
      if (raf !== 0) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      lastNow = null;
    };

    const loop = (now: number) => {
      raf = 0;
      if (!canRun()) {
        lastNow = null;
        return;
      }
      if (lastNow !== null) {
        elapsed += Math.min((now - lastNow) * 0.001, 0.05);
      }
      lastNow = now;
      currentDark += (targetDark - currentDark) * 0.16;
      draw(currentDark);
      raf = requestAnimationFrame(loop);
    };

    const syncLoop = () => {
      if (canRun()) {
        if (raf === 0) raf = requestAnimationFrame(loop);
      } else {
        stopLoop();
      }
    };

    const onVisibility = () => syncLoop();
    const classObserver = new MutationObserver(() => syncLoop());
    if (!reduced) {
      pauseListeners.add(syncLoop);
      document.addEventListener('visibilitychange', onVisibility);
      classObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
      syncLoop();
    }

    return () => {
      stopLoop();
      pauseListeners.delete(syncLoop);
      document.removeEventListener('visibilitychange', onVisibility);
      classObserver.disconnect();
      window.removeEventListener('resize', resize);
      renderOnce.current = null;
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      queueMicrotask(() => {
        if (!canvas.isConnected) gl.getExtension('WEBGL_lose_context')?.loseContext();
      });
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
      className="pointer-events-none fixed inset-0 z-0 h-full w-full will-change-transform"
    />
  );
}
