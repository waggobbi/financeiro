import type { HubModule } from '../registry'
import { BlocoCompras } from './components/BlocoCompras'
import { Compras } from './pages/Compras'

export const compras: HubModule = {
  id: 'compras',
  nome: 'Compras',
  path: '/compras',
  menu: [{ to: '/compras', label: 'Listas' }],
  Bloco: BlocoCompras,
  rotas: [{ path: 'compras', element: <Compras /> }],
}
