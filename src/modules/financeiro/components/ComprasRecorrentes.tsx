import { useState } from 'react'
import { Erro } from '../../../components/Erro'
import { Modal } from '../../../components/Modal'
import { dataBR, hoje, moeda } from '../../../lib/format'
import { cancelarAssinatura, repartir } from '../cartoes'
import { aCobrar, type Cartao } from '../faturas'
import type { Grupo } from '../../../lib/grupo'
import type { Assinatura, Categoria, Lancamento } from '../types'
import { AssinaturaForm } from './AssinaturaForm'

/** O que se repete todo mês neste cartão, com a opção de mudar ou cancelar. */
export function ComprasRecorrentes({
  cartao,
  assinaturas,
  compras,
  categorias,
  grupo,
  onMudou,
}: {
  cartao: Cartao
  assinaturas: Assinatura[]
  compras: Lancamento[]
  categorias: Categoria[]
  grupo: Grupo | null
  onMudou: () => void
}) {
  const [aberta, setAberta] = useState<Assinatura | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const h = hoje()
  const minha = (a: Assinatura) => repartir(a.valor, a.nos_de_quem ?? (a.dividida ? 'metade' : 'eu')).valor
  const proximaDe = (a: Assinatura) => compras.find((l) => l.assinatura_id === a.id && aCobrar(l, h))
  if (assinaturas.length === 0) return null

  async function cancelar(a: Assinatura, desde: string) {
    try {
      setErro(null)
      await cancelarAssinatura(a.id, desde)
      setAberta(null)
      onMudou()
    } catch (e) {
      setErro((e as Error).message)
    }
  }

  const proxima = aberta && proximaDe(aberta)
  return (
    <section className="order-last">
      <h3 className="titulo mb-2">Compras recorrentes: {moeda(assinaturas.reduce((t, a) => t + minha(a), 0))} por mês</h3>
      <div className="divide-y divide-claro">
        {assinaturas.map((a) => (
          <button key={a.id} className="flex min-h-11 w-full cursor-pointer items-center gap-3 py-1 text-left hover:bg-nevoa" aria-label={`Mudar ou cancelar ${a.descricao}`} onClick={() => (setErro(null), setAberta(a))}>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{a.descricao}</span>
              <span className="block text-sm text-suave">Todo dia {a.dia}{minha(a) !== a.valor && `, sua parte de ${moeda(a.valor)}`}</span>
            </span>
            <span className="font-bold tabular-nums">{moeda(minha(a))}</span>
          </button>
        ))}
      </div>
      {aberta && proxima && (
        <Modal titulo={aberta.descricao} onClose={() => setAberta(null)}>
          <Erro msg={erro} />
          <AssinaturaForm assinatura={aberta} cobranca={proxima} cartao={cartao} categorias={categorias} grupo={grupo} onPronto={() => (setAberta(null), onMudou())} />
          <div className="mt-5 border-t border-claro pt-4">
            <button
              className="btn-danger"
              onClick={() => confirm(`Cancelar ${aberta.descricao}? A cobrança de ${dataBR(proxima.data_compra)} e as seguintes saem das faturas. As anteriores ficam.`) && cancelar(aberta, proxima.data_compra!)}
            >
              Cancelar esta compra recorrente
            </button>
          </div>
        </Modal>
      )}
    </section>
  )
}
