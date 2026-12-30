import type { HubModule } from '../registry'
import { BlocoFinanceiro } from './components/BlocoFinanceiro'
import { NovoLancamento } from './components/NovoLancamento'
import { APagar } from './pages/APagar'
import { Cartoes } from './pages/Cartoes'
import { Cofrinhos } from './pages/Cofrinhos'
import { Conferir } from './pages/Conferir'
import { Contas } from './pages/Contas'
import { ContasPorEmail } from './pages/ContasPorEmail'
import { Emails } from './pages/Emails'
import { Etiquetas } from './pages/Etiquetas'
import { Importar } from './pages/Importar'
import { Iphone } from './pages/Iphone'
import { Lancamentos } from './pages/Lancamentos'
import { Parcelamentos } from './pages/Parcelamentos'
import { ResumoFinanceiro } from './pages/Resumo'

export const financeiro: HubModule = {
  id: 'financeiro',
  nome: 'Financeiro',
  path: '/financeiro',
  menu: [
    { to: '/financeiro', label: 'Resumo' },
    { to: '/financeiro/conferir', label: 'Para conferir' },
    { to: '/financeiro/lancamentos', label: 'Lançamentos' },
    { to: '/financeiro/cartoes', label: 'Cartões' },
    { to: '/financeiro/cofrinho', label: 'Cofrinho' },
    { to: '/financeiro/a-pagar', label: 'A pagar' },
    { to: '/financeiro/parcelamentos', label: 'Parcelamentos' },
    { to: '/financeiro/etiquetas', label: 'Etiquetas' },
    { to: '/financeiro/contas', label: 'Contas' },
    { to: '/financeiro/emails', label: 'E-mails' },
  ],
  acao: { label: 'Novo lançamento', Componente: NovoLancamento },
  Bloco: BlocoFinanceiro,
  rotas: [
    { path: 'financeiro', element: <ResumoFinanceiro /> },
    { path: 'financeiro/conferir', element: <Conferir /> },
    { path: 'financeiro/contas-por-email', element: <ContasPorEmail /> },
    { path: 'financeiro/iphone', element: <Iphone /> },
    { path: 'financeiro/lancamentos', element: <Lancamentos /> },
    { path: 'financeiro/cartoes', element: <Cartoes /> },
    { path: 'financeiro/importar', element: <Importar /> },
    { path: 'financeiro/cofrinho', element: <Cofrinhos /> },
    { path: 'financeiro/a-pagar', element: <APagar /> },
    { path: 'financeiro/parcelamentos', element: <Parcelamentos /> },
    { path: 'financeiro/etiquetas', element: <Etiquetas /> },
    { path: 'financeiro/contas', element: <Contas /> },
    { path: 'financeiro/emails', element: <Emails /> },
  ],
}
