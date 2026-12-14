// Magic UI BentoGrid (https://magicui.design/r/bento-grid.json), MIT.
// Alterações para esta página: o link de CTA (shadcn Button + @radix-ui/react-icons) saiu, porque as
// células descrevem seções do app e não levam a lugar nenhum; cores neutral-* trocadas pelos tokens do app;
// conteúdo alinhado ao topo (justify-start) para os ícones ficarem na mesma altura em toda linha.
import { type ComponentPropsWithoutRef, type ReactNode } from "react"

import { cn } from "../../lib/utils"

interface BentoGridProps extends ComponentPropsWithoutRef<"div"> {
  children: ReactNode
  className?: string
}

interface BentoCardProps extends ComponentPropsWithoutRef<"div"> {
  name: string
  className: string
  background: ReactNode
  Icon: React.ElementType
  description: string
}

const BentoGrid = ({ children, className, ...props }: BentoGridProps) => {
  return (
    <div
      className={cn(
        "grid w-full auto-rows-[22rem] grid-cols-3 gap-4",
        className
      )}
      {...props}
    >
      {children}
    </div>
  )
}

const BentoCard = ({
  name,
  className,
  background,
  Icon,
  description,
  ...props
}: BentoCardProps) => (
  <div
    key={name}
    className={cn(
      "group relative col-span-3 flex flex-col justify-start overflow-hidden rounded-xl",
      // light styles (tokens: --glass-bg, --glass-card-shadow e a sombra do .meta-glass-pill)
      "bg-glass [box-shadow:inset_0_0_0_1px_rgba(1,49,205,.12),0_2px_10px_-2px_rgba(15,16,28,.08),0_14px_36px_-8px_rgba(15,16,28,.18)]",
      className
    )}
    {...props}
  >
    <div>{background}</div>
    <div className="p-4">
      <div className="pointer-events-none z-10 flex transform-gpu flex-col gap-1 transition-transform duration-300 lg:group-hover:-translate-y-1">
        <Icon className="h-9 w-9 origin-left transform-gpu text-primary transition-transform duration-300 ease-in-out group-hover:scale-75" strokeWidth={1.5} />
        <h3 className="text-base font-semibold text-ink">
          {name}
        </h3>
        <p className="max-w-lg text-[13px] leading-snug text-muted">{description}</p>
      </div>
    </div>

    <div className="pointer-events-none absolute inset-0 transform-gpu transition-colors duration-300 group-hover:bg-primary/3" />
  </div>
)

export { BentoCard, BentoGrid }
