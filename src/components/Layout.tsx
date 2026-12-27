import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { useAuth } from '../auth/AuthProvider'
import { useGrupo } from '../lib/grupo'
import { supabase } from '../lib/supabase'
import { modulos } from '../modules/registry'
import { Avatar } from './Avatar'
import { Nome, Simbolo } from './Marca'
import { Perfil } from './Perfil'

/** Recarrega a página, para nada de quem saiu ficar na memória se outra pessoa entrar. */
async function sair() {
  await supabase.auth.signOut()
  location.replace('/login')
}

export function Layout() {
  const loc = useLocation()
  const atual = modulos.find((m) => loc.pathname === m.path || loc.pathname.startsWith(`${m.path}/`))
  const [acaoAberta, setAcaoAberta] = useState(false)
  const [perfil, setPerfil] = useState(false)
  const { session } = useAuth()
  const grupo = useGrupo().dados?.grupo
  const Acao = atual?.acao?.Componente

  return (
    <div className="flex min-h-screen flex-col">
      <header className="bg-cobalto text-white">
        <div className="faixa flex flex-wrap items-center gap-x-3 gap-y-2 pt-4 sm:gap-x-7">
          <Link to="/" className="flex min-h-11 items-center gap-2.5 text-[21px] font-extrabold tracking-tight"><Simbolo altura={26} /><Nome /></Link>
          <Linha rotulo="Áreas do hub" className="order-3 basis-full gap-1.5 sm:order-none sm:flex-1 sm:basis-0">
            <Area to="/" label="Início" />
            {modulos.map((m) => <Area key={m.id} to={m.path} label={m.nome} />)}
          </Linha>
          <div className="ml-auto flex items-center sm:gap-2">
            {atual?.acao && <button className="btn-primary px-3 sm:px-4" onClick={() => setAcaoAberta(true)}>{atual.acao.label}</button>}
            {grupo && (
              <button className="btn size-11 px-0" aria-label={`Sua foto, ${grupo.eu.nome}`} title={grupo.eu.nome} onClick={() => setPerfil(true)}>
                <Avatar pessoa={grupo.eu} tamanho={36} />
              </button>
            )}
            <button className={`btn px-2 text-claro hover:text-white ${grupo ? 'max-sm:hidden' : ''}`} title={session?.user.email} onClick={sair}>Sair</button>
          </div>
        </div>
        {atual && atual.menu.length > 1 && (
          <div className="faixa pt-2">
            <Linha rotulo={`Páginas de ${atual.nome}`} className="gap-5 border-t border-white/25">
              {atual.menu.map((i) => <Pagina key={i.to} to={i.to} label={i.label} />)}
            </Linha>
          </div>
        )}
      </header>
      <main className="flex-1">
        <Outlet />
      </main>
      {perfil && grupo && <Perfil grupo={grupo} onSair={sair} onFechar={() => setPerfil(false)} />}
      {Acao && acaoAberta && <Acao onFechar={() => setAcaoAberta(false)} />}
    </div>
  )
}

/** Uma linha do menu. No celular ela rola para o lado: mantém o item da página atual à vista. */
function Linha({ rotulo, className, children }: { rotulo: string; className: string; children: ReactNode }) {
  const loc = useLocation()
  const nav = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = nav.current
    const item = el?.querySelector<HTMLElement>('[aria-current="page"]')
    if (el && item) el.scrollLeft += item.getBoundingClientRect().left - el.getBoundingClientRect().left - (el.clientWidth - item.clientWidth) / 2
  }, [loc.pathname])
  return <nav ref={nav} aria-label={rotulo} className={`flex min-w-0 overflow-x-auto [scrollbar-width:none] ${className}`}>{children}</nav>
}

function Area({ to, label }: { to: string; label: string }) {
  return (
    <NavLink
      viewTransition
      to={to}
      end={to === '/'}
      className={({ isActive }) =>
        `flex min-h-11 items-center whitespace-nowrap rounded px-3.5 font-bold outline-offset-[-3px] ${isActive ? 'bg-white text-cobalto [view-transition-name:area]' : 'text-white hover:bg-white/15'}`
      }
    >
      {label}
    </NavLink>
  )
}

function Pagina({ to, label }: { to: string; label: string }) {
  return (
    <NavLink
      viewTransition
      to={to}
      end
      className={({ isActive }) =>
        `flex min-h-11 items-center whitespace-nowrap font-semibold outline-offset-[-3px] ${isActive ? 'text-white shadow-[inset_0_-3px_0_var(--color-manga)]' : 'text-claro hover:text-manga'}`
      }
    >
      {label}
    </NavLink>
  )
}
