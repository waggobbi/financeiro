import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { useAuth } from '../auth/AuthProvider'
import { supabase } from '../lib/supabase'
import { modulos } from '../modules/registry'

export function Layout() {
  const { session } = useAuth()
  const loc = useLocation()
  const atual = modulos.find((m) => loc.pathname.startsWith(m.path))

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-3">
          <Link to="/" className="text-lg font-semibold">🏠 Hub Pessoal</Link>
          <nav className="flex gap-1">
            {modulos.map((m) => (
              <NavLink
                key={m.id}
                to={m.path}
                className={({ isActive }) =>
                  `rounded-lg px-3 py-1.5 text-sm ${isActive ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100'}`
                }
              >
                {m.icone} <span className="hidden sm:inline">{m.nome}</span>
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span className="hidden text-slate-500 md:inline">{session?.user.email}</span>
            <button className="btn-ghost" onClick={() => supabase.auth.signOut()}>Sair</button>
          </div>
        </div>
        {atual && (
          <div className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 pb-2">
            {atual.menu.map((i) => (
              <NavLink
                key={i.to}
                to={i.to}
                end
                className={({ isActive }) =>
                  `whitespace-nowrap rounded-md px-3 py-1 text-sm ${isActive ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`
                }
              >
                {i.label}
              </NavLink>
            ))}
          </div>
        )}
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">
        <Outlet />
      </main>
    </div>
  )
}
