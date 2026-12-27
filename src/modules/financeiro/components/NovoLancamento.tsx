import { useState } from 'react'
import { Erro } from '../../../components/Erro'
import { Modal } from '../../../components/Modal'
import { avisarMudanca, useCadastros } from '../api'
import { LancamentoForm } from './LancamentoForm'
import { TransferenciaForm } from './TransferenciaForm'

/** Aberto pelo botão do cabeçalho, de qualquer tela do módulo. */
export function NovoLancamento({ onFechar }: { onFechar: () => void }) {
  const cad = useCadastros()
  const [transferir, setTransferir] = useState(false)
  const pronto = () => (onFechar(), avisarMudanca())
  return (
    <Modal titulo={transferir ? 'Transferir entre contas' : 'Novo lançamento'} onClose={onFechar}>
      <Erro msg={cad.erro} />
      {cad.dados && (
        <>
          <div className="mb-3 grid grid-cols-2 gap-2" role="group" aria-label="O que lançar">
            {([[false, 'Entrada ou saída'], [true, 'Transferência']] as [boolean, string][]).map(([t, l]) => (
              <button key={l} type="button" aria-pressed={transferir === t} onClick={() => setTransferir(t)} className={`btn px-2 ${transferir === t ? 'bg-tinta text-white' : 'bg-nevoa hover:bg-claro'}`}>{l}</button>
            ))}
          </div>
          {transferir ? (
            <TransferenciaForm contas={cad.dados.contas} onPronto={pronto} />
          ) : (
            <LancamentoForm contas={cad.dados.contas} categorias={cad.dados.categorias} onSalvo={pronto} />
          )}
        </>
      )}
    </Modal>
  )
}
