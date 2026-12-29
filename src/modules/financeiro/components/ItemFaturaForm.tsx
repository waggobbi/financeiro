import { useState, type FormEvent } from 'react'
import { Erro } from '../../../components/Erro'
import { moeda, parseValor } from '../../../lib/format'
import type { Grupo } from '../../../lib/grupo'
import { CampoCompartilhar, Opcoes } from '../../nos/components/Campos'
import { problemaDe, type Forma, type ItemFatura, type Marca } from '../importar'
import type { Categoria } from '../types'
import { Divisao } from './Divisao'

const inteiro = (s: string) => (s.trim() ? Number(s) : null)

/** Corrige uma compra lida da fatura, ou acrescenta uma que faltou. Ainda não lança. */
export function ItemFaturaForm({ inicial, categorias, marcas, grupo, onSalvar, onTirar }: { inicial: ItemFatura; categorias: Categoria[]; marcas: 'terceiro' | 'nos' | null; grupo: Grupo | null; onSalvar: (i: ItemFatura) => void; onTirar?: () => void }) {
  const [descricao, setDescricao] = useState(inicial.descricao)
  const [valor, setValor] = useState(inicial.valor > 0 ? inicial.valor.toFixed(2).replace('.', ',') : '')
  const [data, setData] = useState(inicial.data ?? '')
  const [forma, setForma] = useState<Forma>(inicial.forma)
  const [parcela, setParcela] = useState(String(inicial.parcela ?? ''))
  const [parcelas, setParcelas] = useState(String(inicial.parcelas ?? ''))
  const [catId, setCatId] = useState(inicial.categoria_id ?? '')
  const [marca, setMarca] = useState<Marca>(inicial.marca ?? null)
  const [estorno, setEstorno] = useState(inicial.tipo === 'entrada')
  const [erro, setErro] = useState<string | null>(null)
  const v = parseValor(valor)
  const [k, n] = [inteiro(parcela), inteiro(parcelas)]

  function enviar(e: FormEvent) {
    e.preventDefault()
    const parcelado = forma === 'parcelado'
    const novo: ItemFatura = {
      ...inicial, descricao: descricao.trim(), valor: Math.round(v * 100) / 100, data: data || null, forma, tipo: estorno ? 'entrada' : 'saida',
      parcela: parcelado ? k : null, parcelas: parcelado ? n : null, categoria_id: catId || null, marca,
    }
    const p = problemaDe(novo)
    if (p) return setErro(p)
    onSalvar(novo)
  }

  return (
    <form onSubmit={enviar} className="space-y-3" noValidate>
      <Erro msg={erro} />
      <label className="block">
        <span className="label">Descrição</span>
        <input className="input" value={descricao} maxLength={120} onChange={(e) => setDescricao(e.target.value)} autoFocus={!onTirar} />
      </label>
      <Opcoes<Forma> rotulo="Forma de pagamento" opcoes={[['avista', 'À vista'], ['parcelado', 'Parcelado'], ['recorrente', 'Todo mês']]} valor={forma} onMudar={(f) => (setForma(f), f === 'recorrente' && setEstorno(false))} />
      {forma === 'parcelado' && (
        <div className="space-y-2 rounded bg-nevoa p-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="label">Parcela nesta fatura</span>
              <input className="input" type="number" inputMode="numeric" min={1} max={360} value={parcela} onChange={(e) => setParcela(e.target.value)} placeholder="Ex.: 4" />
            </label>
            <label className="block">
              <span className="label">Total de parcelas</span>
              <input className="input" type="number" inputMode="numeric" min={2} max={360} value={parcelas} onChange={(e) => setParcelas(e.target.value)} placeholder="Ex.: 10" />
            </label>
          </div>
          {v > 0 && k && n && k <= n ? <p className="text-sm">{k === n ? 'É a última parcela.' : `As parcelas ${k + 1} a ${n} entram nas próximas faturas, ${moeda(v)} cada.`}</p> : null}
        </div>
      )}
      {forma === 'recorrente' && <p className="rounded bg-nevoa p-3 text-sm">Entra em todas as próximas faturas, sem data para acabar. Para cancelar, toque nela na fatura.</p>}
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="label">{forma === 'parcelado' ? 'Valor da parcela' : 'Valor'} (R$)</span>
          <input className="input" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0,00" />
        </label>
        <label className="block">
          <span className="label">Data da compra</span>
          <input className="input" type="date" value={data} onChange={(e) => setData(e.target.value)} />
        </label>
      </div>
      <label className="block">
        <span className="label">Categoria</span>
        <select className="input" value={catId} onChange={(e) => setCatId(e.target.value)}>
          <option value="">Sem categoria</option>
          {categorias.filter((c) => c.tipo === 'saida').map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
        </select>
      </label>
      {marcas === 'nos' && grupo && <CampoCompartilhar grupo={grupo} valor={marca} onMudar={setMarca} total={v} />}
      {marcas === 'terceiro' && <Divisao dividida={marca === 'metade'} onMudar={(d) => setMarca(d ? 'metade' : null)} valor={v} />}
      {forma !== 'recorrente' && (
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" className="h-5 w-5 accent-cobalto" checked={estorno} onChange={(e) => setEstorno(e.target.checked)} />
          É um estorno (diminui a fatura)
        </label>
      )}
      <div className="flex justify-between gap-2 pt-2">
        {onTirar ? <button type="button" className="btn-danger" onClick={onTirar}>Tirar da lista</button> : <span />}
        <button className="btn-primary">{onTirar ? 'Salvar' : 'Acrescentar'}</button>
      </div>
    </form>
  )
}
