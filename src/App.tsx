import { useEffect } from 'react'
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router'
import { AuthProvider } from './auth/AuthProvider'
import { RequireAuth } from './auth/RequireAuth'
import { Layout } from './components/Layout'
import { modulos } from './modules/registry'
import { Login } from './pages/Login'
import { linkDeConvite } from './lib/supabase'
import { NovaSenha } from './pages/NovaSenha'

/** Quem chega pelo convite ainda não tem senha: cria antes de entrar. */
let convite = linkDeConvite
function Inicio() {
  const criarSenha = convite
  useEffect(() => {
    convite = false
  }, [])
  return <Navigate to={criarSenha ? '/nova-senha?convite' : modulos[0].path} replace />
}

const router = createBrowserRouter([
  { path: '/login', element: <Login /> },
  {
    element: <RequireAuth />,
    children: [
      { path: '/nova-senha', element: <NovaSenha /> },
      {
        element: <Layout />,
        children: [{ index: true, element: <Inicio /> }, ...modulos.flatMap((m) => m.rotas)],
      },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
])

export default function App() {
  return (
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  )
}
