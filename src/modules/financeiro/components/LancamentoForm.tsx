import { useState, type FormEvent } from 'react'
import { Erro } from '../../../components/Erro'
import { useGrupo } from '../../../lib/grupo'
import { CampoDeQuem } from '../../nos/components/Campos'
import { salvarGasto } from '../../nos/nos'
import { divideParcelas, hoje, moeda, parseValor } from '../../../lib/format'
import { criarParcelamento, excluirLancamento, salvarLancamento } from '../api'
import { criarAssinatura, criarCompra, faturaPara, repartir } from '../cartoes'
import { trocarLancamento, useComprovantes } from '../comprovantes'
import { cartaoConfigurado, ehCartao } from '../faturas'
import type { Categoria, Conta, Lancamento, Tipo, DeQuem } from '../types'
import { CampoComprovantes } from './CampoComprovantes'
import { CampoEtiquetas } from './CampoEtiquetas'
import { Divisao } from './Divisao'

type Repetir = 'nao' | 'parcelado' | 'recorrente'

export function LancamentoForm({
  inicial,
  tipoInicial = 'saida',
  repetirInicial = 'nao',
  dataInicial,
  sugestao,
  contas,
  categorias,
  onSalvo,
}: {
  inicial?: Lancamento
  tipoInicial?: Tipo
  repetirInicial?: Repetir
  dataInicial?: string
  /** preenche um lançamento novo; quem lança pode mudar tudo */
  sugestao?: { descricao: string; categoria_id?: string; pago?: boolean; compartilhado?: boolean }
  contas: Conta[]
  categorias: Categoria[]
  onSalvo: () => void
}) {
  const editando = Boolean(inicial)
  const [tipo, setTipo] = useState<Tipo>(inicial?.tipo ?? tipoInicial)
  const [descricao, setDescricao] = useState(inicial?.descricao ?? sugestao?.descricao ?? '')
  const [valor, setValor] = useState(inicial ? String(inicial.valor).replace('.', ',') : '')
  const [venc, setVenc] = useState(inicial?.data_vencimento ?? dataInicial ?? hoje())
  const [pago, setPago] = useState(inicial ? inicial.data_pagamento != null : (sugestao?.pago ?? false))
  const [dataPag, setDataPag] = useState(inicial?.data_pagamento ?? hoje())
  const [contaId, setContaId] = useState(inicial?.conta_id ?? contas.find((c) => c.ativo && !ehCartao(c))?.id ?? '')
  const [catId, setCatId] = useState(inicial?.categoria_id ?? sugestao?.categoria_id ?? '')
  const [obs, setObs] = useState(inicial?.observacao ?? '')
  const [etiquetas, setEtiquetas] = useState(inicial?.etiquetas ?? [])
  const comp = useComprovantes(inicial?.id)
  const [repetir, setRepetir] = useState<Repetir>(repetirInicial)
  const [n, setN] = useState('12')
  const [divididaMarcada, setDividida] = useState(false)
  const grupo = useGrupo().dados?.grupo
  const [compartilhado, setCompartilhado] = useState(sugestao?.compartilhado ?? false)
  const [quem, setQuem] = useState<DeQuem>('metade')
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  const conta = contas.find((c) => c.id === contaId)
  const noCartao = conta != null && ehCartao(conta)
  // no cartão, "todo mês" é uma compra recorrente, sem número de meses
  const assinatura = noCartao && repetir === 'recorrente'
  const podeCompartilhar = grupo != null && tipo === 'saida' && !inicial?.parcelamento_id && (noCartao ? conta.nos_cartao_id != null : repetir === 'nao')
  // no cartão do outro, tudo o que lanço é visto por ele, que paga a fatura
  const noDoOutro = podeCompartilhar && noCartao && conta.de_terceiro
  const dosDois = podeCompartilhar && (compartilhado || noDoOutro)
  const cats = categorias.filter((c) => c.tipo === tipo)
  const v = parseValor(valor)
  const dividida = divididaMarcada && noCartao && conta.de_terceiro && !dosDois
  const minha = repartir(v, dosDois && noCartao ? quem : dividida ? 'metade' : 'eu')
  const parcelas = Math.max(1, Math.min(360, Number(n) || 1))

  async function enviar(e: FormEvent) {
    e.preventDefault()
    if (!descricao.trim()) return setErro('Informe uma descrição.')
    if (!(v > 0)) return setErro('Informe um valor maior que zero.')
    if (noCartao && !cartaoConfigurado(conta)) return setErro(`Informe o fechamento e o vencimento do ${conta.nome} em Cartões antes de lançar.`)
    if (assinatura && tipo === 'entrada') return setErro('Entrada no cartão é um estorno e não se repete. Escolha "Não" em Repetir.')
    if (dosDois && !noCartao && pago && dataPag > hoje()) return setErro('Em um gasto compartilhado, a data do pagamento não pode ser futura.')
    setSalvando(true)
    setErro(null)
    try {
      let id = comp.salvoId
      const comum = {
        tipo,
        descricao: descricao.trim(),
        conta_id: contaId || null,
        categoria_id: catId || null,
        etiquetas,
      }
      if (id) {
        // já salvou antes e só o envio do comprovante falhou
      } else if (dosDois && !noCartao) {
        id = await salvarGasto(null, { ...comum, valor: v, data_vencimento: venc, data_pagamento: pago ? dataPag : null, deQuem: quem, observacao: obs || null })
        if (inicial) await (id ? trocarLancamento(inicial.id, id) : excluirLancamento(inicial.id))
      } else if (assinatura) {
        id = await criarAssinatura({
          conta_id: conta.id,
          descricao: comum.descricao,
          valor: v,
          dividida: minha.valor_compra != null && minha.valor > 0,
          nos_de_quem: dosDois ? quem : null,
          categoria_id: comum.categoria_id,
          observacao: obs || null,
          etiquetas,
          data_inicio: venc,
        })
        if (inicial) await trocarLancamento(inicial.id, id)
      } else if (noCartao && cartaoConfigurado(conta)) {
        id = await criarCompra({
          ...comum,
          conta_id: conta.id,
          observacao: obs || null,
          data_compra: venc,
          nos_de_quem: dosDois ? quem : null,
          fatura: await faturaPara(conta, venc),
          valores: repetir === 'parcelado' ? divideParcelas(minha.valor, parcelas) : [minha.valor],
          valoresCompra: minha.valor_compra != null ? (repetir === 'parcelado' ? divideParcelas(v, parcelas) : [v]) : null,
          parcelado: repetir === 'parcelado' ? { total: parcelas, primeira: 1, valorTotal: minha.valor || v } : null,
        })
        if (inicial) await trocarLancamento(inicial.id, id)
      } else if (!editando && repetir !== 'nao') {
        id = await criarParcelamento({
          ...comum,
          modo: repetir,
          valor_total: repetir === 'parcelado' ? v : v * parcelas,
          valor_parcela: repetir === 'recorrente' ? v : undefined,
          num_parcelas: parcelas,
          data_primeira: venc,
          observacao: obs || null,
        })
      } else {
        id = await salvarLancamento({
          ...comum,
          id: inicial?.id,
          valor: v,
          data_vencimento: venc,
          data_pagamento: pago ? dataPag : null,
          observacao: obs || null,
        })
      }
      if (id) await comp.enviar(id)
      onSalvo()
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setSalvando(false)
    }
  }

  return (
    <form onSubmit={enviar} className="space-y-3">
      <Erro msg={erro} />
      <div className="grid grid-cols-2 gap-2">
        {(['saida', 'entrada'] as Tipo[]).map((t) => (
          <button
            type="button"
            key={t}
            aria-pressed={tipo === t}
            onClick={() => (setTipo(t), setCatId(''))}
            className={`btn ${tipo === t ? (t === 'saida' ? 'bg-rosa' : 'bg-cobalto text-white') : 'bg-nevoa hover:bg-claro'}`}
          >
            {t === 'saida' ? 'Saída' : 'Entrada'}
          </button>
        ))}
      </div>
      <label className="block">
        <span className="label">Descrição</span>
        <input className="input" value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: Conta de luz" autoFocus />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="label">{repetir === 'parcelado' ? 'Valor total' : repetir === 'recorrente' ? 'Valor mensal' : 'Valor'} (R$)</span>
          <input className="input" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0,00" />
        </label>
        <label className="block">
          <span className="label">{assinatura ? 'Primeira cobrança' : noCartao ? 'Data da compra' : repetir === 'nao' ? 'Vencimento' : '1º vencimento'}</span>
          <input className="input" type="date" value={venc} onChange={(e) => setVenc(e.target.value)} required />
        </label>
      </div>

      {!editando && (
        <div className="rounded bg-nevoa p-3">
          <div className="label">Repetir</div>
          <div className="grid grid-cols-3 gap-2">
            {([['nao', 'Não'], ['parcelado', 'Parcelado'], ['recorrente', 'Todo mês']] as [Repetir, string][]).map(([k, l]) => (
              <button type="button" key={k} aria-pressed={repetir === k} onClick={() => setRepetir(k)} className={`btn px-2 ${repetir === k ? 'bg-tinta text-white' : 'bg-white hover:bg-claro'}`}>
                {l}
              </button>
            ))}
          </div>
          {assinatura && <p className="mt-3 text-sm">Entra na fatura todo mês, sem data para acabar. Para mudar o valor ou cancelar, vá em Cartões, “Compras recorrentes”.</p>}
          {repetir !== 'nao' && !assinatura && (
            <div className="mt-3 flex items-center gap-2">
              <input aria-label="Número de parcelas" className="input w-20" type="number" min={1} max={360} value={n} onChange={(e) => setN(e.target.value)} />
              <span>
                {repetir === 'parcelado'
                  ? v > 0 && `parcelas de ${moeda(divideParcelas(v, parcelas)[parcelas - 1])}`
                  : v > 0 && `meses (total ${moeda(v * parcelas)})`}
              </span>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="label">Conta / cartão</span>
          <select className="input" value={contaId} onChange={(e) => setContaId(e.target.value)}>
            <option value="">—</option>
            {contas.filter((c) => c.ativo || c.id === contaId).map((c) => (
              <option key={c.id} value={c.id}>{c.nome}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">Categoria</span>
          <select className="input" value={catId} onChange={(e) => setCatId(e.target.value)}>
            <option value="">—</option>
            {cats.map((c) => (
              <option key={c.id} value={c.id}>{c.nome}</option>
            ))}
          </select>
        </label>
      </div>

      {noCartao && conta.de_terceiro && !dosDois && <Divisao dividida={dividida} onMudar={setDividida} valor={v} />}
      {noCartao && <p className="text-sm text-suave">Entra na fatura do cartão conforme a data da compra.</p>}
      {!noCartao && (editando || repetir === 'nao') && (
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={pago} onChange={(e) => setPago(e.target.checked)} className="h-5 w-5 accent-cobalto" />
            {tipo === 'saida' ? 'Já foi pago' : 'Já foi recebido'}
          </label>
          {pago && <input className="input w-auto" type="date" value={dataPag} onChange={(e) => setDataPag(e.target.value)} />}
        </div>
      )}

      {podeCompartilhar && (
        <div className="space-y-3 rounded bg-nevoa p-3">
          {!noDoOutro && (
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" className="h-5 w-5 accent-cobalto" checked={compartilhado} onChange={(e) => setCompartilhado(e.target.checked)} />
              Compartilhado com {grupo.outro.nome}
            </label>
          )}
          {dosDois && (
            <>
              <CampoDeQuem grupo={grupo} valor={quem} onMudar={setQuem} total={v} euPago={!noDoOutro} noCartao={noCartao} />
              <p className="text-sm text-suave">{grupo.outro.nome} vê a descrição, a data e o valor. Conta, categoria, observação, etiquetas e comprovantes continuam só seus.</p>
            </>
          )}
        </div>
      )}
      <label className="block">
        <span className="label">Observação</span>
        <textarea className="input" rows={2} value={obs} onChange={(e) => setObs(e.target.value)} />
      </label>
      <CampoEtiquetas valor={etiquetas} onMudar={setEtiquetas} />
      {!(dosDois && !noCartao && quem === 'outro') && <CampoComprovantes c={comp} />}
      {editando && inicial?.parcelamento_id && (
        <p className="text-sm text-suave">Esta é a parcela {inicial.parcela_num}. A alteração vale só para ela.</p>
      )}
      <div className="flex justify-end gap-2 pt-2">
        <button className="btn-primary" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
      </div>
    </form>
  )
}
