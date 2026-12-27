import { useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { supabase } from '../lib/supabase'
import { emBreve, modulos } from '../modules/registry'

export function Layout() {
  const loc = useLocation()
  const atual = modulos.find((m) => loc.pathname.startsWith(m.path))
  const [acaoAberta, setAcaoAberta] = useState(false)
  const Acao = atual?.acao?.Componente

  return (
    <div className="flex min-h-screen flex-col">
      <header className="bg-cobalto text-white">
        <div className="faixa flex flex-wrap items-center gap-x-7 gap-y-1 pt-4">
          <Link to="/" className="flex min-h-11 items-center text-[21px] font-extrabold">Hub Pessoal</Link>
          <nav aria-label="Menu" className="order-3 flex min-w-0 basis-full gap-5 overflow-x-auto [scrollbar-width:none] lg:order-none lg:flex-1 lg:basis-0">
            {modulos.length > 1 &&
              modulos.map((m) => (
                <ItemMenu key={m.id} to={m.path} label={m.nome} />
              ))}
            {atual?.menu.map((i) => <ItemMenu key={i.to} to={i.to} label={i.label} end />)}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            {atual?.acao && <button className="btn-primary" onClick={() => setAcaoAberta(true)}>{atual.acao.label}</button>}
            <button className="btn px-2 text-claro hover:text-white" onClick={() => supabase.auth.signOut()}>Sair</button>
          </div>
        </div>
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
      {emBreve.length > 0 && (
        <footer className="faixa pb-8 text-suave">Em breve no hub: {emBreve.map((m) => m.nome.toLowerCase()).join(', ')}.</footer>
      )}
      {Acao && acaoAberta && <Acao onFechar={() => setAcaoAberta(false)} />}
    </div>
  )
}

function ItemMenu({ to, label, end }: { to: string; label: string; end?: boolean }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        `flex min-h-11 items-center whitespace-nowrap font-semibold outline-offset-[-3px] ${isActive ? 'text-white shadow-[inset_0_-3px_0_var(--color-manga)]' : 'text-claro hover:text-manga'}`
      }
    >
      {label}
    </NavLink>
  )
}
