import { useState, type FormEvent } from 'react'
import { aceitarConvite, apagarConvite, convidar, listarConvites } from '../lib/grupo'
import { avisarMudanca, useCarregar } from '../modules/financeiro/api'
import { Erro } from './Erro'

/** Convite para ligar a conta à de outra pessoa. Nada é compartilhado antes de os dois aceitarem. */
export function LigarContas() {
  const convites = useCarregar(listarConvites, [])
  const [email, setEmail] = useState('')
  const [nome, setNome] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  async function acao(f: () => Promise<void>) {
    setErro(null)
    setSalvando(true)
    try {
      await f()
      avisarMudanca() // recarrega o grupo e os convites em qualquer tela aberta
    } catch (e) {
      setErro((e as Error).message)
    }
    setSalvando(false)
  }

  if (convites.erro) return <Erro msg={convites.erro} />
  if (!convites.dados) return null
  const recebidos = convites.dados.filter((c) => !c.meu)
  const enviado = convites.dados.find((c) => c.meu)

  const meuNome = (
    <label className="block">
      <span className="label">Seu nome, como a outra pessoa vai ver</span>
      <input className="input" value={nome} maxLength={40} onChange={(e) => setNome(e.target.value)} required />
    </label>
  )

  if (recebidos.length > 0) {
    const c = recebidos[0]
    return (
      <form className="max-w-lg space-y-4 rounded bg-claro p-5" onSubmit={(e: FormEvent) => (e.preventDefault(), acao(() => aceitarConvite(c.id, nome)))}>
        <h2 className="titulo">{c.de_nome} quer compartilhar com você</h2>
        <p>Se você aceitar, os dois passam a ver só o que cada um marcar como compartilhado. Seus lançamentos, contas e saldos continuam só seus.</p>
        <Erro msg={erro} />
        {meuNome}
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" disabled={salvando}>Aceitar</button>
          <button type="button" className="btn-danger" disabled={salvando} onClick={() => acao(() => apagarConvite(c.id))}>Recusar</button>
        </div>
      </form>
    )
  }

  if (enviado)
    return (
      <div className="max-w-lg space-y-4 rounded bg-claro p-5">
        <h2 className="titulo">Convite esperando resposta</h2>
        <p>Peça para a pessoa entrar no hub com <strong className="break-all">{enviado.para_email}</strong> e abrir esta mesma página. O convite aparece aqui, ele não vai por e-mail.</p>
        <Erro msg={erro} />
        <button className="btn-danger" disabled={salvando} onClick={() => acao(() => apagarConvite(enviado.id))}>Cancelar convite</button>
      </div>
    )

  return (
    <form className="max-w-lg space-y-4 rounded bg-claro p-5" onSubmit={(e: FormEvent) => (e.preventDefault(), acao(() => convidar(email, nome)))}>
      <h2 className="titulo">Compartilhar com outra pessoa</h2>
      <p>Convide quem já tem acesso ao hub. Nada é compartilhado até a pessoa aceitar, e depois ela vê só o que você marcar.</p>
      <Erro msg={erro} />
      <label className="block">
        <span className="label">E-mail com que a pessoa entra no hub</span>
        <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </label>
      {meuNome}
      <button className="btn-primary" disabled={salvando}>Convidar</button>
    </form>
  )
}
