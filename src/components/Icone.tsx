const DESENHOS = {
  lixeira: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  check: 'M5 12.5 10 17.5 19.5 7',
  anterior: 'M15 5l-7 7 7 7',
  proximo: 'M9 5l7 7-7 7',
  cartao: 'M3 6h18v12H3zM3 10h18M7 14.5h3',
  fechar: 'M6 6l12 12M18 6 6 18',
}

export function Icone({ nome, tamanho = 20 }: { nome: keyof typeof DESENHOS; tamanho?: number }) {
  return (
    <svg aria-hidden="true" width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <path d={DESENHOS[nome]} />
    </svg>
  )
}
