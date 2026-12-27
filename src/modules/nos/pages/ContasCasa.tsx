import { useState, type FormEvent } from 'react'
import { Erro } from '../../../components/Erro'
import { LigarContas } from '../../../components/LigarContas'
import { Modal } from '../../../components/Modal'
import { Carregando, Corpo, Numero, Topo } from '../../../components/Pagina'
import type { Grupo } from '../../../lib/grupo'
import { hoje, moeda, parseValor } from '../../../lib/format'
import { useCarregar } from '../../financeiro/api'
import type { DeQuem } from '../../financeiro/types'
import { CampoDeQuem, Opcoes } from '../components/Campos'
import { carregarNos, deQuem, encerrarContaCasa, parte, salvarContaCasa, type ContaCasa } from '../nos'

export function ContasCasa() {
  const nos = useCarregar(carregarNos, [])
  const [editando, setEditando] = useState<ContaCasa | 'nova' | null>(null)
  if (nos.erro) return <Corpo><Erro msg={nos.erro} /></Corpo>
  if (!nos.dados) return <Carregando />
  const { grupo, contas } = nos.dados
  if (!grupo)
    return (
      <>
        <Topo titulo="Contas da casa" />
        <Corpo><LigarContas /></Corpo>
      </>
    )
  const { eu, outro } = grupo
  const soma = (f: (c: ContaCasa) => number) => contas.reduce((a, c) => a + f(c), 0)
  return (
    <>
      <Topo titulo="Contas da casa" acoes={<button className="btn-topo" onClick={() => setEditando('nova')}>Adicionar conta</button>}>
        <Numero rotulo="Por mês" valor={moeda(soma((c) => c.valor))} />
        <Numero rotulo="Sua parte" valor={moeda(soma((c) => parte(c, eu.id)))} destaque />
      </Topo>
      <Corpo>
        {contas.length === 0 ? (
          <div className="vazio">Cadastre aluguel, luz, internet. Cada conta aparece todo mês em Nós, e o desconto entra quando alguém marca como paga.</div>
        ) : (
          <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
            {contas.map((c) => {
              const minha = c.criado_por === eu.id
              const texto = (
                <>
                  <span className="block truncate text-[17px] font-bold">{c.descricao}</span>
                  <span className="mt-3 block text-[28px] font-extrabold leading-none tracking-tight">{moeda(c.valor)}</span>
                  <span className="mt-2 block">Todo dia {c.dia}, {c.pago_por === eu.id ? 'você paga' : `${outro.nome} paga`}</span>
                  <span className="block">{!c.responsavel ? 'Meio a meio' : c.responsavel === eu.id ? 'Só sua' : `Só de ${outro.nome}`}{!minha && `, cadastrada por ${outro.nome}`}</span>
                </>
              )
              return minha ? (
                <button key={c.id} className="cursor-pointer rounded bg-claro p-5 text-left transition hover:bg-ceu" onClick={() => setEditando(c)}>{texto}</button>
              ) : (
                <div key={c.id} className="rounded bg-nevoa p-5">{texto}</div>
              )
            })}
          </div>
        )}
      </Corpo>
      {editando && (
        <Modal titulo={editando === 'nova' ? 'Nova conta da casa' : 'Mudar conta da casa'} onClose={() => setEditando(null)}>
          <ContaCasaForm grupo={grupo} conta={editando === 'nova' ? undefined : editando} onPronto={() => (setEditando(null), nos.recarregar())} />
        </Modal>
      )}
    </>
  )
}

function ContaCasaForm({ grupo, conta, onPronto }: { grupo: Grupo; conta?: ContaCasa; onPronto: () => void }) {
  const { eu, outro } = grupo
  const [descricao, setDescricao] = useState(conta?.descricao ?? '')
  const [valor, setValor] = useState(conta ? conta.valor.toFixed(2).replace('.', ',') : '')
  const [primeiro, setPrimeiro] = useState(hoje())
  const [dia, setDia] = useState(String(conta?.dia ?? ''))
  const [paga, setPaga] = useState<'eu' | 'outro'>(conta && conta.pago_por !== eu.id ? 'outro' : 'eu')
  const [quem, setQuem] = useState<DeQuem>(conta ? deQuem(conta.responsavel, grupo) : 'metade')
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
    void acao(() => salvarContaCasa({ id: conta?.id ?? null, descricao: descricao.trim(), valor: v, primeiro: conta ? null : primeiro, dia: d, euPago: paga === 'eu', deQuem: quem }))
  }

  return (
    <form onSubmit={enviar} className="space-y-3">
      <Erro msg={erro} />
      <label className="block">
        <span className="label">Descrição</span>
        <input className="input" value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: Aluguel" autoFocus={!conta} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="label">Valor por mês (R$)</span>
          <input className="input" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0,00" />
        </label>
        {conta ? (
          <label className="block">
            <span className="label">Dia do vencimento</span>
            <input className="input" type="number" min={1} max={31} value={dia} onChange={(e) => setDia(e.target.value)} />
          </label>
        ) : (
          <label className="block">
            <span className="label">Primeiro vencimento</span>
            <input className="input" type="date" value={primeiro} onChange={(e) => setPrimeiro(e.target.value)} required />
          </label>
        )}
      </div>
      <p className="text-sm text-suave">Se o valor muda todo mês, como a luz, informe uma média. Ao pagar, você coloca o valor certo.</p>
      <Opcoes rotulo="Quem costuma pagar" opcoes={[['eu', 'Eu'], ['outro', outro.nome]]} valor={paga} onMudar={setPaga} />
      <CampoDeQuem grupo={grupo} valor={quem} onMudar={setQuem} total={v} euPago={paga === 'eu'} />
      {conta && <p className="text-sm text-suave">A mudança vale para o que vence de hoje em diante e ainda não foi pago.</p>}
      <div className="flex flex-wrap justify-between gap-2 pt-2">
        {conta ? <button type="button" className="btn-danger" disabled={salvando} onClick={() => confirm(`Encerrar "${conta.descricao}"? Ela deixa de aparecer nos próximos meses.`) && acao(() => encerrarContaCasa(conta.id))}>Encerrar</button> : <span />}
        <button className="btn-primary" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
      </div>
    </form>
  )
}
