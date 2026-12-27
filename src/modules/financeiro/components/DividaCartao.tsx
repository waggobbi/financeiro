import { useState, type FormEvent } from 'react'
import { Erro } from '../../../components/Erro'
import { Icone } from '../../../components/Icone'
import { Modal } from '../../../components/Modal'
import { dataBR, hoje, moeda, parseValor } from '../../../lib/format'
import { excluirPagamento, salvarPagamento } from '../cartoes'
import { ehCartao, type Cartao } from '../faturas'
import type { Conta, PagamentoCartao } from '../types'

/** Quanto se deve ao dono do cartão, com o histórico de pagamentos. */
export function DividaCartao({
  cartao,
  divida,
  pagamentos,
  contas,
  onMudou,
}: {
  cartao: Cartao
  divida: { agora: number; depois: number }
  pagamentos: PagamentoCartao[]
  contas: Conta[]
  onMudou: () => void
}) {
  const [aberto, setAberto] = useState<PagamentoCartao | 'novo' | null>(null)
  const [todos, setTodos] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const nomes = Object.fromEntries(contas.map((c) => [c.id, c.nome]))
  const pago = pagamentos.reduce((a, p) => a + p.valor, 0)
  const { agora, depois } = divida

  async function excluir(p: PagamentoCartao) {
    if (!confirm(`Excluir o pagamento de ${moeda(p.valor)}? O valor volta para a dívida.`)) return
    try {
      setErro(null)
      await excluirPagamento(p.id)
      onMudou()
    } catch (e) {
      setErro((e as Error).message)
    }
  }

  return (
    <>
      <section className={`rounded p-5 ${agora > 0 ? 'bg-manga' : 'bg-claro'}`}>
        <h3 className="text-[17px] font-semibold">{agora < 0 ? 'Você pagou a mais' : 'Você deve agora'}</h3>
        <div className="text-[44px] font-extrabold leading-tight tracking-[-0.03em]">{moeda(Math.abs(agora))}</div>
        <p>
          {agora === 0 ? 'Tudo pago até a fatura aberta.' : agora > 0 ? 'Sua parte até a fatura aberta, já sem o que você pagou.' : 'A diferença abate as próximas compras.'}
          {depois > 0 && <> Ainda vêm <strong>{moeda(depois)}</strong> nas faturas seguintes.</>}
        </p>
        <button className="btn-escuro mt-4" onClick={() => setAberto('novo')}>Registrar pagamento</button>
      </section>

      <section>
        <h3 className="titulo mb-2">Pagamentos{pago > 0 && `: ${moeda(pago)}`}</h3>
        <Erro msg={erro} />
        {pagamentos.length === 0 && <p>Nenhum pagamento registrado ainda.</p>}
        <div className="divide-y divide-claro">
          {(todos ? pagamentos : pagamentos.slice(0, 5)).map((p) => (
            <div key={p.id} className="flex items-center gap-2 py-1">
              <button className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 text-left" aria-label={`Editar pagamento de ${moeda(p.valor)} em ${dataBR(p.data)}`} onClick={() => setAberto(p)}>
                <span className="min-w-0 flex-1">
                  <span className="block tabular-nums">{dataBR(p.data)}</span>
                  <span className="block truncate text-sm text-suave">{[p.conta_pagamento_id && nomes[p.conta_pagamento_id], p.observacao].filter(Boolean).join(', ')}</span>
                </span>
                <span className="text-[17px] font-bold tabular-nums">{moeda(p.valor)}</span>
              </button>
              <button className="btn-danger w-11 shrink-0 px-0" title="Excluir" aria-label={`Excluir pagamento de ${moeda(p.valor)}`} onClick={() => excluir(p)}><Icone nome="lixeira" /></button>
            </div>
          ))}
        </div>
        {pagamentos.length > 5 && <button className="btn-ghost mt-2" onClick={() => setTodos(!todos)}>{todos ? 'Mostrar só os últimos' : `Ver todos (${pagamentos.length})`}</button>}
      </section>

      {aberto && (
        <Modal titulo={aberto === 'novo' ? `Pagamento do ${cartao.nome}` : 'Editar pagamento'} onClose={() => setAberto(null)}>
          <PagamentoForm
            cartao={cartao}
            agora={agora}
            inicial={aberto === 'novo' ? undefined : aberto}
            contas={contas}
            onPronto={() => (setAberto(null), onMudou())}
          />
        </Modal>
      )}
    </>
  )
}

function PagamentoForm({ cartao, agora, inicial, contas, onPronto }: { cartao: Cartao; agora: number; inicial?: PagamentoCartao; contas: Conta[]; onPronto: () => void }) {
  const opcoes = contas.filter((c) => !ehCartao(c) && (c.ativo || c.id === inicial?.conta_pagamento_id))
  const [valor, setValor] = useState(inicial ? inicial.valor.toFixed(2).replace('.', ',') : '')
  const [data, setData] = useState(inicial?.data ?? hoje())
  const [contaId, setContaId] = useState(inicial ? (inicial.conta_pagamento_id ?? '') : (opcoes[0]?.id ?? ''))
  const [obs, setObs] = useState(inicial?.observacao ?? '')
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const v = parseValor(valor)
  const resta = Math.round((agora + (inicial?.valor ?? 0) - v) * 100) / 100

  async function enviar(e: FormEvent) {
    e.preventDefault()
    if (!(v > 0)) return setErro('Informe um valor maior que zero.')
    setErro(null)
    setSalvando(true)
    try {
      await salvarPagamento({ id: inicial?.id, conta_id: cartao.id, valor: v, data, conta_pagamento_id: contaId || null, observacao: obs.trim() || null })
      onPronto()
    } catch (e) {
      setErro((e as Error).message)
      setSalvando(false)
    }
  }

  return (
    <form onSubmit={enviar} className="space-y-3">
      <Erro msg={erro} />
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="label">Quanto você pagou (R$)</span>
          <input className="input" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0,00" autoFocus />
        </label>
        <label className="block">
          <span className="label">Pago em</span>
          <input className="input" type="date" max={hoje()} value={data} onChange={(e) => setData(e.target.value)} required />
        </label>
      </div>
      {v > 0 && (
        <p className="rounded bg-nevoa p-3 text-sm">
          {resta > 0 ? <>Depois deste pagamento, você ainda deve <strong>{moeda(resta)}</strong>.</> : resta === 0 ? 'Com este pagamento, você quita o que deve agora.' : <>São <strong>{moeda(-resta)}</strong> a mais do que você deve agora. A diferença abate as próximas compras.</>}
        </p>
      )}
      <label className="block">
        <span className="label">Sai da conta</span>
        <select className="input" value={contaId} onChange={(e) => setContaId(e.target.value)}>
          {opcoes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          <option value="">Não descontar de nenhuma conta</option>
        </select>
      </label>
      <label className="block">
        <span className="label">Observação</span>
        <input className="input" value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: Pix" />
      </label>
      <p className="text-sm text-suave">O pagamento abate as compras mais antigas primeiro. Ele não entra de novo nas saídas do mês, porque as compras já contam lá.</p>
      <div className="flex justify-end pt-2">
        <button className="btn-primary" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar pagamento'}</button>
      </div>
    </form>
  )
}
