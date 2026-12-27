import { useState, type FormEvent, type ReactNode } from 'react'
import { Erro } from '../../../components/Erro'
import { Carregando, Corpo, Topo } from '../../../components/Pagina'
import { useCarregar } from '../api'
import { carregarEmails, enviarTeste, salvarChave, salvarConfig, salvarRemetente, type ConfigEmail, type DadosEmails, type Envio, type Remetente, type TipoEmail } from '../emails'

const SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']
const NOMES: Record<Envio['tipo'], string> = { diario: 'Aviso do dia', semanal: 'Resumo semanal', mensal: 'Resumo mensal', conferir: 'Conferir cartão', lancar: 'Lançar gastos', teste: 'Teste' }
const ANTES = [[7, '7 dias'], [5, '5 dias'], [3, '3 dias'], [2, '2 dias'], [1, 'Na véspera'], [0, 'No dia']] as const

export function Emails() {
  const dados = useCarregar(carregarEmails, [])
  if (dados.erro) return <Corpo><Erro msg={dados.erro} /></Corpo>
  if (!dados.dados) return <Carregando />
  return <Tela dados={dados.dados} onMudou={dados.recarregar} />
}

function Tela({ dados, onMudou }: { dados: DadosEmails; onMudou: () => void }) {
  const { config: inicial, envios, admin, pronto } = dados
  const chaveFinal = admin?.chaveFinal
  const [c, setC] = useState(inicial)
  const [salvo, setSalvo] = useState(inicial)
  const [para, setPara] = useState(inicial.para.join(', '))
  const [r, setR] = useState(admin?.remetente)
  const [chave, setChave] = useState('')
  const [trocando, setTrocando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const pedeChave = admin != null && (!chaveFinal || trocando)
  const remetenteMudou = admin != null && (!admin.salvo || JSON.stringify(r) !== JSON.stringify(admin.remetente))
  const mudou = JSON.stringify(c) !== JSON.stringify(salvo) || (admin?.salvo && remetenteMudou) || para !== salvo.para.join(', ') || (pedeChave && chave.trim() !== '')
  const mudar = <K extends keyof ConfigEmail>(k: K, v: ConfigEmail[K]) => (setC({ ...c, [k]: v }), setAviso(null))
  const mudarR = (novo: Remetente) => (setR(novo), setAviso(null))

  function falta(destinos: string[]): string | null {
    if (r && (!r.nome.trim() || /[<>"]/.test(r.nome))) return 'Informe o nome do remetente, sem os sinais < > ou aspas.'
    if (r && !/^[a-z0-9]([a-z0-9._-]*[a-z0-9])?$/.test(r.usuario)) return 'Antes do @, use só letras sem acento, números, ponto, hífen ou sublinhado.'
    if (r && !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(r.dominio)) return 'Informe o domínio, como wagnergobbi.com.br.'
    if (destinos.length === 0 || destinos.length > 10 || destinos.some((e) => !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(e))) return 'Informe de 1 a 10 e-mails válidos em “Quem recebe”, separados por vírgula.'
    if (c.vencer && c.dias_antes.length === 0) return 'Escolha com quantos dias de antecedência avisar, ou desligue o aviso de contas que vencem.'
    if (!inteiro(c.limite_pct, 1, 100)) return 'A porcentagem do limite vai de 1 a 100.'
    if (!inteiro(c.conferir_dia, 1, 28)) return 'O dia de conferir o cartão vai de 1 a 28.'
    if (!inteiro(c.lancar_dias, 1, 60)) return 'O lembrete de lançar gastos vai de 1 a 60 dias.'
    if (admin && c.ativo && !chaveFinal && !chave.trim()) return 'Para ligar os e-mails, informe a chave do Resend.'
    return null
  }

  async function enviar(e: FormEvent) {
    e.preventDefault()
    const destinos = para.split(/[\s,;]+/).filter(Boolean)
    const problema = falta(destinos)
    setAviso(null)
    if (problema) return setErro(problema)
    setErro(null)
    setOcupado('salvar')
    try {
      const nova = { ...c, para: destinos }
      await salvarConfig(nova)
      if (r && remetenteMudou) {
        const limpo = { ...r, nome: r.nome.trim() }
        await salvarRemetente(limpo)
        setR(limpo)
      }
      if (pedeChave && chave.trim()) await salvarChave(chave)
      setC(nova)
      setSalvo(nova)
      setPara(destinos.join(', '))
      setChave('')
      setTrocando(false)
      setAviso('Configurações salvas.')
      onMudou()
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setOcupado(null)
    }
  }

  async function testar(tipo: TipoEmail) {
    setErro(null)
    setAviso(null)
    setOcupado(tipo)
    try {
      const foi = await enviarTeste(tipo)
      setAviso(foi ? `Teste enviado para ${salvo.para.join(', ')}. Se não chegar em alguns minutos, olhe o spam.` : 'Hoje não há nada para avisar nesse e-mail, então o teste não foi enviado.')
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setOcupado(null)
      onMudou()
    }
  }
  const teste = (tipo: TipoEmail) => (
    <button type="button" className="btn-ghost" disabled={ocupado != null || mudou || !pronto} onClick={() => testar(tipo)}>
      {ocupado === tipo ? 'Enviando…' : 'Enviar teste'}
    </button>
  )
  const numero = (k: 'limite_pct' | 'conferir_dia' | 'lancar_dias', rotulo: string, max: number) => (
    <input aria-label={rotulo} className="input w-20" type="number" min={1} max={max} value={c[k] || ''} onChange={(e) => mudar(k, Number(e.target.value))} />
  )

  return (
    <form onSubmit={enviar} noValidate>
      <Topo
        titulo="E-mails"
        acoes={
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[17px] font-semibold">
            <input type="checkbox" className="size-6 accent-manga" checked={c.ativo} onChange={(e) => mudar('ativo', e.target.checked)} />
            {c.ativo ? 'Envio ligado' : 'Envio desligado'}
          </label>
        }
      />
      <Corpo>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className="space-y-10">
            <Grupo titulo="Aviso do dia" ajuda="Um e-mail só, e apenas quando houver algo novo." acao={teste('diario')}>
              <Opcao rotulo="Contas e faturas que vão vencer" ligada={c.vencer} onMudar={(v) => mudar('vencer', v)}>
                <div className="flex flex-wrap gap-1" role="group" aria-label="Quando avisar">
                  {ANTES.map(([d, l]) => {
                    const sim = c.dias_antes.includes(d)
                    return (
                      <button key={d} type="button" aria-pressed={sim} className={`btn px-3 ${sim ? 'bg-tinta text-white' : 'bg-white hover:bg-claro'}`} onClick={() => mudar('dias_antes', sim ? c.dias_antes.filter((x) => x !== d) : [...c.dias_antes, d].sort((a, b) => b - a))}>{l}</button>
                    )
                  })}
                </div>
              </Opcao>
              <Opcao rotulo="Contas atrasadas" ajuda="No dia seguinte ao vencimento e depois uma vez por semana, até você marcar como paga." ligada={c.atrasadas} onMudar={(v) => mudar('atrasadas', v)} />
              <Opcao rotulo="Entradas que ainda não chegaram" ajuda="Quando passa da data e você não marcou como recebida." ligada={c.receber} onMudar={(v) => mudar('receber', v)} />
              <Opcao rotulo="Fatura do cartão que fechou" ajuda="No dia seguinte ao fechamento, com o valor e o vencimento." ligada={c.fatura_fechou} onMudar={(v) => mudar('fatura_fechou', v)} />
              <Opcao rotulo="Cartão perto do limite" ajuda="Uma vez por mês para cada cartão que tem limite cadastrado." ligada={c.limite} onMudar={(v) => mudar('limite', v)}>
                <div className="flex items-center gap-2">A partir de {numero('limite_pct', 'Porcentagem do limite', 100)} % usado</div>
              </Opcao>
            </Grupo>

            <Grupo titulo="Resumos">
              <Opcao rotulo="Semanal" ajuda="O que vence nos próximos 7 dias e o saldo das contas." ligada={c.semanal} onMudar={(v) => mudar('semanal', v)} acao={teste('semanal')}>
                <select aria-label="Dia da semana" className="input w-auto" value={c.semanal_dia} onChange={(e) => mudar('semanal_dia', Number(e.target.value))}>
                  {SEMANA.map((d, i) => <option key={d} value={i}>{d}</option>)}
                </select>
              </Opcao>
              <Opcao rotulo="Mensal" ajuda="Todo dia 1º, com o mês que terminou comparado ao anterior." ligada={c.mensal} onMudar={(v) => mudar('mensal', v)} acao={teste('mensal')}>
                <label className="flex min-h-11 cursor-pointer items-center gap-2">
                  <input type="checkbox" className="size-5 accent-cobalto" checked={c.mensal_planilha} onChange={(e) => mudar('mensal_planilha', e.target.checked)} />
                  Anexar a planilha do mês
                </label>
                {c.mensal_planilha && !c.detalhes && <p className="text-sm text-suave">Só vai junto com “Mostrar nomes e valores” ligado.</p>}
              </Opcao>
            </Grupo>

            <Grupo titulo="Lembretes">
              <Opcao rotulo="Conferir o cartão de outra pessoa" ajuda="Mostra quantas compras faltam conferir." ligada={c.conferir} onMudar={(v) => mudar('conferir', v)} acao={teste('conferir')}>
                <div className="flex items-center gap-2">Todo dia {numero('conferir_dia', 'Dia do mês', 28)}</div>
              </Opcao>
              <Opcao rotulo="Lançar seus gastos" ligada={c.lancar} onMudar={(v) => mudar('lancar', v)} acao={teste('lancar')}>
                <div className="flex items-center gap-2">A cada {numero('lancar_dias', 'Dias sem lançar', 60)} dias sem lançar</div>
              </Opcao>
            </Grupo>
          </div>

          <div className="space-y-10">
            <section className="space-y-3">
              <h2 className="titulo">Envio</h2>
              {r && (
                <>
                  <label className="block">
                    <span className="label">Nome do remetente</span>
                    <input className="input" value={r.nome} onChange={(e) => mudarR({ ...r, nome: e.target.value })} />
                  </label>
                  <div>
                    <label className="label" htmlFor="usuario">Enviado de</label>
                    <div className="flex items-center gap-2">
                      <input id="usuario" className="input" autoCapitalize="none" autoCorrect="off" value={r.usuario} onChange={(e) => mudarR({ ...r, usuario: e.target.value.toLowerCase().trim() })} />
                      <span>@</span>
                      <input aria-label="Domínio" className="input" autoCapitalize="none" autoCorrect="off" value={r.dominio} onChange={(e) => mudarR({ ...r, dominio: e.target.value.toLowerCase().trim() })} />
                    </div>
                    <p className="mt-1 text-sm text-suave">Antes do @ vale o nome que você quiser. O domínio precisa estar verificado no Resend. O remetente e a chave valem para todos que usam o hub.</p>
                  </div>
                </>
              )}
              <label className="block">
                <span className="label">Quem recebe</span>
                <input className="input" type="text" inputMode="email" autoCapitalize="none" value={para} onChange={(e) => (setPara(e.target.value), setAviso(null))} placeholder="Separe com vírgula" />
              </label>
              <label className="block">
                <span className="label">Horário (de Brasília)</span>
                <select className="input" value={c.hora} onChange={(e) => mudar('hora', Number(e.target.value))}>
                  {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, '0')}h</option>)}
                </select>
              </label>
              <label className="flex cursor-pointer items-start gap-3 rounded bg-nevoa p-4">
                <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-cobalto" checked={c.detalhes} onChange={(e) => mudar('detalhes', e.target.checked)} />
                <span>
                  <span className="block font-semibold">Mostrar nomes e valores no e-mail</span>
                  <span className="block text-sm text-suave">
                    {admin ? 'Desligado, o e-mail diz só quantas contas há.' : 'Quem administra o hub consegue ver o texto dos e-mails enviados. Desligado, o e-mail diz só quantas contas há.'}
                  </span>
                </span>
              </label>
              {admin && (
                <div>
                  <label className="label" htmlFor="chave">Chave do Resend</label>
                  {pedeChave ? (
                    <>
                      <input id="chave" className="input" type="password" autoComplete="off" value={chave} onChange={(e) => (setChave(e.target.value), setAviso(null))} placeholder="re_…" />
                      <p className="mt-1 text-sm text-suave">
                        Crie uma em <a className="font-bold text-cobalto underline" href="https://resend.com/api-keys" target="_blank" rel="noreferrer">resend.com/api-keys</a>, com a permissão “Sending access”. Ela fica cifrada no banco e não aparece mais aqui.
                      </p>
                    </>
                  ) : (
                    <div className="flex items-center justify-between gap-3 rounded bg-nevoa py-1 pl-3 pr-1">
                      <span>Salva, termina em <strong>{chaveFinal}</strong></span>
                      <button type="button" className="btn-ghost" onClick={() => setTrocando(true)}>Trocar</button>
                    </div>
                  )}
                </div>
              )}
            </section>

            {envios.length > 0 && (
              <section>
                <h2 className="titulo mb-3">Últimos envios</h2>
                <div className="divide-y divide-claro border-y border-claro">
                  {envios.map((e) => (
                    <div key={e.id} className="py-2.5">
                      <div className="font-semibold break-words">{e.assunto}</div>
                      <div className="text-sm text-suave">{NOMES[e.tipo]}, {new Date(e.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</div>
                      {e.erro && <div className="text-sm font-semibold text-alerta">Não foi enviado. {e.erro}</div>}
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>

        <div className="sticky bottom-0 mt-8 border-t border-claro bg-white py-3">
          <Erro msg={erro} />
          {aviso && <p role="status" className="mb-3 rounded bg-claro px-3 py-2 font-semibold">{aviso}</p>}
          <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
            {mudou ? <span className="text-suave">Há mudanças não salvas.</span> : !pronto && <span className="text-suave">{admin ? 'Para enviar testes, salve a chave do Resend.' : 'Os e-mails começam a sair quando quem administra o hub salvar a chave de envio.'}</span>}
            <button className="btn-primary" disabled={ocupado != null || !mudou}>{ocupado === 'salvar' ? 'Salvando…' : 'Salvar'}</button>
          </div>
        </div>
      </Corpo>
    </form>
  )
}

const inteiro = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max

function Grupo({ titulo, ajuda, acao, children }: { titulo: string; ajuda?: string; acao?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="titulo">{titulo}</h2>
          {ajuda && <p className="text-suave">{ajuda}</p>}
        </div>
        {acao}
      </div>
      <div className="space-y-1">{children}</div>
    </section>
  )
}

function Opcao({ rotulo, ajuda, ligada, onMudar, acao, children }: { rotulo: string; ajuda?: string; ligada: boolean; onMudar: (v: boolean) => void; acao?: ReactNode; children?: ReactNode }) {
  return (
    <div className="rounded bg-nevoa p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <label className="flex min-w-0 flex-1 basis-60 cursor-pointer items-start gap-3">
          <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-cobalto" checked={ligada} onChange={(e) => onMudar(e.target.checked)} />
          <span>
            <span className="block text-[17px] font-semibold leading-snug">{rotulo}</span>
            {ajuda && <span className="block text-sm text-suave">{ajuda}</span>}
          </span>
        </label>
        {acao}
      </div>
      {ligada && children && <div className="mt-3 pl-8">{children}</div>}
    </div>
  )
}
