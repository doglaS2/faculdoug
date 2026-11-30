// Derivado de React Bits (https://github.com/DavidHDev/react-bits), Copyright (c) 2026 David Haz, MIT + Commons Clause; ver LICENSE-react-bits.md
//
// Filtros SVG de vidro líquido dos `.html` de docs/designs (`#meta-glass-dock` e `#meta-glass-btn`) e o script
// que monta os mapas de deslocamento e liga a classe `svg-glass-ok` (design.md §13.4 item 4), como estão.
// Renderizado uma vez pelo AppShell; as regras `html.svg-glass-ok .meta-glass-*` ficam em design-glass.css.
import { useEffect } from 'react';

function buildGlassDisplacementUri(w: number, h: number, radius: number, borderW: number, blurPx: number, idSuffix: string) {
  const edge = Math.min(w, h) * (borderW * 0.5);
  const svg = `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="rg-${idSuffix}" x1="100%" y1="0%" x2="0%" y2="0%"><stop offset="0%" stop-color="#0000"/><stop offset="100%" stop-color="red"/></linearGradient><linearGradient id="bg-${idSuffix}" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#0000"/><stop offset="100%" stop-color="blue"/></linearGradient></defs><rect x="0" y="0" width="${w}" height="${h}" fill="black"/><rect x="0" y="0" width="${w}" height="${h}" rx="${radius}" fill="url(#rg-${idSuffix})"/><rect x="0" y="0" width="${w}" height="${h}" rx="${radius}" fill="url(#bg-${idSuffix})" style="mix-blend-mode:difference"/><rect x="${edge}" y="${edge}" width="${w - edge * 2}" height="${h - edge * 2}" rx="${radius}" fill="hsl(0 0% 50% / 0.93)" style="filter:blur(${blurPx}px)"/></svg>`;
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}

// configuracoes.html monta os mapas com 366 px de largura no dock e desfoque de 8 px no botão; os demais .html, 360 e 9.
const MAPS = {
  default: { dock: buildGlassDisplacementUri(360, 64, 32, 0.07, 11, 'dock'), btn: buildGlassDisplacementUri(80, 40, 20, 0.09, 9, 'btn') },
  configuracoes: { dock: buildGlassDisplacementUri(366, 64, 32, 0.07, 11, 'dock'), btn: buildGlassDisplacementUri(80, 40, 20, 0.09, 8, 'btn') },
};

export function LiquidGlassFilters({ variant = 'default' }: { variant?: keyof typeof MAPS }) {
  const maps = MAPS[variant];
  useEffect(() => {
    const isWebkit = /Safari/.test(navigator.userAgent) && !/Chrome/.test(navigator.userAgent);
    const isFirefox = /Firefox/.test(navigator.userAgent);
    if (isWebkit || isFirefox) return;
    document.documentElement.classList.add('svg-glass-ok');
    return () => document.documentElement.classList.remove('svg-glass-ok');
  }, []);

  return (
    <svg aria-hidden="true" width="0" height="0" className="pointer-events-none fixed opacity-0" data-liquid-glass-filters>
      <defs>
        <filter id="meta-glass-dock" colorInterpolationFilters="sRGB" x="0%" y="0%" width="100%" height="100%">
          <feImage id="meta-glass-dock-map" href={maps.dock} x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" result="map" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale="-180" xChannelSelector="R" yChannelSelector="B" result="dispRed" />
          <feColorMatrix in="dispRed" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="red" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale="-170" xChannelSelector="R" yChannelSelector="B" result="dispGreen" />
          <feColorMatrix in="dispGreen" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="green" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale="-160" xChannelSelector="R" yChannelSelector="B" result="dispBlue" />
          <feColorMatrix in="dispBlue" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="blue" />
          <feBlend in="red" in2="green" mode="screen" result="rg" />
          <feBlend in="rg" in2="blue" mode="screen" result="output" />
          <feGaussianBlur in="output" stdDeviation="0.5" />
        </filter>
        <filter id="meta-glass-btn" colorInterpolationFilters="sRGB" x="0%" y="0%" width="100%" height="100%">
          <feImage id="meta-glass-btn-map" href={maps.btn} x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" result="map" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale="-120" xChannelSelector="R" yChannelSelector="B" result="dispRed" />
          <feColorMatrix in="dispRed" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="red" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale="-112" xChannelSelector="R" yChannelSelector="B" result="dispGreen" />
          <feColorMatrix in="dispGreen" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="green" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale="-104" xChannelSelector="R" yChannelSelector="B" result="dispBlue" />
          <feColorMatrix in="dispBlue" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="blue" />
          <feBlend in="red" in2="green" mode="screen" result="rg" />
          <feBlend in="rg" in2="blue" mode="screen" result="output" />
          <feGaussianBlur in="output" stdDeviation="0.4" />
        </filter>
      </defs>
    </svg>
  );
}
