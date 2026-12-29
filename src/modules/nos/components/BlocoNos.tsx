import { Link } from 'react-router'
import { Avatar } from '../../../components/Avatar'
import { Erro } from '../../../components/Erro'
import { IconeModulo } from '../../../components/IconeModulo'
import { hoje, moeda, somaMeses } from '../../../lib/format'
import { useCarregar } from '../../financeiro/api'
import { carregarNos, saldoAgora } from '../nos'

/** O Nós na página Início: quem deve a quem e as próximas contas da casa. */
export function BlocoNos() {
  const { dados, erro } = useCarregar(carregarNos, [])
  const grupo = dados?.grupo
  const saldo = dados && grupo ? saldoAgora(dados.gastos, dados.acertos, grupo) : 0
  const aPagar = (dados?.gastos ?? [])
    .filter((g) => !g.cartao_nome && !g.data_pagamento && !g.apagado_em && g.data_vencimento <= somaMeses(hoje(), 1))
    .sort((a, b) => a.data_vencimento.localeCompare(b.data_vencimento))
  return (
    <section className="cartao flex flex-col p-5 sm:p-6">
      <h2 className="flex items-center gap-3.5 text-2xl font-extrabold tracking-tight"><IconeModulo id="nos" />Nós
        {grupo && (
          <span className="ml-auto flex -space-x-2.5">
            {[grupo.eu, grupo.outro].map((p) => <span key={p.id} className="rounded-full ring-3 ring-white"><Avatar pessoa={p} tamanho={48} /></span>)}
          </span>
        )}
      </h2>
      <Erro msg={erro} />
      {dados && !grupo && <p className="mt-3">Compartilhe gastos e contas da casa com outra pessoa. O resto continua só seu.</p>}
      {grupo && (
        <>
          <p className="mt-3 font-semibold">{saldo === 0 ? 'Ninguém deve nada' : saldo < 0 ? `Você deve a ${grupo.outro.nome}` : `${grupo.outro.nome} deve a você`}</p>
          <p className="text-[44px] font-extrabold leading-tight tracking-[-0.03em]">{moeda(Math.abs(saldo))}</p>
          {aPagar.slice(0, 3).map((g) => (
            <Link key={g.id} to={`/nos?mes=${g.data_vencimento.slice(0, 7)}&gasto=${g.id}`} className="flex min-h-11 items-center justify-between gap-3 hover:underline">
              <strong className="min-w-0 truncate">{g.descricao}</strong>
              <span className={`tabular-nums whitespace-nowrap ${g.data_vencimento < hoje() ? 'font-bold text-alerta' : ''}`}>{g.data_vencimento.slice(8)}/{g.data_vencimento.slice(5, 7)}</span>
            </Link>
          ))}
        </>
      )}
      <div className="mt-auto pt-5"><Link className="btn-escuro" to="/nos">{dados && !grupo ? 'Começar' : 'Abrir o Nós'}</Link></div>
    </section>
  )
}
