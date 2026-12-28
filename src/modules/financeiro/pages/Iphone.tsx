import { useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Erro } from '../../../components/Erro'
import { Carregando, Corpo, Topo } from '../../../components/Pagina'
import { useCarregar } from '../api'
import { cancelarAtalho, carregarAtalhos, criarAtalho, enderecoDaFuncao, salvarChaveIA, salvarLimiteIA } from '../recebidos'

const quando = (d: string) => new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

export function Iphone() {
  const { dados, erro, recarregar } = useCarregar(carregarAtalhos, [])
  const [nova, setNova] = useState<string | null>(null)
  const [nome, setNome] = useState('Meu iPhone')
  const [falha, setFalha] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  if (erro) return <Corpo><Erro msg={erro} /></Corpo>
  if (!dados) return <Carregando />
  const { atalhos, uso, admin } = dados

  async function acao(f: () => Promise<void>) {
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
  const chave = nova ?? 'crie a chave no passo 1'

  return (
    <>
      <Topo titulo="Atalhos do iPhone" acoes={<Link className="btn-topo" to="/financeiro/conferir">Para conferir</Link>} />
      <Corpo>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div className="space-y-9">
            <p className="max-w-[62ch] text-lg">Abra esta página no iPhone e siga os passos. Leva uns dez minutos, uma vez só. Cada pessoa faz no próprio iPhone, com o próprio login. Os nomes dos botões podem mudar um pouco conforme a versão do iOS.</p>

            <Passo titulo="1. Crie a sua chave">
              <p>Ela diz ao hub de quem é o gasto. Só serve para mandar gastos: com ela ninguém vê nada seu.</p>
              <Erro msg={falha} />
              {nova ? (
                <div className="space-y-3 rounded bg-claro p-4">
                  <Copiar rotulo="Endereço" valor={enderecoDaFuncao} />
                  <Copiar rotulo="Chave" valor={nova} />
                  <p className="text-sm">A chave só aparece agora. Monte os três atalhos antes de sair desta página, ou crie outra depois.</p>
                </div>
              ) : (
                <form className="flex flex-wrap items-end gap-2" onSubmit={(e: FormEvent) => (e.preventDefault(), acao(async () => setNova(await criarAtalho(nome))))}>
                  <label className="block flex-1 basis-48">
                    <span className="label">Nome do aparelho</span>
                    <input className="input" value={nome} maxLength={40} onChange={(e) => setNome(e.target.value)} required />
                  </label>
                  <button className="btn-primary" disabled={ocupado || !nome.trim()}>Criar chave</button>
                </form>
              )}
            </Passo>

            <Passo titulo="2. Botão Compartilhar para prints e comprovantes" ajuda="Vale para o app do banco, prints, fotos de nota e PDF.">
              <ol className="list-decimal space-y-2 pl-5">
                <li>No app <B>Atalhos</B>, toque em <B>+</B> e dê o nome <B>Lançar no WM•OS</B>.</li>
                <li>Puxe para baixo o painel do Buscar, toque em <B>ⓘ</B>, ligue <B>Mostrar ao Compartilhar</B> e toque em <B>✓</B>. Aparece o bloco Receber: nele, deixe só <B>Imagens</B> e <B>PDFs</B>.</li>
                <li>Em <B>Buscar</B>, adicione <B>Obter Conteúdo de URL</B>. Cole o endereço e toque na setinha <B>⌄</B> ao lado dele.</li>
                <li>Em <B>Método</B>, escolha <B>POST</B>. Em <B>Cabeçalhos</B>, adicione um:
                  <Campos linhas={[['chave', chave]]} />
                </li>
                <li>Em <B>Pedir Corpo</B>, escolha <B>Arquivo</B>. Na linha de baixo, toque em <B>Escolher Variável</B> e depois em <B>Entrada do Atalho</B>, o texto azul entre os blocos.</li>
                <li>Adicione <B>Mostrar Notificação</B>, apague o texto que vier e escolha <B>Conteúdo do URL</B> na barra acima do teclado. Saia pela seta <B>{'<'}</B> para salvar.</li>
              </ol>
              <p>Para usar: Compartilhar, depois <B>Lançar no WM•OS</B>. Na primeira vez, o iPhone pergunta se o atalho pode enviar dados para o endereço do hub. Escolha <B>Permitir Sempre</B>.</p>
            </Passo>

            <Passo titulo="3. Apple Pay avisa sozinho" ajuda="Funciona nos pagamentos por aproximação. Compras pela internet, Pix e boleto vão pelo passo 2.">
              <ol className="list-decimal space-y-2 pl-5">
                <li>Crie outro atalho, com o nome <B>Apple Pay no WM•OS</B>. Toque no botão <B>Automação</B>, abaixo do Buscar, depois em <B>Carteira</B>, e escolha a opção de quando um cartão for aproximado.</li>
                <li>Adicione <B>Obter Conteúdo de URL</B> com o mesmo endereço, <B>POST</B> e o mesmo cabeçalho <B>chave</B> do passo 2.</li>
                <li>Em <B>Pedir Corpo</B>, escolha <B>Formulário</B> e adicione três campos do tipo Texto. Em cada um, toque em <B>Texto</B>, em <B>Selecionar Variável</B> e em <B>Transação</B>. Depois toque na palavra Transação, já na linha, para escolher a parte:
                  <Campos linhas={[['valor', 'Transação: Valor'], ['loja', 'Transação: Comerciante'], ['cartao', 'Transação: Cartão']]} />
                </li>
                <li>Termine com <B>Mostrar Notificação</B> e o <B>Conteúdo do URL</B>.</li>
                <li>Em <B>ⓘ</B>, <B>Privacidade</B>, permita a execução com o iPhone bloqueado.</li>
              </ol>
              <p>Antes do iOS 27, a automação fica na aba <B>Automação</B> do app: toque em <B>+</B>, em <B>Carteira</B> ou <B>Transação</B>, e escolha <B>Executar Imediatamente</B>. No lugar de Transação, a variável se chama <B>Entrada do Atalho</B>.</p>
              <p>O iPhone às vezes não avisa, ou avisa sem o valor. Também avisa quando o pagamento é recusado: nesse caso, descarte o gasto. Teste com uma compra pequena e, nas primeiras semanas, compare com a fatura.</p>
            </Passo>

            <Passo titulo="4. Gasto rápido por texto ou voz" ajuda="Para dinheiro vivo ou quando não há comprovante.">
              <ol className="list-decimal space-y-2 pl-5">
                <li>Crie outro atalho com o nome <B>Gasto rápido</B> e adicione a ação <B>Solicitar Entrada</B>, do tipo Texto, com a pergunta “O que você gastou?”.</li>
                <li>Adicione <B>Obter Conteúdo de URL</B> com o mesmo endereço, <B>POST</B> e o cabeçalho <B>chave</B>. Em <B>Pedir Corpo</B>, escolha <B>Formulário</B>, com um campo do tipo Texto:
                  <Campos linhas={[['texto', 'o resultado de Solicitar Entrada']]} />
                </li>
                <li>Termine com <B>Mostrar Notificação</B> e o <B>Conteúdo do URL</B>.</li>
              </ol>
              <p>Dá para pôr o atalho na Tela de Início ou dizer “E aí Siri, Gasto rápido”. O hub entende frases como “mercado 82,50 dividido”, “tênis 300 em 3x” e “almoço 45 no Nubank ontem”.</p>
            </Passo>

            <Passo titulo="Já montou em outro iPhone?">
              <p>Duplique o atalho, apague a chave na cópia e compartilhe a cópia. No outro iPhone, cole a chave criada com o login de quem vai usar. Com a chave antiga, os gastos cairiam na lista da pessoa errada.</p>
            </Passo>
          </div>

          <div className="space-y-9">
            <section className="space-y-3">
              <h2 className="titulo">Chaves em uso</h2>
              {atalhos.length === 0 && <p className="text-suave">Nenhuma ainda.</p>}
              {atalhos.map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-3 rounded bg-nevoa py-2 pl-4 pr-2">
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{a.nome}</div>
                    <div className="text-sm text-suave">{a.usado_em ? `Último gasto em ${quando(a.usado_em)}` : 'Ainda não mandou gastos'}</div>
                  </div>
                  <button type="button" className="btn-danger" disabled={ocupado} onClick={() => confirm(`Cancelar a chave "${a.nome}"? Os atalhos que usam ela param de funcionar.`) && acao(async () => (await cancelarAtalho(a.id), setNova(null)))}>Cancelar</button>
                </div>
              ))}
              <p className="text-sm text-suave">Trocou ou perdeu o iPhone? Cancele a chave dele.</p>
            </section>

            <section className="space-y-3">
              <h2 className="titulo">Leitura por IA</h2>
              <p>Prints e comprovantes são lidos pela API do Claude, da Anthropic. Ela recebe o arquivo e os nomes das suas contas e categorias, para sugerir a certa. Apple Pay e texto não usam IA.</p>
              <div className="rounded bg-nevoa p-4">
                <div className="font-semibold">{uso.pronta ? `${uso.leituras} de ${uso.limite} leituras neste mês` : 'Ainda não ligada'}</div>
                <div className="text-sm text-suave">
                  {uso.pronta ? `Custo até agora: US$ ${uso.custo.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}, somando quem usa o hub.` : admin ? 'Sem ela, os comprovantes chegam do mesmo jeito, mas você preenche à mão.' : 'Quem administra o hub precisa salvar a chave da API.'}
                </div>
              </div>
              {admin && <ConfigIA chaveFinal={admin.chave_final} limite={admin.limite_mes} onMudou={recarregar} />}
            </section>
          </div>
        </div>
      </Corpo>
    </>
  )
}

function ConfigIA({ chaveFinal, limite, onMudou }: { chaveFinal: string | null; limite: number; onMudou: () => void }) {
  const [chave, setChave] = useState('')
  const [trocando, setTrocando] = useState(false)
  const [max, setMax] = useState(String(limite))
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const pede = !chaveFinal || trocando
  const mudou = max !== String(limite) || (pede && chave.trim() !== '')

  async function salvar(e: FormEvent) {
    e.preventDefault()
    const n = Number(max)
    setAviso(null)
    if (!Number.isInteger(n) || n < 0 || n > 5000 || max.trim() === '') return setErro('O limite vai de 0 a 5000 leituras.')
    setErro(null)
    setSalvando(true)
    try {
      if (n !== limite) await salvarLimiteIA(n)
      if (pede && chave.trim()) {
        await salvarChaveIA(chave)
        setChave('')
        setTrocando(false)
        setAviso('Chave salva e testada. A leitura está ligada.')
      } else setAviso('Limite salvo.')
    } catch (e) {
      setErro((e as Error).message)
    }
    setSalvando(false)
    onMudou()
  }

  return (
    <form className="space-y-3" onSubmit={salvar} noValidate>
      <Erro msg={erro} />
      {aviso && <p role="status" className="rounded bg-claro px-3 py-2 font-semibold">{aviso}</p>}
      <div>
        <label className="label" htmlFor="chave-ia">Chave da API do Claude</label>
        {pede ? (
          <>
            <input id="chave-ia" className="input" type="password" autoComplete="off" value={chave} onChange={(e) => setChave(e.target.value)} placeholder="sk-ant-…" />
            <p className="mt-1 text-sm text-suave">
              Crie em <a className="font-bold text-cobalto underline" href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">platform.claude.com</a> e compre créditos em Billing (mínimo de US$ 5). Deixe a recarga automática desligada: assim o gasto nunca passa do que você comprou. A chave fica cifrada no banco e não aparece mais aqui.
            </p>
          </>
        ) : (
          <div className="flex items-center justify-between gap-3 rounded bg-nevoa py-1 pl-3 pr-1">
            <span>Salva, termina em <strong>{chaveFinal}</strong></span>
            <button type="button" className="btn-ghost" onClick={() => setTrocando(true)}>Trocar</button>
          </div>
        )}
      </div>
      <label className="block">
        <span className="label">Limite de leituras por mês, para o hub todo</span>
        <input className="input" type="number" inputMode="numeric" min={0} max={5000} value={max} onChange={(e) => setMax(e.target.value)} />
      </label>
      <button className="btn-primary" disabled={salvando || !mudou}>{salvando ? 'Salvando…' : 'Salvar'}</button>
    </form>
  )
}

const B = ({ children }: { children: ReactNode }) => <strong className="font-semibold">{children}</strong>

function Passo({ titulo, ajuda, children }: { titulo: string; ajuda?: string; children: ReactNode }) {
  return (
    <section className="max-w-[62ch] space-y-3">
      <div>
        <h2 className="titulo">{titulo}</h2>
        {ajuda && <p className="text-suave">{ajuda}</p>}
      </div>
      {children}
    </section>
  )
}

/** Nome do campo no formulário do atalho e o que vai nele. */
function Campos({ linhas }: { linhas: [string, string][] }) {
  return (
    <dl className="mt-2 divide-y divide-claro rounded bg-white px-3">
      {linhas.map(([campo, valor]) => (
        <div key={campo} className="flex gap-3 py-2">
          <dt className="w-20 shrink-0 font-bold">{campo}</dt>
          <dd className="min-w-0 break-all">{valor}</dd>
        </div>
      ))}
    </dl>
  )
}

function Copiar({ rotulo, valor }: { rotulo: string; valor: string }) {
  const [copiado, setCopiado] = useState(false)
  return (
    <div>
      <div className="label">{rotulo}</div>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 break-all rounded bg-white px-3 py-2 text-sm select-all">{valor}</code>
        <button type="button" className="btn-escuro" onClick={() => navigator.clipboard.writeText(valor).then(() => setCopiado(true), () => setCopiado(false))}>{copiado ? 'Copiado' : 'Copiar'}</button>
      </div>
    </div>
  )
}
