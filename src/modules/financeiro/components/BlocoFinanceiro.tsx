import { Link } from 'react-router'
import { Erro } from '../../../components/Erro'
import { IconeModulo } from '../../../components/IconeModulo'
import { dataBR, hoje, limitesMes, mesAtual, moeda } from '../../../lib/format'
import { listarContas, listarLancamentos, useCarregar } from '../api'
import { agruparFaturas } from '../faturas'
import { AvisoConferir } from './AvisoConferir'

/** O financeiro na página Início: o que falta pagar neste mês. */
export function BlocoFinanceiro() {
  const { fim } = limitesMes(mesAtual())
  const h = hoje()
  const { dados, erro } = useCarregar(async () => {
    const [pendentes, contas] = await Promise.all([listarLancamentos({ pendentes: true, ate: fim }), listarContas()])
    return agruparFaturas(pendentes, contas, true).filter((l) => l.tipo === 'saida')
  }, [fim])
  const vencidas = dados?.filter((l) => l.data_vencimento < h).length ?? 0
  return (
    <section className="cartao flex flex-col p-5 sm:p-6">
      <h2 className="flex items-center gap-3.5 text-2xl font-extrabold tracking-tight"><IconeModulo id="financeiro" />Financeiro</h2>
      <Erro msg={erro} />
      <AvisoConferir className="mt-4" />
      {dados && (
        <>
          <p className="mt-3 font-semibold">Falta pagar até {dataBR(fim).slice(0, 5)}</p>
          <p className="text-[44px] font-extrabold leading-tight tracking-[-0.03em]">{moeda(dados.reduce((a, l) => a + l.valor, 0))}</p>
          {vencidas > 0 && <p className="font-bold">{vencidas === 1 ? '1 conta venceu' : `${vencidas} contas venceram`}</p>}
          {dados.slice(0, 3).map((l) => (
            <div key={l.id} className="flex justify-between gap-3 py-1">
              <span className="min-w-0 truncate">{dataBR(l.data_vencimento).slice(0, 5)} <strong className="ml-2">{l.descricao}</strong></span>
              <span className="font-bold tabular-nums">{moeda(l.valor)}</span>
            </div>
          ))}
          {dados.length === 0 && <p>Tudo pago por aqui.</p>}
        </>
      )}
      <div className="mt-auto pt-5"><Link className="btn-escuro" to="/financeiro">Abrir o financeiro</Link></div>
    </section>
  )
}
