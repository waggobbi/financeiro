import { useState } from 'react'
import { Corpo, Topo } from '../components/Pagina'
import { modulos } from '../modules/registry'

/** Um resumo de cada área do hub. */
export function Inicio() {
  const [agora] = useState(() => new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }))
  return (
    <>
      <Topo titulo={agora.charAt(0).toUpperCase() + agora.slice(1)} />
      <Corpo>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
          {modulos.map(({ id, Bloco }) => <Bloco key={id} />)}
        </div>
      </Corpo>
    </>
  )
}
