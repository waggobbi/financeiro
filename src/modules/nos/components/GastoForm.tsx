import { useState, type FormEvent } from 'react'
import { Erro } from '../../../components/Erro'
import type { Grupo } from '../../../lib/grupo'
import { hoje, parseValor } from '../../../lib/format'
import { CampoComprovantes } from '../../financeiro/components/CampoComprovantes'
import { CampoEtiquetas } from '../../financeiro/components/CampoEtiquetas'
import { useComprovantes } from '../../financeiro/comprovantes'
import type { Categoria, Conta } from '../../financeiro/types'
import { contaPadrao, apagarGasto, deQuem, desfazerPagamentoGasto, salvarGasto, type DeQuem, type Gasto, type meuLado } from '../nos'
import { CampoCategoria, CampoConta, CampoDeQuem } from './Campos'

/** Lança ou corrige um gasto meu que é dos dois. */
export function GastoForm({
  grupo,
  gasto,
  meu,
  contas,
  categorias,
  onPronto,
}: {
  grupo: Grupo
  gasto?: Gasto
  meu?: Awaited<ReturnType<typeof meuLado>>
  contas: Conta[]
  categorias: Categoria[]
  onPronto: () => void
}) {
  const [descricao, setDescricao] = useState(gasto?.descricao ?? '')
  const [valor, setValor] = useState(gasto ? gasto.valor.toFixed(2).replace('.', ',') : '')
  const [pago, setPago] = useState(gasto ? gasto.data_pagamento != null : true)
  const [data, setData] = useState(gasto ? (gasto.data_pagamento ?? gasto.data_vencimento) : hoje())
  const [quem, setQuem] = useState<DeQuem>(gasto ? deQuem(gasto.responsavel, grupo) : 'metade')
  const [contaId, setContaId] = useState(gasto ? (meu?.contaId ?? '') : contaPadrao(contas))
  const [catId, setCatId] = useState(meu?.lancamento?.categoria_id ?? '')
  const [obs, setObs] = useState(meu?.lancamento?.observacao ?? '')
  const [etiquetas, setEtiquetas] = useState(meu?.lancamento?.etiquetas ?? [])
  const comp = useComprovantes(meu?.lancamento?.id)
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const v = parseValor(valor)
  const casa = gasto?.conta_casa_id != null
  // gasto que é todo do outro não vira lançamento meu, então não tem onde guardar o que é só meu
  const temMeuLado = quem !== 'outro'

  async function acao(f: () => Promise<void>) {
    setErro(null)
    setSalvando(true)
    try {
      await f()
      onPronto()
    } catch (e) {
      setErro((e as Error).message)
      setSalvando(false)
    }
  }

  function enviar(e: FormEvent) {
    e.preventDefault()
    if (!descricao.trim()) return setErro('Informe a descrição.')
    if (!(v > 0)) return setErro('Informe um valor maior que zero.')
    if (pago && data > hoje()) return setErro('A data do pagamento não pode ser futura. Desmarque “Já paguei” se ainda vai vencer.')
    void acao(async () => {
      const id =
        comp.salvoId ??
        (await salvarGasto(gasto?.id ?? null, {
          descricao: descricao.trim(),
          valor: v,
          data_vencimento: casa ? gasto!.data_vencimento : data,
          data_pagamento: pago ? data : null,
          deQuem: quem,
          conta_id: pago ? contaId || null : null,
          categoria_id: catId || null,
          observacao: obs.trim() || null,
          etiquetas,
        }))
      if (id && temMeuLado) await comp.enviar(id)
    })
  }

  return (
    <form onSubmit={enviar} className="space-y-3">
      <Erro msg={erro} />
      {gasto?.correcao && <p className="rounded bg-manga p-3"><strong>{grupo.outro.nome} pediu correção:</strong> {gasto.correcao}</p>}
      <label className="block">
        <span className="label">Descrição</span>
        <input className="input" value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: Mercado" autoFocus={!gasto} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="label">Valor cheio (R$)</span>
          <input className="input" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0,00" />
        </label>
        <label className="block">
          <span className="label">{pago ? 'Pago em' : 'Vence em'}</span>
          <input className="input" type="date" value={data} onChange={(e) => setData(e.target.value)} required />
        </label>
      </div>
      {!casa && (
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" className="h-5 w-5 accent-cobalto" checked={pago} onChange={(e) => setPago(e.target.checked)} />
          Já paguei
        </label>
      )}
      <CampoDeQuem grupo={grupo} valor={quem} onMudar={setQuem} total={v} />
      <div className="space-y-3 rounded bg-nevoa p-3">
        <p className="text-sm font-semibold">Só você vê esta parte</p>
        {pago && <CampoConta rotulo="Saiu da conta" contas={contas} valor={contaId} onMudar={setContaId} />}
        {temMeuLado && (
          <>
            <CampoCategoria categorias={categorias} valor={catId} onMudar={setCatId} />
            <label className="block">
              <span className="label">Observação</span>
              <input className="input" value={obs} onChange={(e) => setObs(e.target.value)} />
            </label>
            <CampoEtiquetas valor={etiquetas} onMudar={setEtiquetas} />
            <CampoComprovantes c={comp} />
          </>
        )}
      </div>
      <div className="flex flex-wrap justify-between gap-2 pt-2">
        {gasto ? (
          casa ? (
            <button type="button" className="btn-danger" disabled={salvando} onClick={() => acao(() => desfazerPagamentoGasto(gasto.id))}>Desfazer pagamento</button>
          ) : (
            <button type="button" className="btn-danger" disabled={salvando} onClick={() => confirm(`Apagar "${gasto.descricao}"? ${grupo.outro.nome} vai ver que foi apagado.`) && acao(() => apagarGasto(gasto.id))}>Apagar</button>
          )
        ) : <span />}
        <button className="btn-primary" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
      </div>
    </form>
  )
}
