import { useState, type FormEvent } from 'react'
import { Erro } from '../../../components/Erro'
import { parseValor } from '../../../lib/format'
import { TIPOS_CONTA, type Conta } from '../types'

export function ContaForm({ inicial, onSalvar, onExcluir }: { inicial: Partial<Conta>; onSalvar: (c: Partial<Conta>) => void; onExcluir?: () => void }) {
  const [c, setC] = useState(inicial)
  const [saldo, setSaldo] = useState(String(inicial.saldo_inicial ?? 0).replace('.', ','))
  const [erro, setErro] = useState<string | null>(null)
  function enviar(e: FormEvent) {
    e.preventDefault()
    const s = parseValor(saldo || '0')
    if (!c.nome?.trim()) return setErro('Informe o nome.')
    if (Number.isNaN(s)) return setErro('Saldo inválido.')
    onSalvar({ id: c.id, nome: c.nome.trim(), tipo: c.tipo, cor: c.cor, ativo: c.ativo, saldo_inicial: s })
  }
  return (
    <form onSubmit={enviar} className="space-y-3">
      <Erro msg={erro} />
      <label className="block">
        <span className="label">Nome</span>
        <input className="input" value={c.nome ?? ''} onChange={(e) => setC({ ...c, nome: e.target.value })} placeholder="Ex.: Nubank" autoFocus />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="label">Tipo</span>
          <select className="input" value={c.tipo} onChange={(e) => setC({ ...c, tipo: e.target.value as Conta['tipo'] })}>
            {Object.entries(TIPOS_CONTA).filter(([k]) => k !== 'cartao_credito').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="label">Saldo inicial (R$)</span>
          <input className="input" inputMode="decimal" value={saldo} onChange={(e) => setSaldo(e.target.value)} />
        </label>
      </div>
      <div className="flex items-center gap-4">
        <label className="flex items-center gap-2">
          Cor <input type="color" value={c.cor} onChange={(e) => setC({ ...c, cor: e.target.value })} />
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" className="h-5 w-5 accent-cobalto" checked={c.ativo ?? true} onChange={(e) => setC({ ...c, ativo: e.target.checked })} /> Ativa
        </label>
      </div>
      <div className="flex justify-between pt-2">
        {onExcluir ? <button type="button" className="btn-danger" onClick={onExcluir}>Excluir</button> : <span />}
        <button className="btn-primary">Salvar</button>
      </div>
    </form>
  )
}
