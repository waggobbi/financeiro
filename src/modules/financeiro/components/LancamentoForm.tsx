import { useState, type FormEvent } from 'react'
import { Erro } from '../../../components/Erro'
import { divideParcelas, hoje, moeda, parseValor } from '../../../lib/format'
import { criarParcelamento, salvarLancamento } from '../api'
import type { Categoria, Conta, Lancamento, Tipo } from '../types'

type Repetir = 'nao' | 'parcelado' | 'recorrente'

export function LancamentoForm({
  inicial,
  tipoInicial = 'saida',
  repetirInicial = 'nao',
  contas,
  categorias,
  onSalvo,
}: {
  inicial?: Lancamento
  tipoInicial?: Tipo
  repetirInicial?: Repetir
  contas: Conta[]
  categorias: Categoria[]
  onSalvo: () => void
}) {
  const editando = Boolean(inicial)
  const [tipo, setTipo] = useState<Tipo>(inicial?.tipo ?? tipoInicial)
  const [descricao, setDescricao] = useState(inicial?.descricao ?? '')
  const [valor, setValor] = useState(inicial ? String(inicial.valor).replace('.', ',') : '')
  const [venc, setVenc] = useState(inicial?.data_vencimento ?? hoje())
  const [pago, setPago] = useState(inicial ? inicial.data_pagamento != null : false)
  const [dataPag, setDataPag] = useState(inicial?.data_pagamento ?? hoje())
  const [contaId, setContaId] = useState(inicial?.conta_id ?? contas.find((c) => c.ativo)?.id ?? '')
  const [catId, setCatId] = useState(inicial?.categoria_id ?? '')
  const [obs, setObs] = useState(inicial?.observacao ?? '')
  const [repetir, setRepetir] = useState<Repetir>(repetirInicial)
  const [n, setN] = useState('12')
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  const cats = categorias.filter((c) => c.tipo === tipo)
  const v = parseValor(valor)
  const parcelas = Math.max(1, Math.min(360, Number(n) || 1))

  async function enviar(e: FormEvent) {
    e.preventDefault()
    if (!descricao.trim()) return setErro('Informe uma descrição.')
    if (!(v > 0)) return setErro('Informe um valor maior que zero.')
    setSalvando(true)
    setErro(null)
    try {
      const comum = {
        tipo,
        descricao: descricao.trim(),
        conta_id: contaId || null,
        categoria_id: catId || null,
      }
      if (!editando && repetir !== 'nao') {
        await criarParcelamento({
          ...comum,
          modo: repetir,
          valor_total: repetir === 'parcelado' ? v : v * parcelas,
          valor_parcela: repetir === 'recorrente' ? v : undefined,
          num_parcelas: parcelas,
          data_primeira: venc,
          observacao: obs || null,
        })
      } else {
        await salvarLancamento({
          ...comum,
          id: inicial?.id,
          valor: v,
          data_vencimento: venc,
          data_pagamento: pago ? dataPag : null,
          observacao: obs || null,
        })
      }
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
            onClick={() => (setTipo(t), setCatId(''))}
            className={`btn border ${tipo === t ? (t === 'saida' ? 'border-red-300 bg-red-50 text-red-700' : 'border-emerald-300 bg-emerald-50 text-emerald-700') : 'border-slate-200 text-slate-600'}`}
          >
            {t === 'saida' ? '↓ Saída / despesa' : '↑ Entrada / receita'}
          </button>
        ))}
      </div>
      <div>
        <label className="label">Descrição</label>
        <input className="input" value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: Conta de luz" autoFocus />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">{repetir === 'parcelado' ? 'Valor total' : repetir === 'recorrente' ? 'Valor mensal' : 'Valor'} (R$)</label>
          <input className="input" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0,00" />
        </div>
        <div>
          <label className="label">{repetir === 'nao' ? 'Vencimento' : '1º vencimento'}</label>
          <input className="input" type="date" value={venc} onChange={(e) => setVenc(e.target.value)} required />
        </div>
      </div>

      {!editando && (
        <div className="rounded-lg bg-slate-50 p-3">
          <label className="label">Repetir</label>
          <div className="grid grid-cols-3 gap-2">
            {([['nao', 'Não'], ['parcelado', 'Parcelado'], ['recorrente', 'Todo mês']] as [Repetir, string][]).map(([k, l]) => (
              <button type="button" key={k} onClick={() => setRepetir(k)} className={`btn border text-xs ${repetir === k ? 'border-indigo-300 bg-white text-indigo-700' : 'border-transparent text-slate-600'}`}>
                {l}
              </button>
            ))}
          </div>
          {repetir !== 'nao' && (
            <div className="mt-3 flex items-center gap-2 text-sm">
              <input className="input w-20" type="number" min={1} max={360} value={n} onChange={(e) => setN(e.target.value)} />
              <span className="text-slate-600">
                {repetir === 'parcelado'
                  ? v > 0 && `parcelas de ${moeda(divideParcelas(v, parcelas)[parcelas - 1])}`
                  : v > 0 && `meses (total ${moeda(v * parcelas)})`}
              </span>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">Conta / cartão</label>
          <select className="input" value={contaId} onChange={(e) => setContaId(e.target.value)}>
            <option value="">—</option>
            {contas.filter((c) => c.ativo || c.id === contaId).map((c) => (
              <option key={c.id} value={c.id}>{c.nome}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">Categoria</label>
          <select className="input" value={catId} onChange={(e) => setCatId(e.target.value)}>
            <option value="">—</option>
            {cats.map((c) => (
              <option key={c.id} value={c.id}>{c.nome}</option>
            ))}
          </select>
        </div>
      </div>

      {(editando || repetir === 'nao') && (
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={pago} onChange={(e) => setPago(e.target.checked)} className="h-4 w-4" />
            {tipo === 'saida' ? 'Já foi pago' : 'Já foi recebido'}
          </label>
          {pago && <input className="input w-auto" type="date" value={dataPag} onChange={(e) => setDataPag(e.target.value)} />}
        </div>
      )}

      <div>
        <label className="label">Observação</label>
        <textarea className="input" rows={2} value={obs} onChange={(e) => setObs(e.target.value)} />
      </div>
      {editando && inicial?.parcelamento_id && (
        <p className="text-xs text-slate-500">Esta é a parcela {inicial.parcela_num}. A alteração vale só para ela.</p>
      )}
      <div className="flex justify-end gap-2 pt-2">
        <button className="btn-primary" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
      </div>
    </form>
  )
}
