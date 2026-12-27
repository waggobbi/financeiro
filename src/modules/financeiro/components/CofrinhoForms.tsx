import { useState, type FormEvent } from 'react'
import { Erro } from '../../../components/Erro'
import { dataBR, hoje, moeda, parseValor } from '../../../lib/format'
import { calcularCofrinho, type TaxaCdi } from '../cofrinho'
import { salvarCofrinho, salvarMov, type CofrinhoCalculado } from '../cofrinhoApi'
import { ehCartao } from '../faturas'
import type { Cofrinho, Conta, MovCofrinho } from '../types'

const emTexto = (v: number) => v.toFixed(2).replace('.', ',')

const TEXTOS: Record<MovCofrinho['tipo'], { valor: string; data: string; ajuda: string }> = {
  inicial: { valor: 'Quanto já estava lá (R$)', data: 'Nesta data', ajuda: 'Esse valor não sai de nenhuma conta, porque já estava guardado.' },
  guardar: { valor: 'Quanto você guardou (R$)', data: 'Guardado em', ajuda: 'Não entra nas saídas do mês: o dinheiro continua seu, só mudou de lugar.' },
  resgatar: { valor: 'Quanto caiu na conta (R$)', data: 'Resgatado em', ajuda: 'Use o valor que o banco depositou, já sem os impostos. Não entra nas entradas do mês.' },
  acerto: { valor: 'Valor guardado no app do banco (R$)', data: 'Visto em', ajuda: 'O hub passa a usar esse valor e continua rendendo a partir dele.' },
}

/** Guardar, resgatar ou acertar o saldo com o banco. */
export function MovCofrinhoForm({
  tipo,
  cofrinhos,
  cofrinhoId,
  inicial,
  taxas,
  contas,
  onPronto,
}: {
  tipo: MovCofrinho['tipo']
  cofrinhos: CofrinhoCalculado[]
  cofrinhoId?: string
  inicial?: MovCofrinho
  taxas: TaxaCdi[]
  contas: Conta[]
  onPronto: () => void
}) {
  const comConta = tipo === 'guardar' || tipo === 'resgatar'
  const opcoes = contas.filter((c) => !ehCartao(c) && (c.ativo || c.id === inicial?.conta_id))
  const [id, setId] = useState(inicial?.cofrinho_id ?? cofrinhoId ?? cofrinhos[0].id)
  const [valor, setValor] = useState(inicial ? emTexto(inicial.valor) : '')
  const [data, setData] = useState(inicial?.data ?? hoje())
  const [contaId, setContaId] = useState(inicial ? (inicial.conta_id ?? '') : (opcoes[0]?.id ?? ''))
  const [obs, setObs] = useState(inicial?.observacao ?? '')
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const v = parseValor(valor)
  const t = TEXTOS[tipo]
  const cofrinho = cofrinhos.find((c) => c.id === id)!
  // o que o hub calcula para o dia, sem contar o movimento que está sendo editado
  const havia = calcularCofrinho(cofrinho, cofrinho.movs.filter((m) => m.id !== inicial?.id), taxas, data || hoje()).liquido

  async function enviar(e: FormEvent) {
    e.preventDefault()
    if (tipo === 'acerto' ? !(valor.trim() && v >= 0) : !(v > 0)) return setErro(tipo === 'acerto' ? 'Informe o valor que aparece no banco.' : 'Informe um valor maior que zero.')
    setErro(null)
    setSalvando(true)
    try {
      await salvarMov({ id: inicial?.id, cofrinho_id: id, tipo, valor: v, data, conta_id: comConta ? contaId || null : null, observacao: obs.trim() || null })
      onPronto()
    } catch (e) {
      setErro((e as Error).message)
      setSalvando(false)
    }
  }

  return (
    <form onSubmit={enviar} className="space-y-3">
      <Erro msg={erro} />
      {cofrinhos.length > 1 && !inicial && !cofrinhoId && (
        <label className="block">
          <span className="label">Cofrinho</span>
          <select className="input" value={id} onChange={(e) => setId(e.target.value)}>
            {cofrinhos.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select>
        </label>
      )}
      <div className="grid grid-cols-2 items-end gap-3">
        <label className="block">
          <span className="label">{t.valor}</span>
          <input className="input" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0,00" autoFocus />
        </label>
        <label className="block">
          <span className="label">{t.data}</span>
          <input className="input" type="date" max={hoje()} value={data} onChange={(e) => setData(e.target.value)} required />
        </label>
      </div>
      {tipo === 'resgatar' && v > 0 && (
        <p className="rounded bg-nevoa p-3 text-sm">
          {v <= havia ? (
            <>Ficam <strong>{moeda(havia - v)}</strong> no cofrinho.</>
          ) : (
            <>Pelas contas do hub, havia <strong>{moeda(havia)}</strong> em {dataBR(data)}. Se o valor está certo, o cofrinho fica zerado e a diferença conta como rendimento.</>
          )}
        </p>
      )}
      {tipo === 'acerto' && <p className="rounded bg-nevoa p-3 text-sm">Pelas contas do hub, são <strong>{moeda(havia)}</strong> em {dataBR(data)}.</p>}
      {comConta && (
        <label className="block">
          <span className="label">{tipo === 'guardar' ? 'Sai da conta' : 'Volta para a conta'}</span>
          <select className="input" value={contaId} onChange={(e) => setContaId(e.target.value)}>
            {opcoes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            <option value="">{tipo === 'guardar' ? 'Não descontar de nenhuma conta' : 'Não somar em nenhuma conta'}</option>
          </select>
        </label>
      )}
      <label className="block">
        <span className="label">Observação</span>
        <input className="input" value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Opcional" />
      </label>
      <p className="text-sm text-suave">{t.ajuda}</p>
      <div className="flex justify-end pt-2">
        <button className="btn-primary" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
      </div>
    </form>
  )
}

/** Cria ou edita um cofrinho. Ao criar, dá para informar o que já está guardado. */
export function CofrinhoForm({ inicial, onPronto, onExcluir }: { inicial?: Cofrinho; onPronto: () => void; onExcluir?: () => void }) {
  const [nome, setNome] = useState(inicial?.nome ?? 'Cofrinho Itaú')
  const [pct, setPct] = useState(String(inicial?.pct_cdi ?? 100).replace('.', ','))
  const [saldo, setSaldo] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  async function enviar(e: FormEvent) {
    e.preventDefault()
    const p = parseValor(pct)
    const s = parseValor(saldo || '0')
    if (!nome.trim()) return setErro('Informe o nome.')
    if (!(p > 0)) return setErro('Informe quanto rende, em % do CDI.')
    if (!(s >= 0)) return setErro('Valor guardado inválido.')
    setErro(null)
    setSalvando(true)
    try {
      const id = await salvarCofrinho({ id: inicial?.id, nome: nome.trim(), pct_cdi: p })
      if (!inicial && s > 0) await salvarMov({ cofrinho_id: id, tipo: 'inicial', valor: s, data: hoje(), conta_id: null, observacao: null })
      onPronto()
    } catch (e) {
      setErro((e as Error).message)
      setSalvando(false)
    }
  }

  return (
    <form onSubmit={enviar} className="space-y-3">
      <Erro msg={erro} />
      <label className="block">
        <span className="label">Nome</span>
        <input className="input" value={nome} onChange={(e) => setNome(e.target.value)} />
      </label>
      <div className="grid grid-cols-2 items-end gap-3">
        <label className="block">
          <span className="label">Rende (% do CDI)</span>
          <input className="input" inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} />
        </label>
        {!inicial && (
          <label className="block">
            <span className="label">Já tem lá hoje (R$)</span>
            <input className="input" inputMode="decimal" value={saldo} onChange={(e) => setSaldo(e.target.value)} placeholder="0,00" />
          </label>
        )}
      </div>
      {!inicial && <p className="text-sm text-suave">Use o valor guardado que aparece no app do banco. Ele não sai de nenhuma conta do hub.</p>}
      <div className="flex justify-between pt-2">
        {onExcluir ? <button type="button" className="btn-danger" onClick={onExcluir}>Excluir</button> : <span />}
        <button className="btn-primary" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
      </div>
    </form>
  )
}
