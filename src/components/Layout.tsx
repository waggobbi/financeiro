import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { useAuth } from '../auth/AuthProvider'
import { supabase } from '../lib/supabase'
import { emBreve, modulos } from '../modules/registry'

/** Recarrega a página, para nada de quem saiu ficar na memória se outra pessoa entrar. */
async function sair() {
  await supabase.auth.signOut()
  location.replace('/login')
}

export function Layout() {
  const loc = useLocation()
  const atual = modulos.find((m) => loc.pathname.startsWith(m.path))
  const [acaoAberta, setAcaoAberta] = useState(false)
  const menu = useRef<HTMLElement>(null)
  // no celular o menu rola para o lado: mantém o item da página atual à vista
  useEffect(() => {
    const el = menu.current
    const item = el?.querySelector<HTMLElement>('[aria-current="page"]')
    if (el && item) el.scrollLeft += item.getBoundingClientRect().left - el.getBoundingClientRect().left - (el.clientWidth - item.clientWidth) / 2
  }, [loc.pathname])
  const { session } = useAuth()
  const Acao = atual?.acao?.Componente

  return (
    <div className="flex min-h-screen flex-col">
      <header className="bg-cobalto text-white">
        <div className="faixa flex flex-wrap items-center gap-x-3 gap-y-1 pt-4 sm:gap-x-7">
          <Link to="/" className="flex min-h-11 items-center text-[21px] font-extrabold">Hub Pessoal</Link>
          <nav ref={menu} aria-label="Menu" className="order-3 flex min-w-0 basis-full gap-5 overflow-x-auto [scrollbar-width:none] lg:order-none lg:flex-1 lg:basis-0 lg:gap-3.5 2xl:gap-5">
            {modulos.length > 1 &&
              modulos.map((m) => (
                <ItemMenu key={m.id} to={m.path} label={m.nome} />
              ))}
            {atual?.menu.map((i) => <ItemMenu key={i.to} to={i.to} label={i.label} end />)}
          </nav>
          <div className="ml-auto flex items-center sm:gap-2">
            {atual?.acao && <button className="btn-primary px-3 sm:px-4" onClick={() => setAcaoAberta(true)}>{atual.acao.label}</button>}
            <button className="btn px-2 text-claro hover:text-white" title={session?.user.email} onClick={sair}>Sair</button>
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
