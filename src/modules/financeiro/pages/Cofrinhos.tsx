import { useState } from 'react'
import { Erro } from '../../../components/Erro'
import { Icone } from '../../../components/Icone'
import { Modal } from '../../../components/Modal'
import { Carregando, Corpo, Numero, Topo } from '../../../components/Pagina'
import { dataBR, mesAtual, moeda, nomeMes } from '../../../lib/format'
import { useCadastros } from '../api'
import { guardadoNoMes } from '../cofrinho'
import { excluirCofrinho, excluirMov, useCofrinhos, type CofrinhoCalculado } from '../cofrinhoApi'
import { CofrinhoForm, MovCofrinhoForm } from '../components/CofrinhoForms'
import type { MovCofrinho } from '../types'

type Aberto =
  | { tela: 'novo' }
  | { tela: 'editar'; cofrinho: CofrinhoCalculado }
  | { tela: 'mov'; tipo: MovCofrinho['tipo']; cofrinho?: CofrinhoCalculado; mov?: MovCofrinho }
  | null

const TITULO: Record<MovCofrinho['tipo'], string> = {
  inicial: 'Já estava guardado',
  guardar: 'Guardar dinheiro',
  resgatar: 'Resgatar dinheiro',
  acerto: 'Acertar com o banco',
}
const NOME: Record<MovCofrinho['tipo'], string> = { inicial: 'Já estava lá', guardar: 'Guardou', resgatar: 'Resgatou', acerto: 'Saldo no banco' }

export function Cofrinhos() {
  const cad = useCadastros()
  const cofre = useCofrinhos()
  const [aberto, setAberto] = useState<Aberto>(null)
  const [erro, setErro] = useState<string | null>(null)

  if (cad.erro || cofre.erro) return <Corpo><Erro msg={cad.erro ?? cofre.erro} /></Corpo>
  if (!cad.dados || !cofre.dados) return <Carregando />
  const { contas } = cad.dados
  const { cofrinhos, movs, taxas, falhou } = cofre.dados
  const nomes = Object.fromEntries(contas.map((c) => [c.id, c.nome]))
  const mes = nomeMes(mesAtual()).split(' ')[0].toLowerCase()
  const somar = (campo: 'liquido' | 'rendimento') => cofrinhos.reduce((a, c) => a + c[campo], 0)
  const pronto = () => (setAberto(null), cofre.recarregar())

  async function excluir(f: () => Promise<void>, pergunta: string) {
    if (!confirm(pergunta)) return
    try {
      setErro(null)
      await f()
    } catch (e) {
      setErro((e as Error).message)
    }
    pronto()
  }

  return (
    <>
      <Topo
        titulo="Cofrinho"
        acoes={
          cofrinhos.length > 0 && (
            <>
              <button className="btn-topo" onClick={() => setAberto({ tela: 'mov', tipo: 'guardar' })}>Guardar</button>
              <button className="btn-topo" onClick={() => setAberto({ tela: 'mov', tipo: 'resgatar' })}>Resgatar</button>
            </>
          )
        }
      >
        {cofrinhos.length > 0 && (
          <>
            <Numero rotulo={`Guardado em ${mes}`} valor={moeda(guardadoNoMes(movs, mesAtual()))} />
            <Numero rotulo="Já rendeu" valor={moeda(somar('rendimento'))} />
            <Numero rotulo="Total guardado" valor={moeda(somar('liquido'))} destaque />
          </>
        )}
      </Topo>
      <Corpo>
        <Erro msg={erro} />
        {falhou && (
          <p role="status" className="mb-5 rounded bg-rosa p-4">
            Não consegui buscar o CDI no Banco Central agora.{' '}
            {taxas.length > 0 ? `O rendimento está calculado até ${dataBR(taxas.at(-1)!.data)}.` : 'Os valores aparecem sem o rendimento.'} Tente abrir a página de novo mais tarde.
          </p>
        )}
        {cofrinhos.length === 0 ? (
          <div className="vazio">
            <p className="mb-4">Cadastre seu cofrinho para registrar o que você guarda e acompanhar quanto rende.</p>
            <button className="btn-primary" onClick={() => setAberto({ tela: 'novo' })}>Adicionar cofrinho</button>
          </div>
        ) : (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-9 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
            <div className="space-y-10">
              {cofrinhos.map((c) => (
                <section key={c.id} aria-label={c.nome}>
                  <div className="rounded bg-claro p-5">
                    <h2 className="text-[17px] font-semibold">{c.nome}</h2>
                    <div className="text-[44px] font-extrabold leading-tight tracking-[-0.03em]">{moeda(c.liquido)}</div>
                    <p>
                      Rende {c.pct_cdi.toLocaleString('pt-BR')}% do CDI. Já rendeu <strong>{moeda(c.rendimento)}</strong>, já descontados os impostos.
                    </p>
                    {c.bruto > c.liquido && <p className="text-sm text-suave">Se resgatar tudo hoje, os impostos são {moeda(c.bruto - c.liquido)}. O valor acima já está sem eles.</p>}
                    <div className="mt-4 flex flex-wrap gap-2">
                      <button className="btn bg-white hover:bg-ceu" onClick={() => setAberto({ tela: 'mov', tipo: 'acerto', cofrinho: c })}>Acertar com o banco</button>
                      <button className="btn hover:bg-ceu" onClick={() => setAberto({ tela: 'editar', cofrinho: c })}>Editar</button>
                    </div>
                  </div>
                  <h3 className="mb-2 mt-6 text-[17px] font-bold">Movimentos</h3>
                  {c.movs.length === 0 ? (
                    <div className="vazio">Nada guardado ainda. Use “Guardar” quando mandar dinheiro para lá.</div>
                  ) : (
                    <div className="divide-y divide-claro border-y border-claro">
                      {c.movs.map((m) => (
                        <div key={m.id} className="flex items-center gap-2 py-1">
                          <button
                            className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
                            aria-label={`Editar: ${NOME[m.tipo]} ${moeda(m.valor)} em ${dataBR(m.data)}`}
                            onClick={() => setAberto({ tela: 'mov', tipo: m.tipo, cofrinho: c, mov: m })}
                          >
                            <span className="min-w-0 flex-1">
                              <span className="block text-[17px] font-semibold">{NOME[m.tipo]}</span>
                              <span className="block truncate text-sm text-suave">{[dataBR(m.data), m.conta_id && nomes[m.conta_id], m.observacao].filter(Boolean).join(', ')}</span>
                            </span>
                            <span className={`text-[17px] font-bold tabular-nums ${m.tipo === 'acerto' ? 'text-suave' : ''}`}>{m.tipo === 'resgatar' && '−'}{moeda(m.valor)}</span>
                          </button>
                          <button
                            className="btn-danger w-11 shrink-0 px-0"
                            title="Excluir"
                            aria-label={`Excluir: ${NOME[m.tipo]} ${moeda(m.valor)} em ${dataBR(m.data)}`}
                            onClick={() => excluir(() => excluirMov(m.id), `Excluir “${NOME[m.tipo]} ${moeda(m.valor)}”?${m.conta_id ? ' O saldo da conta volta ao que era.' : ''}`)}
                          >
                            <Icone nome="lixeira" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              ))}
              <button className="btn-ghost" onClick={() => setAberto({ tela: 'novo' })}>Adicionar outro cofrinho</button>
            </div>
            <section>
              <h2 className="titulo mb-3">Como o valor é calculado</h2>
              <div className="space-y-3">
                <p>
                  O hub usa o CDI de cada dia útil publicado pelo Banco Central
                  {taxas.length > 0 && !falhou && <>. O último é de {dataBR(taxas.at(-1)!.data)}</>}. É uma estimativa: o banco pode mostrar alguns centavos de diferença.
                </p>
                <p>O imposto de renda é só sobre o que rendeu e diminui com o tempo de cada depósito:</p>
                <dl className="divide-y divide-claro border-y border-claro">
                  {[['Até 180 dias', '22,5%'], ['De 181 a 360 dias', '20%'], ['De 361 a 720 dias', '17,5%'], ['Mais de 720 dias', '15%']].map(([prazo, ir]) => (
                    <div key={prazo} className="flex justify-between gap-3 py-2"><dt>{prazo}</dt><dd className="font-bold tabular-nums">{ir}</dd></div>
                  ))}
                </dl>
                <p>Resgatar antes de 30 dias também paga IOF sobre o rendimento, que começa alto e vai a zero. Nos resgates, o hub usa os depósitos mais antigos primeiro.</p>
              </div>
            </section>
          </div>
        )}
      </Corpo>

      {(aberto?.tela === 'novo' || aberto?.tela === 'editar') && (
        <Modal titulo={aberto.tela === 'novo' ? 'Novo cofrinho' : 'Editar cofrinho'} onClose={() => setAberto(null)}>
          <CofrinhoForm
            inicial={aberto.tela === 'editar' ? aberto.cofrinho : undefined}
            onPronto={pronto}
            onExcluir={
              aberto.tela === 'editar'
                ? () => void excluir(() => excluirCofrinho(aberto.cofrinho.id), 'Excluir este cofrinho e todos os movimentos dele? O que você guardou volta a contar no saldo das contas.')
                : undefined
            }
          />
        </Modal>
      )}
      {aberto?.tela === 'mov' && (
        <Modal titulo={TITULO[aberto.tipo]} onClose={() => setAberto(null)}>
          <MovCofrinhoForm tipo={aberto.tipo} cofrinhos={cofrinhos} cofrinhoId={aberto.cofrinho?.id} inicial={aberto.mov} taxas={taxas} contas={contas} onPronto={pronto} />
        </Modal>
      )}
    </>
  )
}
