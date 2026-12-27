import type { ReactNode } from 'react'

const PELE = 'var(--color-manga)', ARDOSIA = 'var(--color-ceu)', BRANCO = '#fff'
const DESENHOS: Record<string, ReactNode> = {
  financeiro: (
    <>
      <circle cx="29" cy="9" r="4" fill="var(--color-ouro)" />
      <path d="M10 20.5 8.5 15l6 2.600C17 16.3 20 15.5 23 15.500c8 0 13.5 4.8 13.5 11.2 0 3.7-1.8 6.6-4.5 8.700V41h-5v-3.200c-1.3.2-5.7.2-7 0V41h-5v-5.200c-1.8-1.2-3.2-2.8-4.2-4.600L6.5 30v-6.500h2.200c.3-1.1.7-2.1 1.3-3z" fill={PELE} />
      <path d="M20 20.200c2.3-.7 5-.7 7.2 0M14.2 23.500v.1M36.5 25c2.5.5 4.3-.8 4.3-2.8" />
    </>
  ),
  nos: (
    <>
      <path d="M31 15V9.500h4.500V19" fill={ARDOSIA} />
      <path d="M10.5 21.500V40h27V21.5" fill={BRANCO} />
      <path d="M6.5 24 24 9l17.5 15" />
      <path d="M24 35.500c-4.5-2.9-7-5.3-7-8.2 0-4 5.2-5 7-1.5 1.8-3.5 7-2.5 7 1.5 0 2.9-2.5 5.3-7 8.200z" fill={PELE} />
    </>
  ),
  compras: (
    <>
      <path d="M27.5 38.500H10.500a2 2 0 0 1-2-2v-24a2 2 0 0 1 2-2h20a2 2 0 0 1 2 2V21" fill={BRANCO} />
      <path d="M16 8h9v5h-9z" fill={ARDOSIA} />
      <path d="m12.5 19 1.5 1.5 2.5-3M20.5 19.500H27M12.5 27l1.5 1.5 2.5-3" />
      <path d="M20 28.500h21L38.8 41H22.200z" fill={PELE} />
      <path d="m25 28.5 4-6M36 28.500l-4-6M27.5 32.500V37M33.5 32.500V37" />
    </>
  ),
}

/** Ilustração do módulo dentro de um círculo. Módulo sem desenho fica sem ícone. */
export function IconeModulo({ id }: { id: string }) {
  if (!DESENHOS[id]) return null
  return (
    <span aria-hidden="true" className="flex size-14 shrink-0 items-center justify-center rounded-full border-[1.5px] border-suave/60 bg-fundo">
      <svg width={36} height={36} viewBox="0 0 48 48" fill="none" stroke="var(--color-tinta)" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">{DESENHOS[id]}</svg>
    </span>
  )
}
