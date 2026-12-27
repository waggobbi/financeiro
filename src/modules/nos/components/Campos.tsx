import type { Grupo } from '../../../lib/grupo'
import { moeda } from '../../../lib/format'
import { ehCartao } from '../../financeiro/faturas'
import type { Categoria, Conta } from '../../financeiro/types'
import { parte, type DeQuem } from '../nos'

export function Opcoes<T extends string>({ rotulo, opcoes, valor, onMudar }: { rotulo: string; opcoes: [T, string][]; valor: T; onMudar: (v: T) => void }) {
  return (
    <div>
      <div className="label">{rotulo}</div>
      <div className={`grid gap-2 ${opcoes.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`} role="group" aria-label={rotulo}>
        {opcoes.map(([k, l]) => (
          <button key={k} type="button" aria-pressed={valor === k} onClick={() => onMudar(k)} className={`btn px-2 ${valor === k ? 'bg-tinta text-white' : 'bg-nevoa hover:bg-claro'}`}>
            <span className="truncate">{l}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

/** De quem é o gasto, com o efeito em reais. euPago falso = é o outro que paga. */
export function CampoDeQuem({ grupo, valor, onMudar, total, euPago = true }: { grupo: Grupo; valor: DeQuem; onMudar: (v: DeQuem) => void; total: number; euPago?: boolean }) {
  const { eu, outro } = grupo
  const quemPaga = euPago ? eu : outro
  const quemDeve = euPago ? outro : eu
  const devido = total > 0 ? parte({ valor: total, pago_por: quemPaga.id, responsavel: valor === 'metade' ? null : valor === 'eu' ? eu.id : outro.id }, quemDeve.id) : 0
  return (
    <div>
      <Opcoes rotulo="De quem é o gasto" opcoes={[['metade', 'Meio a meio'], ['eu', 'Só meu'], ['outro', `Só de ${outro.nome}`]]} valor={valor} onMudar={onMudar} />
      {total > 0 && (
        <p className="mt-2 text-sm">
          {devido === 0
            ? `Não muda o acerto. ${euPago ? outro.nome : 'Você'} só vê o gasto.`
            : euPago
              ? <>{outro.nome} fica devendo <strong>{moeda(devido)}</strong> a você, ou esse valor é abatido do que você deve.</>
              : <>Você fica devendo <strong>{moeda(devido)}</strong> a {outro.nome}, ou esse valor é abatido do que recebe.</>}
        </p>
      )}
    </div>
  )
}

/** Conta de onde sai ou entra o dinheiro. O outro não vê. */
export function CampoConta({ rotulo, contas, valor, onMudar }: { rotulo: string; contas: Conta[]; valor: string; onMudar: (id: string) => void }) {
  return (
    <label className="block">
      <span className="label">{rotulo}</span>
      <select className="input" value={valor} onChange={(e) => onMudar(e.target.value)}>
        {contas.filter((c) => !ehCartao(c) && (c.ativo || c.id === valor)).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
        <option value="">Não mexer em nenhuma conta</option>
      </select>
    </label>
  )
}

export function CampoCategoria({ categorias, valor, onMudar }: { categorias: Categoria[]; valor: string; onMudar: (id: string) => void }) {
  return (
    <label className="block">
      <span className="label">Categoria</span>
      <select className="input" value={valor} onChange={(e) => onMudar(e.target.value)}>
        <option value="">Sem categoria</option>
        {categorias.filter((c) => c.tipo === 'saida').map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
      </select>
    </label>
  )
}
