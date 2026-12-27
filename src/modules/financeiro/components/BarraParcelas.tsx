/** Um bloco por parcela. Acima de 24 parcelas os blocos não caberiam, então vira uma barra contínua. */
export function BarraParcelas({ pagas, total }: { pagas: number; total: number }) {
  if (total > 24)
    return (
      <div aria-hidden="true" className="h-6 overflow-hidden rounded bg-claro">
        <div className="anima-crescer h-full bg-cobalto" style={{ width: `${(pagas / total) * 100}%` }} />
      </div>
    )
  return (
    <div aria-hidden="true" className="flex gap-[3px]">
      {Array.from({ length: total }, (_, i) => (
        <div key={i} className={`h-6 flex-1 rounded-[3px] ${i < pagas ? 'bg-cobalto' : 'bg-claro'}`} />
      ))}
    </div>
  )
}
