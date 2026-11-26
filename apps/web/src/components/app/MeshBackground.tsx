// Fundo com o gradiente mesh do Paper Shaders (design.md §8.3). Só é importado pelas rotas de
// login e landing, que são carregadas com React.lazy: o shader fica fora dos chunks de /app.
import { MeshGradient } from '@paper-design/shaders-react';
import { useReducedMotion } from 'motion/react';
import { useTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { MESH_SPEED, meshColors } from '@/styles/tokens';

const GRAIN =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='200'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";

export function MeshBackground({ className }: { className?: string }) {
  const { resolved } = useTheme();
  const reduced = useReducedMotion() ?? false;
  const speed = reduced ? 0 : MESH_SPEED;
  return (
    <div className={cn('absolute inset-0 overflow-hidden', className)} aria-hidden data-mesh-background>
      <MeshGradient
        key={resolved}
        colors={[...meshColors[resolved]]}
        speed={speed}
        data-shader-speed={String(speed)}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
      />
      {resolved === 'dark' ? (
        <div className="absolute inset-0 opacity-[0.08] mix-blend-overlay" style={{ backgroundImage: GRAIN }} />
      ) : null}
    </div>
  );
}
