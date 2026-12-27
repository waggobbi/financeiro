import type { HubModule } from '../registry'
import { NovoLancamento } from './components/NovoLancamento'
import { APagar } from './pages/APagar'
import { Contas } from './pages/Contas'
import { Lancamentos } from './pages/Lancamentos'
import { Parcelamentos } from './pages/Parcelamentos'
import { ResumoFinanceiro } from './pages/Resumo'

export const financeiro: HubModule = {
  id: 'financeiro',
  nome: 'Financeiro',
  path: '/financeiro',
  menu: [
    { to: '/financeiro', label: 'Resumo' },
    { to: '/financeiro/lancamentos', label: 'Lançamentos' },
    { to: '/financeiro/a-pagar', label: 'A pagar' },
    { to: '/financeiro/parcelamentos', label: 'Parcelamentos' },
    { to: '/financeiro/contas', label: 'Contas' },
  ],
  acao: { label: 'Novo lançamento', Componente: NovoLancamento },
  rotas: [
    { path: 'financeiro', element: <ResumoFinanceiro /> },
    { path: 'financeiro/lancamentos', element: <Lancamentos /> },
    { path: 'financeiro/a-pagar', element: <APagar /> },
    { path: 'financeiro/parcelamentos', element: <Parcelamentos /> },
    { path: 'financeiro/contas', element: <Contas /> },
  ],
}
