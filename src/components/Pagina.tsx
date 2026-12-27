import type { ReactNode } from 'react'
import { deslocaMes, mesAtual, nomeMes } from '../lib/format'
import { Icone } from './Icone'

/** Faixa azul-marinho com o título da página. Continua o cabeçalho do Layout. */
export function Topo({ titulo, grande = false, acoes, children }: { titulo: string; grande?: boolean; acoes?: ReactNode; children?: ReactNode }) {
  return (
    <div className="bg-cobalto text-white">
      <div className="faixa flex flex-wrap items-end justify-between gap-x-10 gap-y-5 pb-7 pt-5 sm:pt-8">
        <div>
          <h1
            className={`font-extrabold leading-[0.95] ${grande ? 'text-[56px] tracking-[-0.045em] sm:text-[80px] lg:text-[112px]' : 'text-[36px] tracking-[-0.03em] sm:text-[52px]'}`}
          >
            {titulo}
          </h1>
          {acoes && <div className="mt-4 flex flex-wrap items-center gap-2">{acoes}</div>}
        </div>
        {children && <div className="flex flex-wrap gap-x-9 gap-y-3">{children}</div>}
      </div>
    </div>
  )
}

export function Numero({ rotulo, valor, destaque = false }: { rotulo: string; valor: string; destaque?: boolean }) {
  return (
    <div>
      <div>{rotulo}</div>
      <div className={`text-[25px] font-bold leading-tight ${destaque ? 'text-manga' : ''}`}>{valor}</div>
    </div>
  )
}

export function Corpo({ children }: { children: ReactNode }) {
  return <div className="faixa pb-14 pt-7">{children}</div>
}

export function Carregando() {
  return <div className="faixa py-10 text-suave" role="status">Carregando…</div>
}

export function SeletorMes({ mes, onMudar }: { mes: string; onMudar: (mes: string) => void }) {
  return (
    <>
      <button className="btn-topo w-11 px-0" aria-label={`Ver ${nomeMes(deslocaMes(mes, -1))}`} onClick={() => onMudar(deslocaMes(mes, -1))}><Icone nome="anterior" /></button>
      <span className="px-1 font-semibold">{mes.slice(0, 4)}</span>
      <button className="btn-topo w-11 px-0" aria-label={`Ver ${nomeMes(deslocaMes(mes, 1))}`} onClick={() => onMudar(deslocaMes(mes, 1))}><Icone nome="proximo" /></button>
      {mes !== mesAtual() && <button className="btn-topo" onClick={() => onMudar(mesAtual())}>Voltar ao mês atual</button>}
    </>
  )
}
