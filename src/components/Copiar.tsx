import { useState } from 'react'

/** Botão que copia um texto e confirma. */
export function BotaoCopiar({ texto, children, className = 'btn-ghost' }: { texto: string; children: string; className?: string }) {
  const [estado, setEstado] = useState<'copiado' | 'falhou' | null>(null)
  async function copiar() {
    const ok = await navigator.clipboard.writeText(texto).then(() => true, () => false)
    setEstado(ok ? 'copiado' : 'falhou')
    setTimeout(() => setEstado(null), 2500)
  }
  return <button type="button" className={className} onClick={copiar}><span aria-live="polite">{estado === 'copiado' ? 'Copiado' : estado === 'falhou' ? 'Não deu para copiar' : children}</span></button>
}
