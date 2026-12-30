import { useEffect, useState } from 'react'
import { lerPix, linhaComEspacos } from '../../../../supabase/functions/gastos/codigos.ts'
import { BotaoCopiar } from '../../../components/Copiar'
import { moeda } from '../../../lib/format'

/** O que serve para pagar uma conta: o QR code do Pix, o copia e cola e o código de barras. */
export function CodigosPagamento({ pix, linha, valor }: { pix: string | null; linha: string | null; valor: number | null }) {
  const [qr, setQr] = useState<string | null>(null)
  useEffect(() => {
    if (!pix) return
    let vivo = true
    void import('uqr').then(({ renderSVG }) => vivo && setQr(`data:image/svg+xml,${encodeURIComponent(renderSVG(pix, { border: 2 }))}`))
    return () => {
      vivo = false
    }
  }, [pix])
  if (!pix && !linha) return null
  const p = pix ? lerPix(pix) : null
  return (
    <div className="space-y-3 rounded bg-nevoa p-4">
      {pix && (
        <div className="flex flex-wrap items-center gap-4">
          {qr && <img src={qr} alt="QR code do Pix" className="size-44 shrink-0 rounded bg-white" />}
          <div className="min-w-0 flex-1 basis-44 space-y-2">
            <p className="font-bold">Pix</p>
            {p?.recebedor && <p className="break-words text-sm">Quem recebe: <strong>{p.recebedor}</strong></p>}
            {p?.valor != null && valor != null && Math.abs(p.valor - valor) >= 0.01 && <p className="text-sm font-semibold text-alerta">O Pix é de {moeda(p.valor)}, diferente do valor da conta.</p>}
            <BotaoCopiar texto={pix} className="btn-escuro">Copiar Pix</BotaoCopiar>
          </div>
        </div>
      )}
      {linha && (
        <div className={`space-y-2 ${pix ? 'border-t border-ceu pt-3' : ''}`}>
          <p className="font-bold">Código de barras</p>
          <p className="break-words text-sm tabular-nums">{linhaComEspacos(linha)}</p>
          <BotaoCopiar texto={linha} className={pix ? 'btn-ghost' : 'btn-escuro'}>Copiar código</BotaoCopiar>
        </div>
      )}
    </div>
  )
}
