import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Erro } from '../../../components/Erro'
import { moeda, nomeMes } from '../../../lib/format'
import type { Grupo } from '../../../lib/grupo'
import { useCarregar } from '../../financeiro/api'
import { cartaoConfigurado, valorCheio } from '../../financeiro/faturas'
import type { Conta, Lancamento } from '../../financeiro/types'
import { aceitarPassagem, apagarPassagem, passarCartao, verPassagem, type CompraPassada, type Passagem } from '../nos'

function useAcao(onPronto: () => void) {
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  async function acao(f: () => Promise<void>) {
    setErro(null)
    setSalvando(true)
    try {
      await f()
      onPronto()
    } catch (e) {
      setErro((e as Error).message)
    }
    setSalvando(false)
  }
  return { erro, salvando, acao }
}

function Compra({ c, nome }: { c: CompraPassada; nome: string }) {
  const mes = nomeMes(c.fatura.slice(0, 7)).toLowerCase()
  return (
    <>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{c.descricao}</span>
        <span className="block text-sm text-suave">{c.dividida ? 'Dividida' : nome}, {c.vezes > 1 ? `${c.vezes} ${c.recorrente ? 'cobranças' : 'parcelas'} a partir de ${mes}` : `fatura de ${mes}`}</span>
      </span>
      <span className="font-bold tabular-nums whitespace-nowrap">{moeda(c.valor)}</span>
    </>
  )
}

/** Oferece ao dono do cartão as compras que lancei em "cartão de outra pessoa". */
export function PassarCompras({ conta, grupo, compras, onPronto }: { conta: Conta; grupo: Grupo; compras: Lancamento[]; onPronto: () => void }) {
  const { outro } = grupo
  const [fora, setFora] = useState<Set<string>>(new Set())
  const { erro, salvando, acao } = useAcao(onPronto)
  // parcelas e cobranças da mesma compra vão ou ficam juntas
  const juntas = new Map<string, Lancamento[]>()
  for (const l of [...compras].sort((a, b) => a.fatura!.localeCompare(b.fatura!) || a.data_compra!.localeCompare(b.data_compra!))) {
    const k = l.parcelamento_id ?? l.assinatura_id ?? l.id
    juntas.set(k, [...(juntas.get(k) ?? []), l])
  }
  function alternar(k: string) {
    const novo = new Set(fora)
    if (!novo.delete(k)) novo.add(k)
    setFora(novo)
  }
  return (
    <form className="space-y-4" onSubmit={(e: FormEvent) => (e.preventDefault(), acao(() => passarCartao(conta.id, [...fora].flatMap((k) => juntas.get(k)!.map((l) => l.id)))))}>
      <Erro msg={erro} />
      <p>{outro.nome} vê a lista, aceita e escolhe em qual cartão as compras entram. Depois disso só {outro.nome} corrige, e a sua parte entra na soma do Nós, com o mesmo valor de hoje.</p>
      <fieldset>
        <legend className="label">O que {outro.nome} vai ver</legend>
        <div className="max-h-[45vh] divide-y divide-claro overflow-y-auto border-y border-claro">
          {[...juntas].map(([k, ls]) => (
            <label key={k} className="flex min-h-11 cursor-pointer items-center gap-3 py-1.5">
              <input type="checkbox" className="h-5 w-5 shrink-0 accent-cobalto" checked={!fora.has(k)} onChange={() => alternar(k)} />
              <Compra nome="Só sua" c={{ descricao: ls[0].descricao, valor: valorCheio(ls[0]), dividida: ls[0].valor_compra != null, vezes: ls.length, recorrente: ls[0].assinatura_id != null, fatura: ls[0].fatura! }} />
            </label>
          ))}
        </div>
      </fieldset>
      <p className="text-sm text-suave">Categoria, observação, etiquetas e comprovantes continuam só com você. O que você desmarcar fica neste cartão e não entra na soma.</p>
      <div className="flex justify-end"><button className="btn-primary" disabled={salvando || fora.size === juntas.size}>{salvando ? 'Enviando…' : `Passar para ${outro.nome}`}</button></div>
    </form>
  )
}

/** O dono do cartão confere a lista e diz em qual cartão dele as compras entram. */
export function AceitarPassagem({ passagem, grupo, contas, onPronto }: { passagem: Passagem; grupo: Grupo; contas: Conta[]; onPronto: () => void }) {
  const { outro } = grupo
  const cartoes = contas.filter((c) => cartaoConfigurado(c) && !c.de_terceiro && c.ativo)
  const [contaId, setContaId] = useState(cartoes.length === 1 ? cartoes[0].id : '')
  const compras = useCarregar(() => verPassagem(passagem.id), [passagem.id])
  const { erro, salvando, acao } = useAcao(onPronto)
  return (
    <form className="space-y-4" onSubmit={(e: FormEvent) => (e.preventDefault(), acao(() => aceitarPassagem(passagem.id, contaId)))}>
      <Erro msg={erro ?? compras.erro} />
      <p>{outro.nome} lançou estas compras em <strong>{passagem.nome}</strong>. Ao aceitar, elas entram na fatura do cartão que você escolher, com o valor cheio, já marcadas como compartilhadas.</p>
      {cartoes.length === 0 ? (
        <p className="rounded bg-manga p-3">Antes, <Link className="font-bold underline" to="/financeiro/cartoes">cadastre o cartão</Link> com os dias de fechamento e vencimento.</p>
      ) : (
        <label className="block">
          <span className="label">Em qual cartão seu elas foram feitas</span>
          <select className="input" value={contaId} onChange={(e) => setContaId(e.target.value)} required>
            <option value="">Escolha</option>
            {cartoes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select>
        </label>
      )}
      <div className="max-h-[40vh] divide-y divide-claro overflow-y-auto border-y border-claro">
        {compras.dados?.map((c, i) => <div key={i} className="flex min-h-11 items-center gap-3 py-1.5"><Compra c={c} nome={`Só de ${outro.nome}`} /></div>)}
      </div>
      <p className="text-sm text-suave">Se você já lançou alguma delas, apague a repetida depois de aceitar. O que é de faturas já vencidas entra como pago, sem mexer nas suas contas.</p>
      <div className="flex flex-wrap justify-between gap-2">
        <button type="button" className="btn-danger" disabled={salvando} onClick={() => confirm(`Recusar as compras? Elas continuam só com ${outro.nome}.`) && acao(() => apagarPassagem(passagem.id))}>Recusar</button>
        <button className="btn-primary" disabled={salvando || !contaId || !compras.dados?.length}>{salvando ? 'Recebendo…' : 'Aceitar as compras'}</button>
      </div>
    </form>
  )
}
