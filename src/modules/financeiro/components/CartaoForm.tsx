import { useState, type FormEvent } from 'react'
import { Erro } from '../../../components/Erro'
import { dataBR, hoje, parseValor } from '../../../lib/format'
import { faturaDaCompra, fechamentoNormal, vencimentoDa, type Cartao } from '../faturas'
import type { Conta } from '../types'

const diaValido = (s: string) => /^\d{1,2}$/.test(s) && Number(s) >= 1 && Number(s) <= 31

export function CartaoForm({
  inicial,
  onSalvar,
  onExcluir,
}: {
  inicial: Partial<Conta>
  onSalvar: (c: Partial<Conta>) => Promise<void>
  onExcluir?: () => void
}) {
  const [nome, setNome] = useState(inicial.nome ?? '')
  const [limite, setLimite] = useState(inicial.limite != null ? String(inicial.limite).replace('.', ',') : '')
  const [fecha, setFecha] = useState(String(inicial.dia_fechamento ?? ''))
  const [vence, setVence] = useState(String(inicial.dia_vencimento ?? ''))
  const [cor, setCor] = useState(inicial.cor ?? '#7c3aed')
  const [ativo, setAtivo] = useState(inicial.ativo ?? true)
  const [terceiro, setTerceiro] = useState(inicial.de_terceiro ?? false)
  const [divida, setDivida] = useState(inicial.de_terceiro && inicial.saldo_inicial ? (-inicial.saldo_inicial).toFixed(2).replace('.', ',') : '')
  // cartão dos dois: o tipo não muda, e no cartão do outro só o dono mexe nos dias e no limite
  const doNos = inicial.nos_cartao_id != null
  const soVejo = doNos && terceiro
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  const diasOk = diaValido(fecha) && diaValido(vence)
  let exemplo: string | null = null
  if (diasOk) {
    const c = { dia_fechamento: Number(fecha), dia_vencimento: Number(vence) } as Cartao
    const mes = faturaDaCompra(c, hoje(), [])
    exemplo = `Uma compra feita hoje entra na fatura que fecha em ${dataBR(fechamentoNormal(c, mes))} e vence em ${dataBR(vencimentoDa(c, mes))}.`
  }

  async function enviar(e: FormEvent) {
    e.preventDefault()
    const lim = !terceiro && limite.trim() ? parseValor(limite) : null
    const devia = terceiro && divida.trim() ? parseValor(divida) : 0
    if (!nome.trim()) return setErro('Informe o nome do cartão.')
    if (!diasOk) return setErro('Informe os dias de fechamento e vencimento, de 1 a 31.')
    if (lim != null && !(lim >= 0)) return setErro('Limite inválido.')
    if (!(devia >= 0)) return setErro('Informe quanto você já devia, ou deixe em branco.')
    setErro(null)
    setSalvando(true)
    try {
      await onSalvar({
        id: inicial.id,
        nome: nome.trim(),
        tipo: 'cartao_credito',
        cor,
        ativo,
        limite: soVejo ? inicial.limite : lim,
        dia_fechamento: Number(fecha),
        dia_vencimento: Number(vence),
        de_terceiro: terceiro,
        ...(terceiro || inicial.de_terceiro ? { saldo_inicial: devia ? -devia : 0 } : {}),
      })
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setSalvando(false)
    }
  }

  return (
    <form onSubmit={enviar} className="space-y-3">
      <Erro msg={erro} />
      <label className="block">
        <span className="label">Nome do cartão</span>
        <input className="input" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Nubank" autoFocus={!inicial.id} />
      </label>
      {!doNos && (
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" className="h-5 w-5 accent-cobalto" checked={terceiro} onChange={(e) => setTerceiro(e.target.checked)} />
          É de outra pessoa, e eu pago a ela
        </label>
      )}
      {soVejo && <p className="text-sm text-suave">Este cartão é compartilhado com você. Fechamento, vencimento e limite acompanham o do dono.</p>}
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="label">Dia do fechamento</span>
          <input className="input" inputMode="numeric" maxLength={2} value={fecha} disabled={soVejo} onChange={(e) => setFecha(e.target.value)} placeholder="Ex.: 25" />
        </label>
        <label className="block">
          <span className="label">Dia do vencimento</span>
          <input className="input" inputMode="numeric" maxLength={2} value={vence} disabled={soVejo} onChange={(e) => setVence(e.target.value)} placeholder="Ex.: 5" />
        </label>
      </div>
      <p className="rounded bg-nevoa p-3 text-sm">
        {exemplo ?? 'Compras feitas até o dia do fechamento, inclusive, entram na fatura.'}
        {exemplo && ' Se no seu banco a compra do próprio dia do fechamento já vai para a próxima, informe o dia anterior.'}
      </p>
      {soVejo ? null : terceiro ? (
        <label className="block">
          <span className="label">Quanto você já devia antes (R$), opcional</span>
          <input className="input" inputMode="decimal" value={divida} onChange={(e) => setDivida(e.target.value)} placeholder="0,00" />
          <span className="mt-1 block text-sm text-suave">Só o que não vai ser lançado compra por compra. Os pagamentos abatem isto primeiro.</span>
        </label>
      ) : (
        <label className="block">
          <span className="label">Limite (R$), opcional</span>
          <input className="input" inputMode="decimal" value={limite} onChange={(e) => setLimite(e.target.value)} placeholder="0,00" />
        </label>
      )}
      <div className="flex items-center gap-4">
        <label className="flex min-h-11 items-center gap-2">
          Cor <input type="color" value={cor} onChange={(e) => setCor(e.target.value)} />
        </label>
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" className="h-5 w-5 accent-cobalto" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} /> Em uso
        </label>
      </div>
      <div className="flex justify-between pt-2">
        {onExcluir ? <button type="button" className="btn-danger" onClick={onExcluir}>Excluir</button> : <span />}
        <button className="btn-primary" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
      </div>
    </form>
  )
}
