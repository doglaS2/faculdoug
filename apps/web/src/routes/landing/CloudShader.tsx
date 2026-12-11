import { useEffect, useRef } from 'react';

// Shader de nuvens volumétricas do hero da landing (`#cloud-shader-canvas`).
// Harmonizado com as paletas claro (#0131CD Klein Blue, #FFFFFF, #B9FC01 Acid Lime) e escuro (#040B24, #0131CD, #B9FC01).
// Suspende o RAF fora da viewport, com modal aberto, aba oculta ou durante `theme-switching`;
// libera o contexto WebGL no unmount e expõe `data-shader-speed="0"` em movimento reduzido.

const VS = `
  attribute vec2 a_pos;
  void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }
`;

const FS = `
  precision mediump float;
  uniform vec2 u_res;
  uniform float u_time;
  uniform float u_dark;
  uniform vec2 u_mouse;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.54;
    mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
    for (int i = 0; i < 3; i++) {
      v += a * noise(p);
      p = rot * p * 2.02 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 uv = gl_FragCoord.xy / u_res.xy;
    vec2 p = (gl_FragCoord.xy - 0.5 * u_res.xy) / min(u_res.x, u_res.y);

    float t = u_time * 0.075;
    vec2 drift = vec2(t * 1.15, t * 0.25) + (u_mouse - 0.5) * 0.18;

    vec2 q = vec2(
      fbm(p * 1.6 + drift),
      fbm(p * 1.6 + vec2(5.2, 1.3) - drift * 0.6)
    );
    float f = fbm(p * 1.9 + 2.4 * q + vec2(t * 0.45, -t * 0.2));
    float cloud = smoothstep(0.22, 0.86, f);
    float wisp = smoothstep(0.35, 0.92, fbm(p * 3.0 - drift * 1.3));
    float band = smoothstep(0.42, 0.90, fbm(p * 1.35 + q * 1.6 - drift * 0.5));

    // Paleta #0131CD (azul elétrico vivo) + #FFFFFF + #B9FC01 (lima elétrico vivo) em todo o fundo da landing
    vec3 lightWhite = vec3(0.992, 0.996, 1.000);
    vec3 kleinBlue = vec3(0.004, 0.192, 0.804);
    vec3 acidLime = vec3(0.725, 0.988, 0.004);
    float lightBlueMask = smoothstep(0.22, 0.80, cloud) * 0.44 + smoothstep(0.35, 0.86, band) * 0.16;
    float lightLimeMask = smoothstep(0.30, 0.86, wisp) * 0.66;
    vec3 colLight = mix(lightWhite, kleinBlue, clamp(lightBlueMask, 0.0, 0.56));
    colLight = mix(colLight, acidLime, lightLimeMask);

    // Modo escuro: Klein Midnight #040B24 + nuvens #0131CD + brilho lima vivo #B9FC01
    vec3 darkSkyTop = vec3(0.024, 0.075, 0.240);
    vec3 darkSkyBot = vec3(0.016, 0.043, 0.141);
    vec3 darkSky = mix(darkSkyBot, darkSkyTop, uv.y);
    float limeGlow = smoothstep(0.42, 0.90, wisp);
    vec3 colDark = mix(darkSky, kleinBlue, cloud * 0.80);
    colDark = mix(colDark, acidLime, limeGlow * 0.62);

    gl_FragColor = vec4(mix(colLight, colDark, u_dark), 1.0);
  }
`;

export function CloudShader({ dark, paused, reducedMotion }: { dark: boolean; paused: boolean; reducedMotion: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const state = useRef({
    targetDark: dark ? 1 : 0,
    currentDark: dark ? 1 : 0,
    paused,
    redraw: () => {},
    syncLoop: () => {},
  });

  useEffect(() => {
    state.current.paused = paused;
    state.current.syncLoop();
  }, [paused]);

  useEffect(() => {
    state.current.targetDark = dark ? 1 : 0;
    state.current.currentDark = dark ? 1 : 0;
    state.current.redraw();
  }, [dark]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const s = state.current;
    let mouseX = 0.5;
    let mouseY = 0.5;
    const onPointer = (e: PointerEvent) => {
      mouseX = e.clientX / Math.max(window.innerWidth, 1);
      mouseY = 1.0 - e.clientY / Math.max(window.innerHeight, 1);
    };
    const cleanups: (() => void)[] = [];

    const gl = canvas.getContext('webgl', { alpha: true, antialias: true });
    if (!gl) {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const draw = () => {
        canvas.width = canvas.clientWidth;
        canvas.height = canvas.clientHeight;
        const isDark = document.documentElement.classList.contains('dark');
        const grad = ctx.createRadialGradient(
          canvas.width * 0.5,
          canvas.height * 0.25,
          20,
          canvas.width * 0.5,
          canvas.height * 0.35,
          canvas.width * 0.7,
        );
        if (isDark) {
          grad.addColorStop(0, 'rgba(1, 49, 205, 0.38)');
          grad.addColorStop(0.55, 'rgba(185, 252, 1, 0.16)');
          grad.addColorStop(1, 'rgba(4, 11, 36, 0)');
        } else {
          grad.addColorStop(0, 'rgba(1, 49, 205, 0.16)');
          grad.addColorStop(0.55, 'rgba(185, 252, 1, 0.22)');
          grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        }
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      };
      draw();
      s.redraw = draw;
      s.syncLoop = () => {};
      window.addEventListener('resize', draw);
      return () => {
        window.removeEventListener('resize', draw);
        s.redraw = () => {};
      };
    }

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    };
    const vs = compile(gl.VERTEX_SHADER, VS);
    const fs = compile(gl.FRAGMENT_SHADER, FS);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const posLoc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    const uRes = gl.getUniformLocation(prog, 'u_res');
    const uTime = gl.getUniformLocation(prog, 'u_time');
    const uDark = gl.getUniformLocation(prog, 'u_dark');
    const uMouse = gl.getUniformLocation(prog, 'u_mouse');

    let cloudVisible = true;
    let elapsed = 0;
    let lastNow: number | null = null;
    let raf = 0;

    const render = (time: number, darkVal: number) => {
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, time);
      gl.uniform1f(uDark, darkVal);
      gl.uniform2f(uMouse, mouseX, mouseY);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };
    s.redraw = () => render(elapsed, s.currentDark);

    const resize = () => {
      const scale = 0.42;
      canvas.width = Math.max(160, Math.floor(canvas.clientWidth * scale));
      canvas.height = Math.max(100, Math.floor(canvas.clientHeight * scale));
      gl.viewport(0, 0, canvas.width, canvas.height);
      s.redraw();
    };
    resize();
    window.addEventListener('resize', resize);
    cleanups.push(() => window.removeEventListener('resize', resize));

    const canRun = () =>
      !reducedMotion &&
      cloudVisible &&
      !s.paused &&
      !document.hidden &&
      !document.documentElement.classList.contains('theme-switching');

    const stopLoop = () => {
      if (raf !== 0) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      lastNow = null;
    };

    const frame = (now: number) => {
      raf = 0;
      if (!canRun()) {
        lastNow = null;
        return;
      }
      if (lastNow !== null) {
        elapsed += Math.min((now - lastNow) * 0.001, 0.05);
      }
      lastNow = now;
      s.currentDark += (s.targetDark - s.currentDark) * 0.16;
      render(elapsed, s.currentDark);
      raf = requestAnimationFrame(frame);
    };

    const syncLoop = () => {
      if (canRun()) {
        if (raf === 0) raf = requestAnimationFrame(frame);
      } else {
        stopLoop();
      }
    };
    s.syncLoop = syncLoop;

    if (reducedMotion) {
      render(0, s.currentDark);
    } else {
      window.addEventListener('pointermove', onPointer);
      cleanups.push(() => window.removeEventListener('pointermove', onPointer));
      document.addEventListener('visibilitychange', syncLoop);
      cleanups.push(() => document.removeEventListener('visibilitychange', syncLoop));
      const classObserver = new MutationObserver(() => syncLoop());
      classObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
      cleanups.push(() => classObserver.disconnect());
      if ('IntersectionObserver' in window) {
        const io = new IntersectionObserver(
          (entries) => {
            cloudVisible = entries[0]?.isIntersecting ?? true;
            syncLoop();
          },
          { threshold: 0.01 },
        );
        io.observe(canvas);
        cleanups.push(() => io.disconnect());
      }
      syncLoop();
      cleanups.push(stopLoop);
    }

    return () => {
      for (const c of cleanups) c();
      s.redraw = () => {};
      s.syncLoop = () => {};
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      queueMicrotask(() => {
        if (!canvas.isConnected) gl.getExtension('WEBGL_lose_context')?.loseContext();
      });
    };
  }, [reducedMotion]);

  return (
    <canvas
      ref={canvasRef}
      id="cloud-shader-canvas"
      aria-hidden="true"
      data-shader-speed={reducedMotion ? '0' : '1'}
      className="pointer-events-none fixed inset-0 z-0 h-full w-full"
    />
  );
}
