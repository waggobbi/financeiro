import { useState, type FormEvent } from 'react'
import { Erro } from '../../../components/Erro'
import { Modal } from '../../../components/Modal'
import type { Grupo } from '../../../lib/grupo'
import { dataBR, hoje, moeda, parseValor } from '../../../lib/format'
import { useCarregar } from '../../financeiro/api'
import { CampoEtiquetas } from '../../financeiro/components/CampoEtiquetas'
import { CodigosPagamento } from '../../financeiro/components/CodigosPagamento'
import type { Categoria, Conta } from '../../financeiro/types'
import { contaPadrao, apagarGasto, meuLado, pagarGasto, parte, pedirCorrecao, salvarMeuLado, type Gasto } from '../nos'
import { CampoCategoria, CampoConta } from './Campos'
import { GastoForm } from './GastoForm'

type Props = { grupo: Grupo; gasto: Gasto; contas: Conta[]; categorias: Categoria[]; onPronto: () => void }

/** Abre o gasto do jeito que cabe: pagar o previsto, corrigir o meu ou ver o do outro. */
export function GastoModal({ onFechar, ...p }: Props & { onFechar: () => void }) {
  const { gasto, grupo } = p
  const meu = useCarregar(() => meuLado(gasto.id), [gasto.id])
  const [corrigir, setCorrigir] = useState(false)
  const previsto = !gasto.data_pagamento && !gasto.cartao_nome
  const sou = gasto.lancado_por === grupo.eu.id
  return (
    <Modal titulo={gasto.descricao} onClose={onFechar}>
      <Erro msg={meu.erro} />
      {meu.dados && (previsto && !corrigir ? (
        <>
          <PagarForm {...p} />
          {(sou || !gasto.conta_casa_id) && (
            <div className="mt-4 border-t border-claro pt-4">
              {gasto.conta_casa_id ? (
                <PularMes gasto={gasto} onPronto={p.onPronto} />
              ) : sou ? (
                <button className="btn-ghost" onClick={() => setCorrigir(true)}>Corrigir ou apagar</button>
              ) : <PedirCorrecao {...p} />}
            </div>
          )}
        </>
      ) : sou ? (
        <GastoForm key={gasto.id} {...p} meu={meu.dados} />
      ) : (
        <DoOutro {...p} meu={meu.dados} />
      ))}
    </Modal>
  )
}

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
  return { erro, setErro, salvando, acao }
}

function PagarForm({ grupo, gasto, contas, onPronto }: Props) {
  const [valor, setValor] = useState(gasto.valor.toFixed(2).replace('.', ','))
  const [data, setData] = useState(hoje())
  const [contaId, setContaId] = useState(contaPadrao(contas))
  const { erro, setErro, salvando, acao } = useAcao(onPronto)
  const v = parseValor(valor)
  const doOutro = v > 0 ? parte({ ...gasto, valor: v, pago_por: grupo.eu.id }, grupo.outro.id) : 0

  function enviar(e: FormEvent) {
    e.preventDefault()
    if (!(v > 0)) return setErro('Informe um valor maior que zero.')
    void acao(() => pagarGasto(gasto.id, v, data, contaId || null))
  }

  return (
    <form onSubmit={enviar} className="space-y-3">
      <Erro msg={erro} />
      <p>
        {gasto.data_vencimento < hoje() ? 'Venceu' : 'Vence'} em {dataBR(gasto.data_vencimento)}. {gasto.pago_por === grupo.eu.id ? 'Costuma ser paga por você.' : `Costuma ser paga por ${grupo.outro.nome}.`}
      </p>
      <CodigosPagamento pix={gasto.pix} linha={gasto.codigo_barras} valor={gasto.valor} />
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="label">Quanto você pagou (R$)</span>
          <input className="input" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} />
        </label>
        <label className="block">
          <span className="label">Pago em</span>
          <input className="input" type="date" max={hoje()} value={data} onChange={(e) => setData(e.target.value)} required />
        </label>
      </div>
      <CampoConta rotulo="Saiu da conta (só você vê)" contas={contas} valor={contaId} onMudar={setContaId} />
      {v > 0 && (
        <p className="rounded bg-claro p-3">
          {doOutro > 0 ? <>A parte de {grupo.outro.nome} é <strong>{moeda(doOutro)}</strong> e entra no acerto agora.</> : 'Esta conta é toda sua e não muda o acerto.'}
        </p>
      )}
      <div className="flex justify-end"><button className="btn-primary" disabled={salvando}>{salvando ? 'Salvando…' : 'Eu paguei'}</button></div>
    </form>
  )
}

function PularMes({ gasto, onPronto }: { gasto: Gasto; onPronto: () => void }) {
  const { erro, salvando, acao } = useAcao(onPronto)
  return (
    <>
      <Erro msg={erro} />
      <button className="btn-danger" disabled={salvando} onClick={() => confirm(`Tirar "${gasto.descricao}" só deste mês?`) && acao(() => apagarGasto(gasto.id))}>Tirar só deste mês</button>
    </>
  )
}

function PedirCorrecao({ grupo, gasto, onPronto }: Props) {
  const [msg, setMsg] = useState(gasto.correcao ?? '')
  const { erro, salvando, acao } = useAcao(onPronto)
  return (
    <form className="space-y-3" onSubmit={(e) => (e.preventDefault(), acao(() => pedirCorrecao(gasto.id, msg)))}>
      <Erro msg={erro} />
      <label className="block">
        <span className="label">{gasto.correcao ? 'Correção pedida' : `Algo errado? Escreva para ${grupo.outro.nome}`}</span>
        <input className="input" value={msg} maxLength={500} onChange={(e) => setMsg(e.target.value)} placeholder="Ex.: foram R$ 180, não R$ 200" required />
      </label>
      <div className="flex flex-wrap gap-2">
        <button className="btn-ghost" disabled={salvando}>{gasto.correcao ? 'Mudar pedido' : 'Pedir correção'}</button>
        {gasto.correcao && <button type="button" className="btn-danger" disabled={salvando} onClick={() => acao(() => pedirCorrecao(gasto.id, null))}>Desistir do pedido</button>}
      </div>
    </form>
  )
}

function DoOutro({ meu, ...p }: Props & { meu: Awaited<ReturnType<typeof meuLado>> }) {
  const { grupo, gasto, categorias, onPronto } = p
  const l = meu.lancamento
  const [catId, setCatId] = useState(l?.categoria_id ?? '')
  const [obs, setObs] = useState(l?.observacao ?? '')
  const [etiquetas, setEtiquetas] = useState(l?.etiquetas ?? [])
  const { erro, salvando, acao } = useAcao(onPronto)
  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-[1fr_auto] gap-y-1">
        <dt>Pago por</dt><dd className="text-right font-bold">{grupo.outro.nome}</dd>
        {gasto.cartao_nome && <><dt>Cartão</dt><dd className="text-right font-bold break-words">{gasto.cartao_nome}</dd></>}
        <dt>Data</dt><dd className="text-right font-bold tabular-nums">{dataBR(gasto.cartao_nome ? gasto.data_compra : gasto.data_pagamento)}</dd>
        {gasto.parcela_num && <><dt>Parcela</dt><dd className="text-right font-bold tabular-nums">{gasto.parcela_num} de {gasto.num_parcelas}</dd></>}
        <dt>Valor cheio</dt><dd className="text-right font-bold tabular-nums">{moeda(gasto.valor)}</dd>
        <dt>Sua parte</dt><dd className="text-right font-bold tabular-nums">{moeda(parte(gasto, grupo.eu.id))}</dd>
        {gasto.cartao_nome && gasto.entra_em! > hoje() && <><dt>Entra na soma em</dt><dd className="text-right font-bold tabular-nums">{dataBR(gasto.entra_em)}</dd></>}
      </dl>
      {gasto.valor_anterior != null && <p className="rounded bg-manga p-3">O valor foi corrigido. Antes era {moeda(gasto.valor_anterior)}.</p>}
      <PedirCorrecao {...p} />
      {l && (
        <form className="space-y-3 rounded bg-nevoa p-3" onSubmit={(e) => (e.preventDefault(), acao(() => salvarMeuLado(l.id, { categoria_id: catId || null, observacao: obs.trim() || null, etiquetas })))}>
          <p className="text-sm font-semibold">Só você vê esta parte</p>
          <Erro msg={erro} />
          <CampoCategoria categorias={categorias} valor={catId} onMudar={setCatId} />
          <label className="block">
            <span className="label">Observação</span>
            <input className="input" value={obs} onChange={(e) => setObs(e.target.value)} />
          </label>
          <CampoEtiquetas valor={etiquetas} onMudar={setEtiquetas} />
          <div className="flex justify-end"><button className="btn-primary" disabled={salvando}>Salvar</button></div>
        </form>
      )}
    </div>
  )
}
