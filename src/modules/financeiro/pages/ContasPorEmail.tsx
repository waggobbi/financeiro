import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { BotaoCopiar } from '../../../components/Copiar'
import { Erro } from '../../../components/Erro'
import { Carregando, Corpo, Topo } from '../../../components/Pagina'
import { useCarregar } from '../api'
import { carregarCaixa, criarCaixa, ligarRecebimento, salvarSenhas } from '../recebidos'

export function ContasPorEmail() {
  const { dados, erro, recarregar } = useCarregar(carregarCaixa, [])
  const [falha, setFalha] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  if (erro) return <Corpo><Erro msg={erro} /></Corpo>
  if (!dados) return <Carregando />
  const { caixa, dominio, admin } = dados
  const endereco = caixa && dominio ? `${caixa.endereco}@${dominio}` : null

  async function acao(f: () => Promise<unknown>) {
    setFalha(null)
    setOcupado(true)
    try {
      await f()
    } catch (e) {
      setFalha((e as Error).message)
    }
    setOcupado(false)
    recarregar()
  }

  return (
    <>
      <Topo titulo="Contas por e-mail" acoes={<Link className="btn-topo" to="/financeiro/conferir">Para conferir</Link>} />
      <Corpo>
        <div className="mx-auto max-w-2xl space-y-9">
          <p className="text-lg">Mande as contas de luz, água e internet para o seu endereço do hub. A IA lê o tipo da conta, o valor e o vencimento, e o hub guarda o código de barras e o Pix para você pagar.</p>
          <Erro msg={falha} />

          <section className="space-y-3">
            <h2 className="titulo">Seu endereço</h2>
            {!dominio ? (
              <p className="rounded bg-manga p-4">{admin ? 'Ligue primeiro o recebimento, no fim desta página.' : 'O recebimento ainda não foi ligado. Quem administra o hub faz isso nesta tela.'}</p>
            ) : endereco ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 rounded bg-nevoa p-4">
                  <strong className="min-w-0 break-all text-lg">{endereco}</strong>
                  <BotaoCopiar texto={endereco} className="btn-escuro">Copiar</BotaoCopiar>
                </div>
                <ul className="list-disc space-y-1 pl-5">
                  <li>Cadastre este endereço no site de cada empresa, na opção de fatura por e-mail.</li>
                  <li>Se a empresa não mandar por e-mail, encaminhe você mesmo a conta em PDF ou foto.</li>
                  <li>Só passe este endereço para quem manda conta. Cada pessoa do hub tem o seu.</li>
                </ul>
                <button type="button" className="btn-ghost" disabled={ocupado} onClick={() => confirm('Trocar o endereço? O atual para de funcionar na hora, e você terá que mudar o cadastro em cada empresa.') && acao(criarCaixa)}>Trocar endereço</button>
              </>
            ) : (
              <button type="button" className="btn-primary" disabled={ocupado} onClick={() => acao(criarCaixa)}>Criar meu endereço</button>
            )}
          </section>

          {caixa && <Senhas senhas={caixa.senhas} ocupado={ocupado} acao={acao} />}

          <section className="space-y-2">
            <h2 className="titulo">Cuidado com conta falsa</h2>
            <p>Nada é pago pelo hub. O aviso aparece quando o remetente é novo ou não pôde ser confirmado. Antes de pagar, veja no app do banco se quem recebe é a empresa certa.</p>
          </section>

          {admin && <Receber receber={admin.receber} ocupado={ocupado} acao={acao} />}
        </div>
      </Corpo>
    </>
  )
}

type Acao = { ocupado: boolean; acao: (f: () => Promise<unknown>) => Promise<void> }

function Senhas({ senhas, ocupado, acao }: { senhas: string[] } & Acao) {
  const [nova, setNova] = useState('')
  const limpa = nova.trim()
  return (
    <section className="space-y-3">
      <div>
        <h2 className="titulo">Senhas dos PDFs</h2>
        <p className="text-suave">Algumas empresas protegem a conta. Na Neoenergia, costuma ser o começo do CPF do titular (5 ou 6 números). O hub tenta cada senha guardada aqui, e só você as vê.</p>
      </div>
      {senhas.map((s, i) => (
        <div key={s} className="flex items-center justify-between gap-3 rounded bg-nevoa py-1 pl-4 pr-1">
          <span>Senha {i + 1}, termina em <strong>{s.slice(-2)}</strong></span>
          <button type="button" className="btn-danger" disabled={ocupado} onClick={() => acao(() => salvarSenhas(senhas.filter((x) => x !== s)))}>Apagar</button>
        </div>
      ))}
      {senhas.length < 5 && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e: FormEvent) => (e.preventDefault(), limpa && !senhas.includes(limpa) && acao(async () => (await salvarSenhas([...senhas, limpa]), setNova(''))))}>
          <label className="block flex-1 basis-48">
            <span className="label">Nova senha</span>
            <input className="input" type="password" autoComplete="off" maxLength={20} value={nova} onChange={(e) => setNova(e.target.value)} />
          </label>
          <button className="btn-primary" disabled={ocupado || !limpa}>Guardar</button>
        </form>
      )}
    </section>
  )
}

function Receber({ receber, ocupado, acao }: { receber: { dominio: string; chave_final: string } | null } & Acao) {
  const [trocando, setTrocando] = useState(false)
  const [dominio, setDominio] = useState(receber?.dominio ?? '')
  const [chave, setChave] = useState('')
  if (receber && !trocando)
    return (
      <section className="space-y-3">
        <h2 className="titulo">Recebimento</h2>
        <div className="flex items-center justify-between gap-3 rounded bg-nevoa py-1 pl-4 pr-1">
          <span className="min-w-0 break-words">Ligado em <strong>{receber.dominio}</strong>, chave que termina em <strong>{receber.chave_final}</strong></span>
          <button type="button" className="btn-ghost" onClick={() => setTrocando(true)}>Trocar</button>
        </div>
      </section>
    )
  return (
    <form className="space-y-3" onSubmit={(e: FormEvent) => (e.preventDefault(), acao(async () => (await ligarRecebimento(dominio.trim().toLowerCase(), chave.trim()), setChave(''), setTrocando(false))))}>
      <div>
        <h2 className="titulo">Ligar o recebimento</h2>
        <p className="text-suave">Vale para todos que usam o hub. É feito uma vez, por quem administra.</p>
      </div>
      <label className="block">
        <span className="label">Domínio que recebe</span>
        <input className="input" autoCapitalize="none" autoCorrect="off" value={dominio} onChange={(e) => setDominio(e.target.value)} placeholder="contas.wagnergobbi.com.br" required />
        <span className="mt-1 block text-sm text-suave">Um domínio com o recebimento ligado no <a className="font-bold text-cobalto underline" href="https://resend.com/domains" target="_blank" rel="noreferrer">Resend</a>, ou o que termina em resend.app, que vem pronto na conta.</span>
      </label>
      <label className="block">
        <span className="label">Chave do Resend para receber</span>
        <input className="input" type="password" autoComplete="off" value={chave} onChange={(e) => setChave(e.target.value)} placeholder="re_…" required />
        <span className="mt-1 block text-sm text-suave">Crie outra em <a className="font-bold text-cobalto underline" href="https://resend.com/api-keys" target="_blank" rel="noreferrer">resend.com/api-keys</a>, com a permissão “Full access”: a chave de envio não consegue ler o que chega. Ela fica cifrada no banco e não aparece mais aqui.</span>
      </label>
      <button className="btn-primary" disabled={ocupado || !dominio.trim() || !chave.trim()}>{ocupado ? 'Ligando…' : 'Ligar'}</button>
    </form>
  )
}
