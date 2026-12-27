import { Icone } from '../../../components/Icone'

export function PrimeirosPassos({ temConta, onConta, onPagar, onParcelado }: { temConta: boolean; onConta: () => void; onPagar: () => void; onParcelado: () => void }) {
  const passos = [
    { titulo: 'Cadastre onde seu dinheiro está', texto: 'Conta corrente, poupança, carteira ou cartão, com o saldo de hoje.', botao: 'Adicionar conta', abrir: onConta, feito: temConta },
    { titulo: 'Lance o que vence este mês', texto: 'Aluguel, luz, internet. Escolha “Todo mês” nas contas que se repetem.', botao: 'Adicionar conta a pagar', abrir: onPagar, feito: false },
    { titulo: 'Registre suas compras parceladas', texto: 'Informe o total e o número de parcelas. O hub espalha pelos meses.', botao: 'Adicionar parcelamento', abrir: onParcelado, feito: false },
  ]
  const atual = passos.findIndex((p) => !p.feito)
  return (
    <div>
      <h2 className="text-4xl font-extrabold leading-none tracking-tight">Vamos preencher o calendário</h2>
      <p className="mt-3 max-w-[46ch] text-lg">Cada conta e cada entrada pinta um dia do mês. Três passos e ele já ganha cor.</p>
      <ol className="mt-3">
        {passos.map((p, i) => (
          <li key={p.titulo} className="flex gap-4 py-4">
            <div className={`flex size-12 shrink-0 items-center justify-center rounded text-2xl font-extrabold ${p.feito ? 'bg-claro' : 'bg-cobalto text-white'}`}>
              {p.feito ? <Icone nome="check" tamanho={26} /> : i + 1}
            </div>
            <div>
              <h3 className="text-[19px] font-bold leading-tight">{p.titulo}</h3>
              <p className="mb-2.5 mt-0.5 max-w-[46ch]">{p.texto}</p>
              {p.feito ? <span className="font-semibold">Pronto</span> : <button className={i === atual ? 'btn-primary' : 'btn-ghost'} onClick={p.abrir}>{p.botao}</button>}
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}
