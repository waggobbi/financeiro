import { hoje, iso, moeda } from '../../../lib/format'
import type { Lancamento } from '../types'

type Estado = 'pagar' | 'receber' | 'entrou' | 'saiu' | 'livre'

const COR: Record<Estado, string> = {
  pagar: 'bg-manga',
  receber: 'bg-ceu',
  entrou: 'bg-cobalto text-white',
  saiu: 'bg-claro',
  livre: 'bg-white border border-claro',
}
const LEGENDA: [Estado, string][] = [['entrou', 'Entrou'], ['saiu', 'Saiu'], ['pagar', 'Falta pagar'], ['receber', 'A receber']]
const SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

/** Quando o dia tem mais de um lançamento, a cor mostra o que mais pede atenção. */
function estadoDoDia(ls: Lancamento[]): Estado {
  if (ls.length === 0) return 'livre'
  const pendente = ls.filter((l) => !l.data_pagamento)
  if (pendente.some((l) => l.tipo === 'saida')) return 'pagar'
  if (pendente.length > 0) return 'receber'
  return ls.some((l) => l.tipo === 'entrada') ? 'entrou' : 'saiu'
}

export function Calendario({ mes, itens, onDia }: { mes: string; itens: Lancamento[]; onDia: (data: string) => void }) {
  const [y, m] = mes.split('-').map(Number)
  const folga = new Date(y, m - 1, 1).getDay()
  const ultimo = new Date(y, m, 0).getDate()
  const h = hoje()
  const porDia = new Map<string, Lancamento[]>()
  for (const l of itens) porDia.set(l.data_vencimento, [...(porDia.get(l.data_vencimento) ?? []), l])

  return (
    <div>
      <div key={mes} className="grid grid-cols-7 gap-1">
        {SEMANA.map((d) => <div key={d} className="pb-1 pl-0.5 text-[15px] font-semibold">{d}</div>)}
        {Array.from({ length: folga }, (_, i) => <div key={`f${i}`} />)}
        {Array.from({ length: ultimo }, (_, i) => {
          const data = iso(y, m, i + 1)
          const ls = porDia.get(data) ?? []
          const estado = estadoDoDia(ls)
          const principal = ls.find((l) => estadoDoDia([l]) === estado)
          const resumo = ls.map((l) => `${l.descricao}, ${moeda(l.valor)}`).join('; ')
          return (
            <button
              key={data}
              onClick={() => onDia(data)}
              title={resumo || undefined}
              aria-label={`Dia ${i + 1}${data === h ? ', hoje' : ''}: ${resumo || 'nenhum lançamento'}`}
              style={{ animationDelay: `${(folga + i) * 7}ms` }}
              className={`anima-surgir flex h-13 cursor-pointer flex-col items-start justify-between overflow-hidden rounded p-1.5 text-left transition hover:brightness-95 sm:h-[88px] sm:px-2 ${COR[estado]} ${data === h ? 'shadow-[inset_0_0_0_3px_var(--color-tinta)]' : ''}`}
            >
              <span className="font-bold leading-tight">{i + 1}</span>
              {principal && (
                <span className="hidden w-full text-[13px] font-semibold leading-tight sm:block">
                  <span className="block truncate">{principal.descricao}</span>
                  {ls.length === 1 ? Math.round(principal.valor).toLocaleString('pt-BR') : `e mais ${ls.length - 1}`}
                </span>
              )}
            </button>
          )
        })}
      </div>
      <div className="mt-3.5 flex flex-wrap gap-x-5 gap-y-1 text-[15px]">
        {LEGENDA.map(([e, nome]) => (
          <span key={e} className="flex items-center gap-1.5"><span className={`size-3.5 rounded-[3px] ${COR[e]}`} />{nome}</span>
        ))}
        <span className="flex items-center gap-1.5"><span className="size-3.5 rounded-[3px] border-2 border-tinta" />Hoje</span>
      </div>
    </div>
  )
}
