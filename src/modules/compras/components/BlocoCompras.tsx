import { Link } from 'react-router'
import { Erro } from '../../../components/Erro'
import { IconeModulo } from '../../../components/IconeModulo'
import { useCompras } from '../api'

/** As compras na página Início: quantos itens faltam em cada lista. */
export function BlocoCompras() {
  const { dados, erro } = useCompras(null)
  const faltam = dados?.abertos.filter((i) => i.estado === 'comprar') ?? []
  return (
    <section className="cartao flex flex-col p-5 sm:p-6">
      <h2 className="flex items-center gap-3.5 text-2xl font-extrabold tracking-tight"><IconeModulo id="compras" />Compras</h2>
      <Erro msg={erro} />
      {dados && (
        <>
          <p className="mt-3 font-semibold">Falta comprar</p>
          <p className="text-[44px] font-extrabold leading-tight tracking-[-0.03em]">{faltam.length === 1 ? '1 item' : `${faltam.length} itens`}</p>
          {dados.listas.map((l) => (
            <Link key={l.id} to={`/compras?lista=${l.id}`} className="flex min-h-11 items-center justify-between gap-3 hover:underline">
              <strong className="min-w-0 truncate">{l.nome}</strong>
              <span className="font-bold tabular-nums">{faltam.filter((i) => i.lista_id === l.id).length}</span>
            </Link>
          ))}
          {dados.listas.length === 0 && <p>Crie uma lista para o mercado, a farmácia ou a casa.</p>}
        </>
      )}
      <div className="mt-auto pt-5"><Link className="btn-escuro" to="/compras">Abrir as listas</Link></div>
    </section>
  )
}
