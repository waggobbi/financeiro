import { useState } from 'react'
import { Link } from 'react-router'
import { Erro } from '../../../components/Erro'
import { Icone } from '../../../components/Icone'
import { Modal } from '../../../components/Modal'
import { dataBR, hoje, moeda } from '../../../lib/format'
import { excluirLancamento, marcarPago } from '../api'
import { linkFatura, linkGasto, recorrente } from '../faturas'
import type { Categoria, Conta, Lancamento } from '../types'
import { LancamentoForm } from './LancamentoForm'
import { PagarConta } from './PagarConta'
import { Marcas } from './Marcas'

export function ListaLancamentos({
  itens,
  contas,
  categorias,
  onMudou,
  vazio = 'Nenhum lançamento.',
}: {
  itens: Lancamento[]
  contas: Conta[]
  categorias: Categoria[]
  onMudou: () => void
  vazio?: string
}) {
  const [editando, setEditando] = useState<Lancamento | null>(null)
  const [pagando, setPagando] = useState<Lancamento | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const contaMap = Object.fromEntries(contas.map((c) => [c.id, c]))
  const catMap = Object.fromEntries(categorias.map((c) => [c.id, c]))
  const h = hoje()

  async function acao(f: () => Promise<void>) {
    try {
      setErro(null)
      await f()
      onMudou()
    } catch (e) {
      setErro((e as Error).message)
    }
  }

  if (itens.length === 0) return <div className="vazio">{vazio}</div>

  return (
    <>
      <Erro msg={erro} />
      <div className="divide-y divide-claro border-y border-claro">
        {itens.map((l) => {
          const cat = l.categoria_id ? catMap[l.categoria_id] : null
          const conta = l.conta_id ? contaMap[l.conta_id] : null
          const pendente = !l.data_pagamento
          const atrasado = pendente && l.data_vencimento < h
          if (l.fatura || l.nos_gasto_id) return <LinhaLigada key={l.id} l={l} atrasado={atrasado} cat={cat} conta={conta} />
          return (
            <div key={l.id} className="flex items-center gap-2 py-2 sm:gap-3">
              <button
                title={pendente ? 'Marcar como pago' : 'Desmarcar pagamento'}
                aria-label={`${pendente ? 'Marcar como pago' : 'Desmarcar pagamento'}: ${l.descricao}`}
                onClick={() => acao(() => marcarPago(l.id, pendente ? h : null))}
                className={`flex size-11 shrink-0 cursor-pointer items-center justify-center rounded ${pendente ? (l.tipo === 'saida' ? 'bg-manga hover:brightness-95' : 'bg-ceu hover:brightness-95') : 'bg-nevoa text-cobalto hover:bg-claro'}`}
              >
                {pendente ? <span className="size-5 rounded-[3px] border-2 border-tinta" /> : <Icone nome="check" />}
              </button>
              <button className="min-h-11 min-w-0 flex-1 cursor-pointer text-left" onClick={() => setEditando(l)}>
                <div className="truncate text-[17px] font-semibold">
                  {l.descricao}
                </div>
                <div className="flex flex-wrap gap-x-3 text-sm text-suave">
                  {pendente ? (
                    <span className={atrasado ? 'font-bold text-alerta' : ''}>{atrasado ? 'Venceu' : 'Vence'} {dataBR(l.data_vencimento)}</span>
                  ) : (
                    <span className="font-semibold text-cobalto">{l.tipo === 'entrada' ? 'Recebido' : 'Pago'} {dataBR(l.data_pagamento)}</span>
                  )}
                  {l.parcela_num != null && <span>parcela {l.parcela_num}</span>}
                  {cat && <span className="flex items-center gap-1"><span className="size-2.5 rounded-sm" style={{ background: cat.cor }} />{cat.nome}</span>}
                  {conta && <span className="hidden sm:inline">{conta.nome}</span>}
                  <Marcas l={l} />
                </div>
              </button>
              <div className={`whitespace-nowrap text-right text-[17px] font-bold tabular-nums ${l.tipo === 'entrada' ? 'text-cobalto' : ''}`}>
                {l.tipo === 'entrada' ? '+' : '−'} {moeda(l.valor)}
                {pendente && (l.pix || l.codigo_barras) && <button type="button" className="btn-escuro ml-auto mt-1 flex px-3 text-base" aria-label={`Pagar ${l.descricao}`} onClick={() => setPagando(l)}>Pagar</button>}
              </div>
              <button
                className="btn-danger w-11 shrink-0 px-0"
                title="Excluir"
                aria-label={`Excluir ${l.descricao}`}
                onClick={() => confirm(`Excluir "${l.descricao}"?`) && acao(() => excluirLancamento(l.id))}
              >
                <Icone nome="lixeira" />
              </button>
            </div>
          )
        })}
      </div>
      {pagando && <PagarConta l={pagando} onFechar={() => setPagando(null)} onPago={() => (setPagando(null), onMudou())} />}
      {editando && (
        <Modal titulo="Editar lançamento" onClose={() => setEditando(null)}>
          <LancamentoForm inicial={editando} contas={contas} categorias={categorias} onSalvo={() => (setEditando(null), onMudou())} />
        </Modal>
      )}
    </>
  )
}

/** Compra ou fatura de cartão, ou gasto do Nós: paga-se e edita-se na tela de origem. */
function LinhaLigada({ l, atrasado, cat, conta }: { l: Lancamento; atrasado: boolean; cat: Categoria | null; conta: Conta | null }) {
  return (
    <Link to={l.fatura ? linkFatura(l) : linkGasto(l)} className="flex min-h-15 items-center gap-2 py-2 hover:bg-nevoa sm:gap-3">
      <span className="flex size-11 shrink-0 items-center justify-center rounded bg-claro text-cobalto"><Icone nome={l.nos_gasto_id ? 'nos' : 'cartao'} /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[17px] font-semibold">{l.descricao}</span>
        <span className="flex flex-wrap gap-x-3 text-sm text-suave">
          {l.data_pagamento ? (
            <span className="font-semibold text-cobalto">Pago {dataBR(l.data_pagamento)}</span>
          ) : (
            <span className={atrasado ? 'font-bold text-alerta' : ''}>{atrasado ? 'Venceu' : 'Vence'} {dataBR(l.data_vencimento)}</span>
          )}
          {l.parcela_num != null && <span>parcela {l.parcela_num}</span>}
          {recorrente(l) && <span>todo mês</span>}
          {cat && <span className="flex items-center gap-1"><span className="size-2.5 rounded-sm" style={{ background: cat.cor }} />{cat.nome}</span>}
          {l.nos_gasto_id && <span className="rounded-[3px] bg-ceu px-1.5 font-semibold text-tinta">Nós</span>}
          {conta && (l.data_compra || l.nos_gasto_id) && <span>{conta.nome}</span>}
          {!l.data_pagamento && l.valor_pago > 0 && <span className="font-semibold text-cobalto">já pagou {moeda(l.valor_pago)}</span>}
          <Marcas l={l} />
          {l.valor_compra != null && l.valor_compra !== l.valor && <span>sua parte de {moeda(l.valor_compra)}</span>}
        </span>
      </span>
      <span className={`whitespace-nowrap text-right text-[17px] font-bold tabular-nums ${l.tipo === 'entrada' ? 'text-cobalto' : ''}`}>
        {l.tipo === 'entrada' ? '+' : '−'} {moeda(l.valor)}
      </span>
      <span className="flex w-11 shrink-0 justify-center text-cobalto"><Icone nome="proximo" /></span>
    </Link>
  )
}
