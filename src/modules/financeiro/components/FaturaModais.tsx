import { useState, type FormEvent } from 'react'
import { Erro } from '../../../components/Erro'
import { dataBR, hoje, moeda } from '../../../lib/format'
import { mudarFechamento, pagarFatura } from '../cartoes'
import { ehCartao, fechamentoDa, fechamentoNormal, somaFatura, vencimentoDa, type Cartao } from '../faturas'
import type { Conta, FechamentoAlterado, Lancamento } from '../types'

export function PagarForm({ cartao, mes, itens, contas, onPronto }: { cartao: Cartao; mes: string; itens: Lancamento[]; contas: Conta[]; onPronto: () => void }) {
  const opcoes = contas.filter((c) => c.ativo && !ehCartao(c))
  const [data, setData] = useState(hoje())
  const [contaId, setContaId] = useState(opcoes[0]?.id ?? '')
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setSalvando(true)
    try {
      await pagarFatura(cartao.id, mes, data, contaId || null)
      onPronto()
    } catch (e) {
      setErro((e as Error).message)
      setSalvando(false)
    }
  }

  return (
    <form onSubmit={enviar} className="space-y-3">
      <Erro msg={erro} />
      <div className="text-[40px] font-extrabold leading-none tracking-tight">{moeda(somaFatura(itens.filter((l) => !l.data_pagamento), true))}</div>
      <label className="block">
        <span className="label">Pago em</span>
        <input className="input" type="date" value={data} onChange={(e) => setData(e.target.value)} required />
      </label>
      <label className="block">
        <span className="label">Sai da conta</span>
        <select className="input" value={contaId} onChange={(e) => setContaId(e.target.value)}>
          {opcoes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          <option value="">Não descontar de nenhuma conta</option>
        </select>
      </label>
      {opcoes.length === 0 && <p className="text-sm text-suave">Cadastre sua conta do banco em Contas para o saldo acompanhar o pagamento.</p>}
      <div className="flex justify-end pt-2">
        <button className="btn-primary" disabled={salvando}>{salvando ? 'Salvando…' : 'Marcar como paga'}</button>
      </div>
    </form>
  )
}

export function FechamentoForm({
  cartao,
  mes,
  itens,
  alterados,
  onPronto,
}: {
  cartao: Cartao
  mes: string
  itens: Lancamento[]
  alterados: FechamentoAlterado[]
  onPronto: () => void
}) {
  const h = hoje()
  const normal = fechamentoNormal(cartao, mes)
  const atual = fechamentoDa(cartao, mes, alterados)
  const [data, setData] = useState(h < atual ? h : atual)
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const saem = itens.filter((l) => !l.data_pagamento && l.data_compra! > data && l.data_compra! <= atual)

  async function gravar(nova: string | null) {
    setSalvando(true)
    setErro(null)
    try {
      await mudarFechamento(cartao.id, mes, nova)
      onPronto()
    } catch (e) {
      setErro((e as Error).message)
      setSalvando(false)
    }
  }

  return (
    <form onSubmit={(e) => (e.preventDefault(), void gravar(data))} className="space-y-3">
      <Erro msg={erro} />
      <p>
        Hoje esta fatura está com fechamento em <strong>{dataBR(atual)}</strong>. O vencimento continua em <strong>{dataBR(vencimentoDa(cartao, mes))}</strong>.
      </p>
      <label className="block">
        <span className="label">Fechar em</span>
        <input className="input" type="date" value={data} onChange={(e) => setData(e.target.value)} required />
      </label>
      <p className="rounded bg-nevoa p-3 text-sm">
        Compras feitas depois dessa data entram na próxima fatura.
        {saem.length > 0 && ` ${saem.length === 1 ? 'Uma compra já lançada vai' : `${saem.length} compras já lançadas vão`} para lá (${moeda(somaFatura(saem, !cartao.de_terceiro))}).`}
      </p>
      <div className="flex flex-wrap justify-end gap-2 pt-2">
        {atual !== normal && <button type="button" className="btn-ghost" disabled={salvando} onClick={() => gravar(null)}>Voltar para {dataBR(normal)}</button>}
        <button className="btn-primary" disabled={salvando}>{salvando ? 'Salvando…' : 'Confirmar fechamento'}</button>
      </div>
    </form>
  )
}
