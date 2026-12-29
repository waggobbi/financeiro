/** Várias compras no mesmo lugar, mostradas em uma linha só. É só visual: cada compra continua separada no banco. */
export type GrupoRepetido<T> = { chave: string; nome: string; itens: T[] }

/** "Uber *Trip 123" e "UBER TRIP" são o mesmo lugar. */
const chaveDe = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]+/g, ' ').trim()

/**
 * Junta as compras de mesmo nome, no lugar da primeira. agrupavel diz quais podem ser juntadas: parcelas,
 * recorrentes e estornos ficam sozinhos, porque a informação deles está na linha. separar divide um mesmo nome em dois grupos.
 */
export function juntarRepetidas<T extends { descricao: string }>(itens: T[], agrupavel: (i: T) => boolean, separar: (i: T) => boolean = () => false): (T | GrupoRepetido<T>)[] {
  const grupos = new Map<string, GrupoRepetido<T>>()
  for (const i of itens) {
    const nome = chaveDe(i.descricao)
    if (!nome || !agrupavel(i)) continue
    const chave = separar(i) ? `${nome}*` : nome
    const g = grupos.get(chave)
    if (g) g.itens.push(i)
    else grupos.set(chave, { chave, nome: i.descricao, itens: [i] })
  }
  const dentro = new Map([...grupos.values()].filter((g) => g.itens.length > 1).flatMap((g) => g.itens.map((i) => [i, g] as const)))
  return itens.flatMap((i): (T | GrupoRepetido<T>)[] => {
    const g = dentro.get(i)
    return !g ? [i] : g.itens[0] === i ? [g] : []
  })
}

export const ehGrupo = <T extends object>(x: T | GrupoRepetido<T>): x is GrupoRepetido<T> => 'itens' in x
