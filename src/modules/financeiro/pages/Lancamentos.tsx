import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { Erro } from '../../../components/Erro'
import { Carregando, Corpo, Numero, SeletorMes, Topo } from '../../../components/Pagina'
import { limitesMes, mesAtual, moeda, nomeMes } from '../../../lib/format'
import { listarLancamentos, useCadastros, useCarregar } from '../api'
import { ListaLancamentos } from '../components/ListaLancamentos'
import { MosaicoCategorias } from '../components/MosaicoCategorias'
import type { Tipo } from '../types'

export function Lancamentos() {
  const [sp, setSp] = useSearchParams()
  const mes = sp.get('mes') ?? mesAtual()
  const [tipo, setTipo] = useState<Tipo | ''>('')
  const [status, setStatus] = useState<'' | 'pendente' | 'pago'>('')
  const [cat, setCat] = useState('')
  const [busca, setBusca] = useState('')
  const cad = useCadastros()
  const { inicio, fim } = limitesMes(mes)
  const lanc = useCarregar(() => listarLancamentos({ de: inicio, ate: fim }), [mes])

  const erro = cad.erro ?? lanc.erro
  if (erro) return <Corpo><Erro msg={erro} /></Corpo>
  if (!cad.dados || !lanc.dados) return <Carregando />
  const { contas, categorias } = cad.dados

  const itens = lanc.dados.filter(
    (l) =>
      l.valor > 0 && // compra toda do outro no meu cartão não é gasto meu
      (!tipo || l.tipo === tipo) &&
      (!status || (status === 'pago') === (l.data_pagamento != null)) &&
      (!cat || l.categoria_id === cat) &&
      (!busca || [l.descricao, ...l.etiquetas].some((t) => t.toLowerCase().includes(busca.toLowerCase()))),
  )
  const ent = itens.filter((l) => l.tipo === 'entrada').reduce((a, l) => a + l.valor, 0)
  const sai = itens.filter((l) => l.tipo === 'saida').reduce((a, l) => a + l.valor, 0)
  const irPara = (m: string) => setSp({ mes: m })

  return (
    <>
      <Topo titulo={nomeMes(mes).split(' ')[0]} acoes={<SeletorMes mes={mes} onMudar={irPara} />}>
        <Numero rotulo="Entradas" valor={moeda(ent)} />
        <Numero rotulo="Saídas" valor={moeda(sai)} />
        <Numero rotulo="Sobra" valor={moeda(ent - sai)} destaque />
      </Topo>
      <Corpo>
        <div className="mb-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <input aria-label="Buscar" className="input" placeholder="Buscar por descrição ou etiqueta" value={busca} onChange={(e) => setBusca(e.target.value)} />
          <select aria-label="Tipo" className="input" value={tipo} onChange={(e) => setTipo(e.target.value as Tipo | '')}>
            <option value="">Entradas e saídas</option>
            <option value="entrada">Só entradas</option>
            <option value="saida">Só saídas</option>
          </select>
          <select aria-label="Situação" className="input" value={status} onChange={(e) => setStatus(e.target.value as '' | 'pendente' | 'pago')}>
            <option value="">Pagos e pendentes</option>
            <option value="pendente">Só pendentes</option>
            <option value="pago">Só pagos</option>
          </select>
          <select aria-label="Categoria" className="input" value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="">Todas as categorias</option>
            {categorias.map((c) => (
              <option key={c.id} value={c.id}>{c.nome} ({c.tipo === 'entrada' ? 'entrada' : 'saída'})</option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-9 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          <div>
            <ListaLancamentos
              itens={itens}
              contas={contas}
              categorias={categorias}
              onMudou={lanc.recarregar}
              vazio={lanc.dados.length > 0 ? 'Nenhum lançamento com esses filtros.' : 'Nenhum lançamento neste mês. Use “Novo lançamento” para começar.'}
            />
          </div>
          {sai > 0 && (
            <section>
              <h2 className="titulo mb-3">Para onde vai o dinheiro</h2>
              <MosaicoCategorias itens={itens} categorias={categorias} />
            </section>
          )}
        </div>
      </Corpo>
    </>
  )
}
