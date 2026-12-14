import { Link } from 'react-router'
import { emBreve, modulos } from '../modules/registry'
import { ResumoFinanceiro } from '../modules/financeiro/pages/Resumo'

export function Home() {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {modulos.map((m) => (
          <Link key={m.id} to={m.path} className="card block transition hover:border-indigo-300 hover:shadow">
            <div className="text-3xl">{m.icone}</div>
            <div className="mt-2 font-semibold">{m.nome}</div>
            <div className="text-sm text-slate-500">{m.descricao}</div>
          </Link>
        ))}
        {emBreve.map((m) => (
          <div key={m.id} className="card opacity-60">
            <div className="text-3xl">{m.icone}</div>
            <div className="mt-2 font-semibold">{m.nome} <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-normal">em breve</span></div>
            <div className="text-sm text-slate-500">{m.descricao}</div>
          </div>
        ))}
      </div>
      <ResumoFinanceiro compacto />
    </div>
  )
}
