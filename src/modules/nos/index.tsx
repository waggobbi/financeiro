import type { HubModule } from '../registry'
import { BlocoNos } from './components/BlocoNos'
import { NovoGasto } from './components/NovoGasto'
import { ContasCasa } from './pages/ContasCasa'
import { Nos } from './pages/Nos'

export const nos: HubModule = {
  id: 'nos',
  nome: 'Nós',
  path: '/nos',
  menu: [
    { to: '/nos', label: 'Gastos e acerto' },
    { to: '/nos/contas', label: 'Contas da casa' },
  ],
  acao: { label: 'Novo gasto', Componente: NovoGasto },
  Bloco: BlocoNos,
  rotas: [
    { path: 'nos', element: <Nos /> },
    { path: 'nos/contas', element: <ContasCasa /> },
  ],
}
