import { useState, type FormEvent } from 'react'
import { Erro } from '../../../components/Erro'
import type { Grupo } from '../../../lib/grupo'
import { hoje, moeda, parseValor } from '../../../lib/format'
import type { DeQuem } from '../../financeiro/types'
import { deQuem, encerrarContaCasa, salvarContaCasa, type ContaCasa } from '../nos'
import { CampoDeQuem, Opcoes } from './Campos'

export type Repete = 'mes' | 'ano' | 'parcelas'

/** Cadastra ou muda uma conta que se repete. De quanto em quanto tempo ela vence se escolhe só ao criar. */
export function ContaCasaForm({ grupo, conta, repete: inicial = 'mes', onPronto }: { grupo: Grupo; conta?: ContaCasa; repete?: Repete; onPronto: () => void }) {
  const { eu, outro } = grupo
  const [descricao, setDescricao] = useState(conta?.descricao ?? '')
  const [valor, setValor] = useState(conta ? conta.valor.toFixed(2).replace('.', ',') : '')
  const [primeiro, setPrimeiro] = useState(hoje())
  const [dia, setDia] = useState(String(conta?.dia ?? ''))
  const [paga, setPaga] = useState<'eu' | 'outro'>(conta && conta.pago_por !== eu.id ? 'outro' : 'eu')
  const [quem, setQuem] = useState<DeQuem>(conta ? deQuem(conta.responsavel, grupo) : 'metade')
  const [repete, setRepete] = useState<Repete>(conta ? (conta.parcelas ? 'parcelas' : conta.intervalo === 12 ? 'ano' : 'mes') : inicial)
  const [parcelas, setParcelas] = useState('10')
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const v = parseValor(valor)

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
    const d = conta ? Number(dia) : Number(primeiro.slice(8))
    if (!descricao.trim()) return setErro('Informe a descrição.')
    if (!(v > 0)) return setErro('Informe um valor maior que zero.')
    if (!Number.isInteger(d) || d < 1 || d > 31) return setErro('Informe o dia do vencimento, de 1 a 31.')
    const n = repete === 'parcelas' ? Number(parcelas) : null
    if (!conta && n != null && (!Number.isInteger(n) || n < 2 || n > 60)) return setErro('Informe o número de parcelas, de 2 a 60.')
    void acao(() => salvarContaCasa({ id: conta?.id ?? null, descricao: descricao.trim(), valor: v, primeiro: conta ? null : primeiro, dia: d, euPago: paga === 'eu', deQuem: quem, intervalo: repete === 'ano' ? 12 : 1, parcelas: n }))
  }

  return (
    <form onSubmit={enviar} className="space-y-3">
      <Erro msg={erro} />
      <label className="block">
        <span className="label">Descrição</span>
        <input className="input" value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder={repete === 'ano' ? 'Ex.: Seguro da casa' : repete === 'parcelas' ? 'Ex.: IPTU' : 'Ex.: Internet'} autoFocus={!conta} />
      </label>
      {!conta && <Opcoes rotulo="Quando vence" opcoes={[['mes', 'Todo mês'], ['ano', 'Todo ano'], ['parcelas', 'Em parcelas']]} valor={repete} onMudar={setRepete} />}
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="label">{repete === 'ano' ? 'Valor por ano' : repete === 'parcelas' ? 'Valor da parcela' : 'Valor por mês'} (R$)</span>
          <input className="input" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0,00" />
        </label>
        {conta ? (
          <label className="block">
            <span className="label">Dia do vencimento</span>
            <input className="input" type="number" min={1} max={31} value={dia} onChange={(e) => setDia(e.target.value)} />
          </label>
        ) : (
          <label className="block">
            <span className="label">Próximo vencimento</span>
            <input className="input" type="date" value={primeiro} onChange={(e) => setPrimeiro(e.target.value)} required />
          </label>
        )}
      </div>
      {!conta && repete === 'parcelas' && (
        <label className="block">
          <span className="label">Quantas parcelas faltam pagar, uma por mês</span>
          <input className="input" type="number" inputMode="numeric" min={2} max={60} value={parcelas} onChange={(e) => setParcelas(e.target.value)} />
          {v > 0 && Number(parcelas) >= 2 && <span className="mt-1 block text-sm text-suave">Total de {moeda(v * Number(parcelas))}.</span>}
        </label>
      )}
      {repete !== 'parcelas' && <p className="text-sm text-suave">{repete === 'ano' ? 'Se o valor ainda vai mudar, informe o do último ano.' : 'Se o valor muda todo mês, como a luz, informe uma média.'} Ao pagar, você coloca o valor certo.</p>}
      <Opcoes rotulo="Quem costuma pagar" opcoes={[['eu', 'Eu'], ['outro', outro.nome]]} valor={paga} onMudar={setPaga} />
      <CampoDeQuem grupo={grupo} valor={quem} onMudar={setQuem} total={v} euPago={paga === 'eu'} />
      {conta && <p className="text-sm text-suave">A mudança vale para o que vence de hoje em diante e ainda não foi pago.</p>}
      <div className="flex flex-wrap justify-between gap-2 pt-2">
        {conta ? <button type="button" className="btn-danger" disabled={salvando} onClick={() => confirm(`Encerrar "${conta.descricao}"? O que ainda não venceu sai da lista.`) && acao(() => encerrarContaCasa(conta.id))}>Encerrar</button> : <span />}
        <button className="btn-primary" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
      </div>
    </form>
  )
}
