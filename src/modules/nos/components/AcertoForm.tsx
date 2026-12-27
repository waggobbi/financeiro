import { useState, type FormEvent } from 'react'
import { Erro } from '../../../components/Erro'
import type { Grupo } from '../../../lib/grupo'
import { dataBR, hoje, moeda, parseValor } from '../../../lib/format'
import type { Conta } from '../../financeiro/types'
import { contaPadrao, confirmarAcerto, registrarAcerto, type Acerto, type LinhaConta } from '../nos'
import { CampoConta, Opcoes } from './Campos'

/** A conta que levou ao saldo, na direção de quem deve. */
export function TabelaConta({ linhas, total, grupo }: { linhas: LinhaConta[]; total: number; grupo: Grupo }) {
  const eu = total < 0 // eu devo
  const sinal = (v: number) => (eu ? -v : v)
  return (
    <table className="w-full">
      <thead>
        <tr className="text-left text-sm text-suave">
          <th className="py-1 font-semibold">O que entrou</th>
          <th className="py-1 pl-3 text-right font-semibold">Cheio</th>
          <th className="py-1 pl-3 text-right font-semibold">{eu ? 'Você deve' : `${grupo.outro.nome} deve`}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-claro border-y border-claro">
        {linhas.map((l) => (
          <tr key={l.rotulo}>
            <td className="py-2 break-words">{l.rotulo}</td>
            <td className="py-2 pl-3 text-right tabular-nums whitespace-nowrap text-suave">{l.cheio != null && moeda(l.cheio)}</td>
            <td className="py-2 pl-3 text-right font-bold tabular-nums whitespace-nowrap">{sinal(l.efeito) < 0 ? '− ' : '+ '}{moeda(Math.abs(l.efeito))}</td>
          </tr>
        ))}
        <tr className="font-extrabold">
          <td className="py-2" colSpan={2}>{total === 0 ? 'Ninguém deve nada' : eu ? `Você deve a ${grupo.outro.nome}` : `${grupo.outro.nome} deve a você`}</td>
          <td className="py-2 pl-3 text-right tabular-nums whitespace-nowrap">{moeda(Math.abs(total))}</td>
        </tr>
      </tbody>
    </table>
  )
}

/** Fecha o mês: registra o Pix (ou dinheiro) que passou de um para o outro. */
export function AcertoForm({ grupo, saldo, contas, onPronto }: { grupo: Grupo; saldo: number; contas: Conta[]; onPronto: () => void }) {
  const { outro } = grupo
  const [direcao, setDirecao] = useState<'paguei' | 'recebi'>(saldo > 0 ? 'recebi' : 'paguei')
  const recebi = direcao === 'recebi'
  const [valor, setValor] = useState(saldo !== 0 ? Math.abs(saldo).toFixed(2).replace('.', ',') : '')
  const [data, setData] = useState(hoje())
  const [contaId, setContaId] = useState(contaPadrao(contas))
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const v = parseValor(valor)
  const depois = Math.round((saldo + (recebi ? -v : v)) * 100) / 100

  async function enviar(e: FormEvent) {
    e.preventDefault()
    if (!(v > 0)) return setErro('Informe um valor maior que zero.')
    setErro(null)
    setSalvando(true)
    try {
      await registrarAcerto(recebi, v, data, contaId || null)
      onPronto()
    } catch (e) {
      setErro((e as Error).message)
      setSalvando(false)
    }
  }

  return (
    <form onSubmit={enviar} className="space-y-3">
      <Erro msg={erro} />
      <Opcoes rotulo="Quem passou o dinheiro" opcoes={[['paguei', `Eu paguei a ${outro.nome}`], ['recebi', `${outro.nome} me pagou`]]} valor={direcao} onMudar={setDirecao} />
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="label">Valor (R$)</span>
          <input className="input" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0,00" />
        </label>
        <label className="block">
          <span className="label">Data</span>
          <input className="input" type="date" max={hoje()} value={data} onChange={(e) => setData(e.target.value)} required />
        </label>
      </div>
      <CampoConta rotulo={`${recebi ? 'Entrou na conta' : 'Saiu da conta'} (só você vê)`} contas={contas} valor={contaId} onMudar={setContaId} />
      {v > 0 && (
        <p className="rounded bg-claro p-3">
          {depois === 0 ? 'Com isso, ninguém deve nada.' : depois < 0 ? <>Depois disso, você ainda deve <strong>{moeda(-depois)}</strong>, que continua para o próximo mês.</> : <>Depois disso, {outro.nome} deve <strong>{moeda(depois)}</strong> a você, e isso abate os próximos gastos.</>}
        </p>
      )}
      <p className="text-sm text-suave">{outro.nome} vai ver o registro e confirmar. Isso não conta como gasto nem como entrada do mês.</p>
      <div className="flex justify-end"><button className="btn-primary" disabled={salvando}>{salvando ? 'Salvando…' : 'Registrar'}</button></div>
    </form>
  )
}

export function ConfirmarForm({ acerto, grupo, contas, onPronto }: { acerto: Acerto; grupo: Grupo; contas: Conta[]; onPronto: () => void }) {
  const recebi = acerto.para === grupo.eu.id
  const [contaId, setContaId] = useState(contaPadrao(contas))
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  async function enviar(e: FormEvent) {
    e.preventDefault()
    setErro(null)
    setSalvando(true)
    try {
      await confirmarAcerto(acerto.id, contaId || null)
      onPronto()
    } catch (e) {
      setErro((e as Error).message)
      setSalvando(false)
    }
  }
  return (
    <form onSubmit={enviar} className="space-y-3">
      <Erro msg={erro} />
      <p>{recebi ? `${grupo.outro.nome} pagou a você` : `Você pagou a ${grupo.outro.nome}`} <strong>{moeda(acerto.valor)}</strong> em {dataBR(acerto.data)}.</p>
      <CampoConta rotulo={`${recebi ? 'Entrou na conta' : 'Saiu da conta'} (só você vê)`} contas={contas} valor={contaId} onMudar={setContaId} />
      <div className="flex justify-end"><button className="btn-primary" disabled={salvando}>Confirmar</button></div>
    </form>
  )
}
