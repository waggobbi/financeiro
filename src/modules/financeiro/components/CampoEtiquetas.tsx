import { useEffect, useId, useState } from 'react'
import { Icone } from '../../../components/Icone'
import { comoEmUso, limparNome, nomesDeEtiquetas } from '../etiquetas'

export function CampoEtiquetas({ valor, onMudar }: { valor: string[]; onMudar: (v: string[]) => void }) {
  const [texto, setTexto] = useState('')
  const [emUso, setEmUso] = useState<string[]>([])
  const id = useId()
  useEffect(() => {
    // só alimenta as sugestões; sem elas, dá para digitar do mesmo jeito
    nomesDeEtiquetas().then(setEmUso, (e: Error) => console.error('Etiquetas:', e.message))
  }, [])

  function incluir(t: string) {
    const nome = comoEmUso(limparNome(t), [...valor, ...emUso])
    if (nome && !valor.includes(nome)) onMudar([...valor, nome])
    setTexto('')
  }
  const sugestoes = emUso.filter((n) => !valor.includes(n) && n.toLowerCase().includes(texto.trim().toLowerCase())).slice(0, 5)

  return (
    <div>
      <label className="label" htmlFor={id}>Etiquetas</label>
      <input
        id={id}
        className="input"
        value={texto}
        maxLength={40}
        placeholder="Ex.: Viagem 2027"
        onChange={(e) => (/[,;]/.test(e.target.value) ? incluir(e.target.value) : setTexto(e.target.value))}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || !texto.trim()) return
          e.preventDefault() // com texto no campo, Enter inclui a etiqueta em vez de salvar
          incluir(texto)
        }}
        onBlur={() => incluir(texto)}
      />
      {(valor.length > 0 || sugestoes.length > 0) && (
        <div className="mt-2 flex flex-wrap gap-1">
          {valor.map((t) => (
            <button key={t} type="button" className="btn bg-rosa px-3" aria-label={`Tirar etiqueta ${t}`} onClick={() => onMudar(valor.filter((x) => x !== t))}>
              {t}<Icone nome="fechar" tamanho={14} />
            </button>
          ))}
          {sugestoes.map((t) => (
            // onMouseDown: escolhe antes de o campo perder o foco e incluir o texto pela metade
            <button key={t} type="button" className="btn bg-nevoa px-3 hover:bg-claro" aria-label={`Incluir etiqueta ${t}`} onMouseDown={(e) => e.preventDefault()} onClick={() => incluir(t)}>{t}</button>
          ))}
        </div>
      )}
    </div>
  )
}
