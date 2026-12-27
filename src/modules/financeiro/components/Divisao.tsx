import { metade, moeda } from '../../../lib/format'

/** Em cartão de outra pessoa: a compra é só minha ou dividida meio a meio. */
export function Divisao({ dividida, onMudar, valor }: { dividida: boolean; onMudar: (dividida: boolean) => void; valor: number }) {
  return (
    <div>
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="De quem é a compra">
        {([[false, 'Só minha'], [true, 'Dividida']] as [boolean, string][]).map(([d, l]) => (
          <button
            type="button"
            key={l}
            aria-pressed={dividida === d}
            onClick={() => onMudar(d)}
            className={`btn ${dividida === d ? 'bg-tinta text-white' : 'bg-nevoa hover:bg-claro'}`}
          >
            {l}
          </button>
        ))}
      </div>
      {dividida && (
        <p className="mt-2 text-sm">
          Informe o valor cheio. {valor > 0 ? <>Sua metade: <strong>{moeda(metade(valor))}</strong>.</> : 'Só a sua metade conta como gasto.'}
        </p>
      )}
    </div>
  )
}
