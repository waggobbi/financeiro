import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Erro } from '../../../components/Erro'
import { Icone } from '../../../components/Icone'
import { Modal } from '../../../components/Modal'
import { Carregando, Corpo, Topo } from '../../../components/Pagina'
import { nomeMes } from '../../../lib/format'
import { avisarMudanca, useCarregar } from '../api'
import { RevisarFatura } from '../components/RevisarFatura'
import { ehCartao } from '../faturas'
import { carregarImportar, descartarImportacao, mandarFatura, type Importacao } from '../importar'
import { PedeSenha, prepararFatura } from '../pdf'

const ehPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)

export function Importar() {
  const [sp, setSp] = useSearchParams()
  const { dados, erro: erroCarga, recarregar } = useCarregar(carregarImportar, [])
  const [cartaoId, setCartaoId] = useState(sp.get('cartao') ?? '')
  const [enviando, setEnviando] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<{ texto: string; link: string } | null>(null)
  const [senha, setSenha] = useState<{ nome: string; errada: boolean; responder: (s: string | null) => void } | null>(null)

  const lendo = dados?.importacoes.some((i) => i.estado === 'lendo')
  useEffect(() => {
    if (!lendo) return
    const t = setInterval(recarregar, 3000)
    return () => clearInterval(t)
  }, [lendo, recarregar])

  if (erroCarga && !dados) return <Corpo><Erro msg={erroCarga} /></Corpo>
  if (!dados) return <Carregando />
  const { importacoes, contas, categorias, alterados, grupo, iaPronta } = dados
  const cartoes = contas.filter((c) => ehCartao(c) && c.ativo)
  const aberta = importacoes.find((i) => i.id === sp.get('id') && i.estado === 'pronta')

  /** Abre o arquivo, pedindo a senha quantas vezes precisar. Nulo = a pessoa desistiu deste arquivo. */
  async function abrir(f: File, usada: { senha?: string }): Promise<File[] | null> {
    for (let tentou = false; ; tentou = true) {
      try {
        return await prepararFatura(f, usada.senha)
      } catch (e) {
        if (!(e instanceof PedeSenha)) throw e
        const s = await new Promise<string | null>((responder) => setSenha({ nome: f.name, errada: tentou && e.errada, responder }))
        setSenha(null)
        if (s == null) return null
        usada.senha = s // as faturas do mesmo banco costumam ter a mesma
      }
    }
  }

  async function mandar(arquivos: File[]) {
    setErro(null)
    setAviso(null)
    // cada PDF é uma fatura; prints e fotos juntos são pedaços de uma só
    const fotos = arquivos.filter((f) => !ehPdf(f))
    const faturas = [...arquivos.filter(ehPdf).map((f) => [f]), ...(fotos.length > 0 ? [fotos] : [])]
    const usada = {}
    const falhas: string[] = []
    for (const [n, partes] of faturas.entries()) {
      const nome = partes.length > 1 ? `${partes.length} prints` : partes[0].name
      setEnviando(faturas.length > 1 ? `Enviando ${n + 1} de ${faturas.length}…` : 'Enviando…')
      try {
        const prontas: File[] = []
        for (const f of partes) prontas.push(...((await abrir(f, usada)) ?? []))
        if (prontas.length > 0) await mandarFatura(prontas, nome, faturas.length === 1 ? cartaoId || null : null)
      } catch (e) {
        falhas.push(`${nome}: ${(e as Error).message}`)
      }
    }
    setEnviando(null)
    if (falhas.length > 0) setErro(falhas.join(' '))
    recarregar()
  }

  async function descartar(i: Importacao) {
    if (i.estado === 'pronta' && !confirm(`Descartar a leitura de "${i.arquivo_nome}"? Nenhuma compra dela será lançada.`)) return
    try {
      setErro(null)
      await descartarImportacao(i.id)
      setSp({})
    } catch (e) {
      setErro((e as Error).message)
    }
    recarregar()
  }

  return (
    <>
      <Topo titulo={aberta ? 'Conferir fatura' : 'Importar fatura'} acoes={aberta ? <button className="btn-topo" onClick={() => setSp({})}><Icone nome="anterior" />Todas as faturas</button> : <Link className="btn-topo" to="/financeiro/cartoes">Ver cartões</Link>} />
      <Corpo>
        {aberta ? (
          <>
            <Erro msg={erro} />
            <RevisarFatura
              key={aberta.id}
              imp={aberta}
              contas={contas}
              categorias={categorias}
              alterados={alterados}
              grupo={grupo}
              onContas={recarregar}
              onDescartar={() => void descartar(aberta)}
              onLancada={(n, conta, mes) => {
                setAviso({ texto: `${n === 1 ? '1 compra lançada' : `${n} compras lançadas`} no ${conta.nome}, fatura de ${nomeMes(mes).toLowerCase()}.`, link: `/financeiro/cartoes?cartao=${conta.id}&fatura=${mes}` })
                setSp({})
                avisarMudanca()
                scrollTo(0, 0)
              }}
            />
          </>
        ) : (
          <div className="mx-auto max-w-2xl">
            {aviso && <p role="status" className="mb-5 rounded bg-claro px-4 py-3"><strong>{aviso.texto}</strong> <Link className="font-bold underline" to={aviso.link}>Ver fatura</Link></p>}
            <Erro msg={erro} />
            <p className="max-w-[60ch] text-lg">Mande a fatura de cada cartão. A IA lista as compras, com valor, parcelas e categoria. Você confere, corrige e lança tudo de uma vez.</p>
            {!iaPronta ? (
              <p className="mt-5 rounded bg-manga p-4">A leitura por IA ainda não foi ligada. Quem administra o hub liga em <Link className="font-bold underline" to="/financeiro/iphone">Atalhos do iPhone</Link>.</p>
            ) : (
              <div className="mt-5 flex flex-wrap items-end gap-3">
                {cartoes.length > 0 && (
                  <label className="block min-w-0 flex-1 basis-56">
                    <span className="label">Cartão</span>
                    <select className="input" value={cartoes.some((c) => c.id === cartaoId) ? cartaoId : ''} onChange={(e) => setCartaoId(e.target.value)}>
                      <option value="">Descobrir pela fatura</option>
                      {cartoes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
                    </select>
                  </label>
                )}
                <label className={`btn-primary focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-[#607189] ${enviando ? 'pointer-events-none opacity-50' : ''}`}>
                  <Icone nome="clipe" />{enviando ?? 'Escolher arquivos'}
                  <input type="file" multiple accept="application/pdf,image/*" className="sr-only" disabled={enviando != null} onChange={(e) => {
                    const fs = [...(e.target.files ?? [])]
                    e.target.value = ''
                    if (fs.length > 0) void mandar(fs)
                  }} />
                </label>
              </div>
            )}
            <ul className="mt-4 list-disc space-y-1 pl-5 text-suave">
              <li>PDF do banco ou prints do app. O PDF costuma sair mais certo.</li>
              <li>Pode mandar vários PDFs juntos, um por cartão. Prints mandados juntos contam como uma fatura só.</li>
              <li>O arquivo vai para a API do Claude, da Anthropic, só para a leitura. O hub não guarda uma cópia.</li>
            </ul>

            {importacoes.length > 0 && (
              <section className="mt-9" aria-live="polite">
                <h2 className="titulo mb-3">Faturas para conferir</h2>
                <ul className="space-y-3">
                  {importacoes.map((i) => (
                    <li key={i.id} className="cartao flex flex-wrap items-center gap-3 p-4">
                      <div className="min-w-0 flex-1 basis-52">
                        <h3 className="truncate text-lg font-bold">{contas.find((c) => c.id === i.conta_id)?.nome ?? i.lido.cartao ?? i.arquivo_nome}</h3>
                        <p className="break-words text-sm text-suave">
                          {i.estado === 'lendo' ? 'Lendo as compras. Pode levar até dois minutos, e você pode sair desta tela.'
                            : i.estado === 'falhou' ? <span className="font-semibold text-alerta">{i.erro}</span>
                            : `${i.itens.length} ${i.itens.length === 1 ? 'compra' : 'compras'}${i.fatura ? `, fatura de ${nomeMes(i.fatura.slice(0, 7)).toLowerCase()}` : ''}`}
                        </p>
                      </div>
                      {i.estado === 'pronta' && <button className="btn-primary" onClick={() => (setAviso(null), setSp({ id: i.id }), scrollTo(0, 0))}>Conferir</button>}
                      {i.estado !== 'lendo' && <button className="btn-danger w-11 px-0" title="Descartar" aria-label={`Descartar ${i.arquivo_nome}`} onClick={() => descartar(i)}><Icone nome="lixeira" /></button>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </Corpo>
      {senha && <PedirSenha key={`${senha.nome}${senha.errada}`} {...senha} />}
    </>
  )
}

function PedirSenha({ nome, errada, responder }: { nome: string; errada: boolean; responder: (s: string | null) => void }) {
  const [valor, setValor] = useState('')
  return (
    <Modal titulo="Este PDF tem senha" onClose={() => responder(null)}>
      <form className="space-y-3" onSubmit={(e: FormEvent) => (e.preventDefault(), valor && responder(valor))}>
        <Erro msg={errada ? 'Senha errada. Tente de novo.' : null} />
        <p className="break-words"><strong>{nome}</strong>. Nos bancos, a senha costuma ser o começo do CPF. O arquivo é aberto aqui no aparelho, e a senha não é enviada nem guardada.</p>
        <label className="block">
          <span className="label">Senha do PDF</span>
          <input className="input" type="password" autoComplete="off" autoFocus value={valor} onChange={(e) => setValor(e.target.value)} />
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-ghost" onClick={() => responder(null)}>Pular este arquivo</button>
          <button className="btn-primary" disabled={!valor}>Abrir</button>
        </div>
      </form>
    </Modal>
  )
}
