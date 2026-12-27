import { Icone } from '../../../components/Icone'
import type { Lancamento } from '../types'

/** Etiquetas e comprovantes de um lançamento, na linha de detalhes das listas. */
export function Marcas({ l }: { l: Lancamento }) {
  return (
    <>
      {l.etiquetas.map((t) => <span key={t} className="rounded-[3px] bg-rosa px-1.5 font-semibold text-tinta">{t}</span>)}
      {l.anexos > 0 && (
        <span className="flex items-center gap-0.5">
          <Icone nome="clipe" tamanho={14} />{l.anexos === 1 ? 'comprovante' : `${l.anexos} comprovantes`}
        </span>
      )}
    </>
  )
}
