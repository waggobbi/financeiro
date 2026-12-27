import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { Erro } from '../../../components/Erro'
import { Modal } from '../../../components/Modal'
import { Carregando, Corpo, Numero, Topo } from '../../../components/Pagina'
import { moeda } from '../../../lib/format'
import { useCadastros, useCarregar } from '../api'
import { ListaLancamentos } from '../components/ListaLancamentos'
import { MosaicoCategorias } from '../components/MosaicoCategorias'
import { comoEmUso, limparNome, listarEtiquetados, trocarEtiqueta } from '../etiquetas'
import type { Lancamento } from '../types'

const somar = (ls: Lancamento[], tipo: Lancamento['tipo']) => ls.filter((l) => l.tipo === tipo).reduce((a, l) => a + l.valor, 0)

/** Quanto foi gasto em cada etiqueta, somando todos os meses. */
export function Etiquetas() {
  const [sp, setSp] = useSearchParams()
  const cad = useCadastros()
  const dados = useCarregar(listarEtiquetados, [])
  const [renomeando, setRenomeando] = useState(false)

  const erro = cad.erro ?? dados.erro
  if (erro) return <Corpo><Erro msg={erro} /></Corpo>
  if (!cad.dados || !dados.dados) return <Carregando />
  const { contas, categorias } = cad.dados

  const grupos = new Map<string, Lancamento[]>()
  for (const l of dados.dados) for (const t of l.etiquetas) grupos.set(t, [...(grupos.get(t) ?? []), l])
  const nomes = [...grupos.keys()].sort((a, b) => a.localeCompare(b, 'pt-BR'))
  const atual = grupos.has(sp.get('nome') ?? '') ? sp.get('nome')! : nomes[0]
  const itens = atual ? grupos.get(atual)! : []
  const gasto = somar(itens, 'saida')
  const entrou = somar(itens, 'entrada')
  const falta = somar(itens.filter((l) => !l.data_pagamento), 'saida')

  return (
    <>
      <Topo titulo="Etiquetas">
        {atual && (
          <>
            {falta > 0 && <Numero rotulo="Ainda a pagar" valor={moeda(falta)} />}
            {entrou > 0 && <Numero rotulo="Entradas" valor={moeda(entrou)} />}
            <Numero rotulo={`Gasto em ${atual}`} valor={moeda(gasto)} destaque />
          </>
        )}
      </Topo>
      <Corpo>
        {!atual ? (
          <div className="vazio">Nenhuma etiqueta ainda. Ao lançar um gasto, escreva uma etiqueta, como “Viagem 2027”, para somar tudo dela aqui.</div>
        ) : (
          <>
            <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-4">
              {nomes.map((n) => (
                <button key={n} aria-pressed={n === atual} onClick={() => setSp({ nome: n })} className={`cursor-pointer rounded p-5 text-left transition ${n === atual ? 'bg-tinta text-white' : 'bg-claro hover:bg-ceu'}`}>
                  <span className="block text-[17px] font-bold break-words">{n}</span>
                  <span className="mt-3 block text-[25px] font-extrabold leading-none tracking-tight">{moeda(somar(grupos.get(n)!, 'saida'))}</span>
                  <span className="mt-1.5 block">{grupos.get(n)!.length === 1 ? '1 lançamento' : `${grupos.get(n)!.length} lançamentos`}</span>
                </button>
              ))}
            </div>
            <div className="mb-3 mt-9 flex flex-wrap items-center justify-between gap-3">
              <h2 className="titulo min-w-0 break-words">{atual}</h2>
              <button className="btn-ghost" onClick={() => setRenomeando(true)}>Renomear ou apagar</button>
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-9 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
              <div><ListaLancamentos itens={itens} contas={contas} categorias={categorias} onMudou={dados.recarregar} /></div>
              {gasto > 0 && (
                <section>
                  <h2 className="titulo mb-3">Por categoria</h2>
                  <MosaicoCategorias itens={itens} categorias={categorias} />
                </section>
              )}
            </div>
          </>
        )}
      </Corpo>
      {renomeando && atual && (
        <Modal titulo="Editar etiqueta" onClose={() => setRenomeando(false)}>
          <RenomearForm nome={atual} outras={nomes.filter((n) => n !== atual)} onPronto={(n) => (setRenomeando(false), setSp(n ? { nome: n } : {}), dados.recarregar())} />
        </Modal>
      )}
    </>
  )
}

function RenomearForm({ nome, outras, onPronto }: { nome: string; outras: string[]; onPronto: (nome: string | null) => void }) {
  const [novo, setNovo] = useState(nome)
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const para = comoEmUso(limparNome(novo), outras)

  async function trocar(p: string | null) {
    setErro(null)
    setSalvando(true)
    try {
      if (p !== nome) await trocarEtiqueta(nome, p)
      onPronto(p)
    } catch (e) {
      setErro((e as Error).message)
      setSalvando(false)
    }
  }
  function enviar(e: FormEvent) {
    e.preventDefault()
    if (!para) return setErro('Informe o nome.')
    void trocar(para)
  }
  return (
    <form onSubmit={enviar} className="space-y-3">
      <Erro msg={erro} />
      <label className="block">
        <span className="label">Nome</span>
        <input className="input" maxLength={40} value={novo} onChange={(e) => setNovo(e.target.value)} autoFocus />
      </label>
      {outras.includes(para) && <p className="rounded bg-manga px-3 py-2 text-sm font-semibold">“{para}” já existe. As duas vão virar uma só.</p>}
      <div className="flex justify-between pt-2">
        <button type="button" className="btn-danger" disabled={salvando} onClick={() => confirm(`Apagar a etiqueta "${nome}"? Os lançamentos continuam.`) && void trocar(null)}>Apagar etiqueta</button>
        <button className="btn-primary" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
      </div>
    </form>
  )
}
