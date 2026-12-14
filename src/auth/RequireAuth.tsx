import { Navigate, Outlet, useLocation } from 'react-router'
import { useAuth } from './AuthProvider'

export function RequireAuth() {
  const { session, carregando } = useAuth()
  const loc = useLocation()
  if (carregando) return <div className="p-8 text-center text-slate-500">Carregando…</div>
  if (!session) return <Navigate to="/login" replace state={{ de: loc.pathname }} />
  return <Outlet />
}
