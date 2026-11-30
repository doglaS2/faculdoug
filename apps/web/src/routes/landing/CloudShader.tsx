import { useEffect, useRef } from 'react';

// Shader de nuvens do hero, portado do <script> de docs/designs/landing/landingpage.html ("1. WEBGL VOLUMETRIC
// CLOUD SHADER"). Pausa fora da viewport (IntersectionObserver) e com o modal aberto; com movimento reduzido,
// desenha um quadro só e expõe data-shader-speed="0" (design.md §13.4 item 7).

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
    float f = fbm(p * 2.1 + 2.4 * q + vec2(t * 0.45, -t * 0.2));
    float cloud = smoothstep(0.28, 0.88, f);
    float wisp = smoothstep(0.45, 0.95, fbm(p * 3.4 - drift * 1.4));

    vec3 lightSkyTop = vec3(0.85, 0.88, 0.99);
    vec3 lightSkyBot = vec3(0.97, 0.97, 0.99);
    vec3 lightSky = mix(lightSkyBot, lightSkyTop, uv.y);
    vec3 lightCloud = vec3(1.0, 1.0, 1.0);
    vec3 lightTint = vec3(0.83, 0.77, 0.99);
    vec3 colLight = mix(lightSky, lightTint, wisp * 0.35);
    colLight = mix(colLight, lightCloud, cloud * 0.85);

    vec3 darkSkyTop = vec3(0.05, 0.04, 0.12);
    vec3 darkSkyBot = vec3(0.03, 0.03, 0.05);
    vec3 darkSky = mix(darkSkyBot, darkSkyTop, uv.y);
    vec3 darkCloud = vec3(0.26, 0.17, 0.48);
    vec3 darkGlow = vec3(0.49, 0.31, 0.88);
    vec3 colDark = mix(darkSky, darkCloud, cloud * 0.82);
    colDark = mix(colDark, darkGlow, wisp * cloud * 0.52);

    gl_FragColor = vec4(mix(colLight, colDark, u_dark), 1.0);
  }
`;

export function CloudShader({ dark, paused, reducedMotion }: { dark: boolean; paused: boolean; reducedMotion: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const state = useRef({ targetDark: dark ? 1 : 0, currentDark: dark ? 1 : 0, paused, redraw: () => {} });

  useEffect(() => {
    state.current.paused = paused;
  }, [paused]);

  useEffect(() => {
    // A troca de tema é instantânea no shader (o design aplica o valor direto e redesenha um quadro).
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
      // Sem WebGL: o gradiente 2D do design.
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
          grad.addColorStop(0, 'rgba(124, 58, 237, 0.32)');
          grad.addColorStop(1, 'rgba(7, 7, 12, 0)');
        } else {
          grad.addColorStop(0, 'rgba(196, 181, 253, 0.45)');
          grad.addColorStop(1, 'rgba(248, 248, 251, 0)');
        }
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      };
      draw();
      s.redraw = draw;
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
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FS));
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
    let lastElapsed = 0;
    const render = (elapsed: number, darkVal: number) => {
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, elapsed);
      gl.uniform1f(uDark, darkVal);
      gl.uniform2f(uMouse, mouseX, mouseY);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };
    s.redraw = () => render(lastElapsed, s.currentDark);

    const resize = () => {
      // Soft volumetric clouds look identical at 0.42x internal scale while cutting GPU fill-rate by ~90%
      const scale = 0.42;
      canvas.width = Math.max(160, Math.floor(canvas.clientWidth * scale));
      canvas.height = Math.max(100, Math.floor(canvas.clientHeight * scale));
      gl.viewport(0, 0, canvas.width, canvas.height);
      if (reducedMotion) s.redraw();
    };
    resize();
    window.addEventListener('resize', resize);
    cleanups.push(() => window.removeEventListener('resize', resize));

    if (reducedMotion) {
      // Parado: um quadro só.
      render(0, s.currentDark);
    } else {
      window.addEventListener('pointermove', onPointer);
      cleanups.push(() => window.removeEventListener('pointermove', onPointer));
      if ('IntersectionObserver' in window) {
        const io = new IntersectionObserver(
          (entries) => {
            cloudVisible = entries[0]?.isIntersecting ?? true;
          },
          { threshold: 0.01 },
        );
        io.observe(canvas);
        cleanups.push(() => io.disconnect());
      }
      const start = performance.now();
      let raf = 0;
      const frame = (now: number) => {
        if (cloudVisible && !s.paused && !document.hidden) {
          const elapsed = (now - start) * 0.001;
          lastElapsed = elapsed;
          s.currentDark += (s.targetDark - s.currentDark) * 0.16;
          render(elapsed, s.currentDark);
        }
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
      cleanups.push(() => cancelAnimationFrame(raf));
    }

    return () => {
      for (const c of cleanups) c();
      s.redraw = () => {};
    };
  }, [reducedMotion]);

  return (
    <canvas
      ref={canvasRef}
      id="cloud-shader-canvas"
      aria-hidden="true"
      data-shader-speed={reducedMotion ? '0' : '1'}
      className="cloud-mask absolute inset-x-0 top-0 w-full h-[640px] pointer-events-none"
    />
  );
}
