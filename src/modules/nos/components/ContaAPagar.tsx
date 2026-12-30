import { dataBR, hoje, moeda } from '../../../lib/format'
import type { Grupo } from '../../../lib/grupo'
import type { Gasto } from '../nos'

/** Uma conta dos dois que ainda não foi paga. */
export function ContaAPagar({ g, grupo, onPagar }: { g: Gasto; grupo: Grupo; onPagar: () => void }) {
  const atrasada = g.data_vencimento < hoje()
  return (
    <div className="flex items-center gap-3 py-2">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[17px] font-semibold">{g.descricao}</span>
        <span className="text-sm text-suave">
          <span className={atrasada ? 'font-bold text-alerta' : ''}>{atrasada ? 'Venceu' : 'Vence'} {dataBR(g.data_vencimento).slice(0, 5)}</span>
          , {g.pago_por === grupo.eu.id ? 'você costuma pagar' : `${grupo.outro.nome} costuma pagar`}{g.parcela_num && `, parcela ${g.parcela_num} de ${g.num_parcelas}`}
        </span>
      </span>
      <span className="text-[17px] font-bold tabular-nums whitespace-nowrap">{moeda(g.valor)}</span>
      <button className="btn-escuro px-3.5" aria-label={`Pagar ${g.descricao}`} onClick={onPagar}>Pagar</button>
    </div>
  )
}
