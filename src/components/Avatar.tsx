import type { Membro } from '../lib/grupo'

/** A foto da pessoa ou, sem foto, a primeira letra do nome. */
export function Avatar({ pessoa, tamanho = 40 }: { pessoa: Pick<Membro, 'nome' | 'foto'>; tamanho?: number }) {
  return (
    <span aria-hidden="true" className="flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-claro font-bold text-tinta" style={{ width: tamanho, height: tamanho, fontSize: tamanho * 0.42 }}>
      {pessoa.foto ? <img src={pessoa.foto} alt="" className="size-full object-cover" /> : pessoa.nome.charAt(0).toUpperCase()}
    </span>
  )
}
