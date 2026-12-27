import { Erro } from '../../../components/Erro'
import { LigarContas } from '../../../components/LigarContas'
import { Modal } from '../../../components/Modal'
import { useGrupo } from '../../../lib/grupo'
import { avisarMudanca, useCadastros } from '../../financeiro/api'
import { GastoForm } from './GastoForm'

/** Aberto pelo botão do cabeçalho. */
export function NovoGasto({ onFechar }: { onFechar: () => void }) {
  const cad = useCadastros()
  const g = useGrupo()
  return (
    <Modal titulo="Novo gasto dos dois" onClose={onFechar}>
      <Erro msg={cad.erro ?? g.erro} />
      {cad.dados && g.dados && (g.dados.grupo ? (
        <GastoForm grupo={g.dados.grupo} {...cad.dados} onPronto={() => (onFechar(), avisarMudanca())} />
      ) : <LigarContas />)}
    </Modal>
  )
}
