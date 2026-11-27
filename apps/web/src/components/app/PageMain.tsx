import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router';

/**
 * Área de conteúdo da tela que ainda não tem design do aprovador (Detalhe da cadeira): mantém a estrutura
 * anterior dentro do `AppShell` (design.md §13.4).
 */
export function PageMain({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <motion.main
      key={pathname}
      className="flex-1 px-4 py-6 lg:px-8"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: 'easeOut' }}
    >
      {children}
    </motion.main>
  );
}
