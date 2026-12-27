import { Link } from 'react-router'
import { Icone } from '../../../components/Icone'
import { useCarregar } from '../api'
import { contarRecebidos } from '../recebidos'

/** Lembra dos gastos que chegaram do iPhone. Não aparece quando não há nenhum. */
export function AvisoConferir({ className = '' }: { className?: string }) {
  const n = useCarregar(contarRecebidos, []).dados ?? 0
  if (n === 0) return null
  return (
    <Link to="/financeiro/conferir" className={`flex min-h-11 items-center justify-between gap-3 rounded bg-manga px-4 py-2 font-bold hover:brightness-95 ${className}`}>
      {n === 1 ? '1 gasto para conferir' : `${n} gastos para conferir`}<Icone nome="proximo" />
    </Link>
  )
}
