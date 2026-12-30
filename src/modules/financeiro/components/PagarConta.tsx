import { useState } from 'react'
import { Erro } from '../../../components/Erro'
import { Modal } from '../../../components/Modal'
import { dataBR, hoje, moeda } from '../../../lib/format'
import { marcarPago } from '../api'
import type { Lancamento } from '../types'
import { CodigosPagamento } from './CodigosPagamento'

/** Mostra o Pix e o código da conta e, depois de pagar no banco, marca como paga. */
export function PagarConta({ l, onFechar, onPago }: { l: Lancamento; onFechar: () => void; onPago: () => void }) {
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  async function pago() {
    setSalvando(true)
    try {
      await marcarPago(l.id, hoje())
      onPago()
    } catch (e) {
      setErro((e as Error).message)
      setSalvando(false)
    }
  }
  return (
    <Modal titulo={l.descricao} onClose={onFechar}>
      <div className="space-y-4">
        <Erro msg={erro} />
        <p className="text-lg"><strong>{moeda(l.valor)}</strong>, {l.data_vencimento < hoje() ? 'venceu' : 'vence'} em {dataBR(l.data_vencimento)}.</p>
        <CodigosPagamento pix={l.pix} linha={l.codigo_barras} valor={l.valor} />
        <p className="text-sm text-suave">O pagamento é feito no app do seu banco. Confira lá quem recebe antes de confirmar.</p>
        <div className="flex justify-end"><button type="button" className="btn-primary" disabled={salvando} onClick={pago}>{salvando ? 'Salvando…' : 'Já paguei'}</button></div>
      </div>
    </Modal>
  )
}
