import { useState, type FormEvent } from 'react'
import { Erro } from '../../../components/Erro'
import { dataBR, parseValor } from '../../../lib/format'
import { mudarAssinatura } from '../cartoes'
import { CampoCompartilhar } from '../../nos/components/Campos'
import type { Grupo } from '../../../lib/grupo'
import type { Cartao } from '../faturas'
import type { Assinatura, Categoria, Lancamento } from '../types'
import { Divisao } from './Divisao'
import { CampoEtiquetas } from './CampoEtiquetas'

/** Muda uma compra recorrente a partir de uma cobrança; as anteriores ficam como estão. */
export function AssinaturaForm({
  assinatura: a,
  cobranca,
  cartao,
  categorias,
  grupo,
  onPronto,
}: {
  assinatura: Assinatura
  cobranca: Lancamento
  cartao: Cartao
  categorias: Categoria[]
  grupo: Grupo | null
  onPronto: () => void
}) {
  const [descricao, setDescricao] = useState(a.descricao)
  const [valor, setValor] = useState(a.valor.toFixed(2).replace('.', ','))
  const [dia, setDia] = useState(String(a.dia))
  const [catId, setCatId] = useState(a.categoria_id ?? '')
  const [dividida, setDividida] = useState(a.dividida)
  const [quem, setQuem] = useState(a.nos_de_quem)
  const [obs, setObs] = useState(a.observacao ?? '')
  const [etiquetas, setEtiquetas] = useState(a.etiquetas)
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const podeCompartilhar = grupo != null && !cartao.de_terceiro
  const v = parseValor(valor)
  const d = Number(dia)

  async function enviar(e: FormEvent) {
    e.preventDefault()
    if (!descricao.trim()) return setErro('Informe a descrição.')
    if (!(v > 0)) return setErro('Informe um valor maior que zero.')
    if (!Number.isInteger(d) || d < 1 || d > 31) return setErro('Informe o dia da cobrança, de 1 a 31.')
    setErro(null)
    setSalvando(true)
    try {
      await mudarAssinatura(a.id, cobranca.data_compra!, { descricao: descricao.trim(), valor: v, dividida: podeCompartilhar ? quem === 'metade' : dividida, nos_de_quem: podeCompartilhar ? quem : null, categoria_id: catId || null, observacao: obs.trim() || null, dia: d, etiquetas })
      onPronto()
    } catch (e) {
      setErro((e as Error).message)
      setSalvando(false)
    }
  }

  return (
    <form onSubmit={enviar} className="space-y-3">
      <Erro msg={erro} />
      <p className="rounded bg-nevoa p-3 text-sm">Vale a partir da cobrança de <strong>{dataBR(cobranca.data_compra)}</strong>. As anteriores e as já pagas ficam como estão.</p>
      <label className="block">
        <span className="label">Descrição</span>
        <input className="input" value={descricao} onChange={(e) => setDescricao(e.target.value)} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="label">Valor por mês (R$)</span>
          <input className="input" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} />
        </label>
        <label className="block">
          <span className="label">Dia da cobrança</span>
          <input className="input" type="number" min={1} max={31} value={dia} onChange={(e) => setDia(e.target.value)} />
        </label>
      </div>
      {podeCompartilhar ? <CampoCompartilhar grupo={grupo} valor={quem} onMudar={setQuem} total={v} /> : cartao.de_terceiro && <Divisao dividida={dividida} onMudar={setDividida} valor={v} />}
      <label className="block">
        <span className="label">Categoria</span>
        <select className="input" value={catId} onChange={(e) => setCatId(e.target.value)}>
          <option value="">Sem categoria</option>
          {categorias.filter((c) => c.tipo === 'saida' || c.id === catId).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
        </select>
      </label>
      <label className="block">
        <span className="label">Observação</span>
        <input className="input" value={obs} onChange={(e) => setObs(e.target.value)} />
      </label>
      <CampoEtiquetas valor={etiquetas} onMudar={setEtiquetas} />
      <div className="flex justify-end pt-2">
        <button className="btn-primary" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
      </div>
    </form>
  )
}
