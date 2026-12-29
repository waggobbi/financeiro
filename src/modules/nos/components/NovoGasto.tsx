import { useState } from 'react'
import { Erro } from '../../../components/Erro'
import { LigarContas } from '../../../components/LigarContas'
import { Modal } from '../../../components/Modal'
import { useGrupo } from '../../../lib/grupo'
import { avisarMudanca, useCadastros } from '../../financeiro/api'
import { Opcoes } from './Campos'
import { ContaCasaForm } from './ContaCasaForm'
import { GastoForm } from './GastoForm'

/** Aberto pelo botão do cabeçalho. */
export function NovoGasto({ onFechar }: { onFechar: () => void }) {
  const cad = useCadastros()
  const g = useGrupo()
  const [tipo, setTipo] = useState<'uma' | 'repete'>('uma')
  const pronto = () => (onFechar(), avisarMudanca())
  return (
    <Modal titulo="Novo gasto dos dois" onClose={onFechar}>
      <Erro msg={cad.erro ?? g.erro} />
      {cad.dados && g.dados && (g.dados.grupo ? (
        <div className="space-y-4">
          <Opcoes rotulo="Tipo" opcoes={[['uma', 'Uma vez'], ['repete', 'Conta que se repete']]} valor={tipo} onMudar={setTipo} />
          {tipo === 'uma' ? <GastoForm grupo={g.dados.grupo} {...cad.dados} onPronto={pronto} /> : <ContaCasaForm grupo={g.dados.grupo} onPronto={pronto} />}
        </div>
      ) : <LigarContas />)}
    </Modal>
  )
}
