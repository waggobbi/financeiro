import { Erro } from '../../../components/Erro'
import { Modal } from '../../../components/Modal'
import { avisarMudanca, useCadastros } from '../api'
import { LancamentoForm } from './LancamentoForm'

/** Aberto pelo botão do cabeçalho, de qualquer tela do módulo. */
export function NovoLancamento({ onFechar }: { onFechar: () => void }) {
  const cad = useCadastros()
  return (
    <Modal titulo="Novo lançamento" onClose={onFechar}>
      <Erro msg={cad.erro} />
      {cad.dados && (
        <LancamentoForm contas={cad.dados.contas} categorias={cad.dados.categorias} onSalvo={() => (onFechar(), avisarMudanca())} />
      )}
    </Modal>
  )
}
