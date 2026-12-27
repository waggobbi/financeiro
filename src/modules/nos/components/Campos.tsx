import type { Grupo } from '../../../lib/grupo'
import { metade, moeda } from '../../../lib/format'
import { ehCartao } from '../../financeiro/faturas'
import type { Categoria, Conta, DeQuem } from '../../financeiro/types'
import { parte, type NosDoCartao } from '../nos'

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
export function CampoDeQuem({ grupo, valor, onMudar, total, euPago = true, noCartao = false }: { grupo: Grupo; valor: DeQuem; onMudar: (v: DeQuem) => void; total: number; euPago?: boolean; noCartao?: boolean }) {
  const { eu, outro } = grupo
  const quemPaga = euPago ? eu : outro
  const quemDeve = euPago ? outro : eu
  const ladoDevedor = euPago ? 'outro' : 'eu'
  // no cartão, o centavo que sobra na metade fica com quem não é dono, como sempre foi
  const devido = noCartao ? (valor === 'metade' ? metade(total) : valor === ladoDevedor ? total : 0) : total > 0 ? parte({ valor: total, pago_por: quemPaga.id, responsavel: valor === 'metade' ? null : valor === 'eu' ? eu.id : outro.id }, quemDeve.id) : 0
  return (
    <div>
      <Opcoes rotulo={noCartao ? 'De quem é a compra' : 'De quem é o gasto'} opcoes={[['metade', noCartao ? 'Metade' : 'Meio a meio'], ['eu', noCartao ? 'Só minha' : 'Só meu'], ['outro', `Só de ${outro.nome}`]]} valor={valor} onMudar={onMudar} />
      {total > 0 && (
        <p className="mt-2 text-sm">
          {devido === 0
            ? `Não muda o acerto. ${euPago ? outro.nome : 'Você'} só vê ${noCartao ? 'a compra' : 'o gasto'}.`
            : euPago
              ? <>{outro.nome} fica devendo <strong>{moeda(devido)}</strong> a você, ou esse valor é abatido do que você deve.</>
              : <>Você fica devendo <strong>{moeda(devido)}</strong> a {outro.nome}, ou esse valor é abatido do que recebe.</>}
        </p>
      )}
    </div>
  )
}

/** Compra em cartão dos dois. Nulo = só eu vejo, o que só vale no cartão que é meu ou no que já existia antes de ligar. */
export function CampoCompartilhar({ nos, valor, onMudar, total, jaExiste }: { nos: NosDoCartao; valor: DeQuem | null; onMudar: (v: DeQuem | null) => void; total: number; jaExiste: boolean }) {
  const { grupo, cartao } = nos
  const meu = cartao.dono === grupo.eu.id
  const sempre = meu ? cartao.aberto : !jaExiste
  return (
    <div className="space-y-3 rounded bg-nevoa p-3">
      {!sempre && (
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" className="h-5 w-5 accent-cobalto" checked={valor != null} onChange={(e) => onMudar(e.target.checked ? 'metade' : null)} />
          Compartilhada com {grupo.outro.nome}
        </label>
      )}
      {valor != null && (
        <>
          <CampoDeQuem grupo={grupo} valor={valor} onMudar={onMudar} total={total > 0 ? total : 0} euPago={meu} noCartao />
          <p className="text-sm text-suave">Informe o valor cheio. {grupo.outro.nome} vê a descrição, a data e o valor. Categoria, observação, etiquetas e comprovantes são só seus.</p>
        </>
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
