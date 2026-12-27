import { useState, type FormEvent } from 'react'
import { Erro } from '../../../components/Erro'
import { hoje, parseValor } from '../../../lib/format'
import { excluirTransferencia, salvarTransferencia } from '../api'
import { ehCartao } from '../faturas'
import type { Conta, Transferencia } from '../types'

/** Move dinheiro de uma conta para outra, sem contar como entrada nem saída. */
export function TransferenciaForm({ contas, inicial, onPronto }: { contas: Conta[]; inicial?: Transferencia; onPronto: () => void }) {
  const opcoes = contas.filter((c) => !ehCartao(c) && (c.ativo || c.id === inicial?.origem_id || c.id === inicial?.destino_id))
  const [origem, setOrigem] = useState(inicial ? (inicial.origem_id ?? '') : (opcoes[0]?.id ?? ''))
  const [destino, setDestino] = useState(inicial ? (inicial.destino_id ?? '') : (opcoes[1]?.id ?? ''))
  const [valor, setValor] = useState(inicial ? inicial.valor.toFixed(2).replace('.', ',') : '')
  const [data, setData] = useState(inicial?.data ?? hoje())
  const [obs, setObs] = useState(inicial?.observacao ?? '')
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  async function executar(f: () => Promise<void>) {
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
    const v = parseValor(valor)
    if (!(v > 0)) return setErro('Informe um valor maior que zero.')
    // numa transferência antiga, a conta pode ter sido excluída
    if ((!origem && !(inicial && !inicial.origem_id)) || (!destino && !(inicial && !inicial.destino_id))) return setErro('Escolha as duas contas.')
    if (origem === destino) return setErro('Escolha duas contas diferentes.')
    void executar(() => salvarTransferencia({ id: inicial?.id, origem_id: origem || null, destino_id: destino || null, valor: v, data, observacao: obs.trim() || null }))
  }

  if (!inicial && opcoes.length < 2) return <p>Para transferir, cadastre pelo menos duas contas em “Contas”.</p>

  const seletor = (rotulo: string, v: string, mudar: (v: string) => void, excluida: boolean) => (
    <label className="block">
      <span className="label">{rotulo}</span>
      <select className="input" value={v} onChange={(e) => mudar(e.target.value)}>
        {excluida && <option value="">Conta excluída</option>}
        {opcoes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
      </select>
    </label>
  )

  return (
    <form onSubmit={enviar} className="space-y-3">
      <Erro msg={erro} />
      <div className="grid grid-cols-2 gap-3">
        {seletor('Sai de', origem, setOrigem, Boolean(inicial && !inicial.origem_id))}
        {seletor('Vai para', destino, setDestino, Boolean(inicial && !inicial.destino_id))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="label">Valor (R$)</span>
          <input className="input" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0,00" autoFocus />
        </label>
        <label className="block">
          <span className="label">Data</span>
          <input className="input" type="date" max={hoje()} value={data} onChange={(e) => setData(e.target.value)} required />
        </label>
      </div>
      <label className="block">
        <span className="label">Observação</span>
        <input className="input" value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Opcional" />
      </label>
      <p className="text-sm text-suave">Muda o saldo das duas contas e não conta como entrada nem saída. Para guardar no cofrinho, use a tela Cofrinho.</p>
      <div className="flex justify-between pt-2">
        {inicial ? (
          <button type="button" className="btn-danger" disabled={salvando} onClick={() => confirm('Excluir esta transferência? O saldo das contas volta ao que era.') && void executar(() => excluirTransferencia(inicial.id))}>Excluir</button>
        ) : <span />}
        <button className="btn-primary" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
      </div>
    </form>
  )
}
