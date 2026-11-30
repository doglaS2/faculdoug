// Editado (design.md §4): lê o tema do módulo próprio em vez de next-themes. Desde a F5.6, o toast é o dos
// `.html` de docs/designs (`showToast`): superfície, raio de 10 px, sem ícone, embaixo à direita.
import { useTheme } from "@/lib/theme"
import { Toaster as Sonner, type ToasterProps } from "sonner"

const Toaster = ({ ...props }: ToasterProps) => {
  const { choice: theme } = useTheme()

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      position="bottom-right"
      offset={{ bottom: 20, right: 16 }}
      mobileOffset={{ bottom: 80, right: 16 }}
      gap={8}
      icons={{ success: null, info: null, warning: null, error: null, loading: null }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast: "pointer-events-auto rounded-[10px] px-4 py-2.5 text-[14px] font-medium shadow-xl bg-[var(--surface)] text-[var(--text)]",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
