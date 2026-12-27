import { useState } from 'react'
import { Erro } from '../../../components/Erro'
import { Icone } from '../../../components/Icone'
import type { Comprovante, useComprovantes } from '../comprovantes'

export function CampoComprovantes({ c }: { c: ReturnType<typeof useComprovantes> }) {
  const [erro, setErro] = useState<string | null>(null)

  async function abrir(x: Comprovante) {
    // a aba abre já no clique; depois de esperar a resposta, o navegador bloquearia
    const aba = window.open('', '_blank')
    try {
      setErro(null)
      const url = await c.endereco(x)
      if (aba) aba.location.href = url
      else window.location.href = url
    } catch (e) {
      aba?.close()
      setErro((e as Error).message)
    }
  }
  async function apagar(x: Comprovante) {
    if (!confirm(`Apagar o comprovante "${x.nome}"?`)) return
    try {
      setErro(null)
      await c.apagar(x)
    } catch (e) {
      setErro((e as Error).message)
    }
  }
  const tirar = 'btn-danger w-11 shrink-0 px-0'

  return (
    <div>
      <div className="label">Comprovantes</div>
      <Erro msg={erro ?? c.erro} />
      {c.guardados.map((x) => (
        <div key={x.id} className="flex items-center gap-2">
          <button type="button" className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 text-left font-semibold text-cobalto underline" onClick={() => abrir(x)}>
            <Icone nome="clipe" /><span className="truncate">{x.nome}</span>
          </button>
          <button type="button" className={tirar} aria-label={`Apagar ${x.nome}`} onClick={() => apagar(x)}><Icone nome="lixeira" /></button>
        </div>
      ))}
      {c.novos.map((f, i) => (
        <div key={i} className="flex items-center gap-2">
          <span className="flex min-h-11 min-w-0 flex-1 items-center gap-2"><Icone nome="clipe" /><span className="truncate">{f.name}</span><span className="shrink-0 text-sm text-suave">sobe ao salvar</span></span>
          <button type="button" className={tirar} aria-label={`Tirar ${f.name}`} onClick={() => c.tirar(f)}><Icone nome="fechar" /></button>
        </div>
      ))}
      <label className="btn-ghost w-full focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-[#607189]">
        <Icone nome="clipe" />Anexar foto ou PDF
        <input
          type="file"
          multiple
          accept="image/*,application/pdf"
          className="sr-only"
          onChange={(e) => {
            c.incluir([...(e.target.files ?? [])])
            e.target.value = '' // deixa escolher o mesmo arquivo de novo
          }}
        />
      </label>
    </div>
  )
}
