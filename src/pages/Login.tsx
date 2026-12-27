import { useState, type FormEvent } from 'react'
import { Navigate, useLocation } from 'react-router'
import { useAuth } from '../auth/AuthProvider'
import { Erro } from '../components/Erro'
import { linkVencido, supabase, supabaseConfigurado } from '../lib/supabase'

const [M, R, B, C] = ['bg-manga', 'bg-rosa', 'bg-white', 'bg-white/15']
const MOSAICO = [C, C, R, C, C, B, C, C, R, C, C, M, C, C, R, C, C, B, C, C, R, C, C, R, C, M, M, C]

export function Login() {
  const { session } = useAuth()
  const loc = useLocation()
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState<string | null>(linkVencido ? 'Este link venceu ou já foi usado. Peça outro em “Esqueci minha senha”.' : null)
  const [enviando, setEnviando] = useState(false)
  const [modo, setModo] = useState<'entrar' | 'esqueci'>('entrar')
  const [aviso, setAviso] = useState<string | null>(null)

  if (session) return <Navigate to={(loc.state as { de?: string } | null)?.de ?? '/'} replace />

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setErro(null)
    setAviso(null)
    setEnviando(true)
    if (modo === 'entrar') {
      const { error } = await supabase.auth.signInWithPassword({ email, password: senha })
      if (error) setErro(error.message === 'Invalid login credentials' ? 'E-mail ou senha incorretos.' : error.message)
    } else {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/nova-senha` })
      if (error) setErro(error.message)
      else setAviso('Se o e-mail existir, você vai receber um link para criar uma nova senha.')
    }
    setEnviando(false)
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-8 bg-cobalto p-4 lg:flex-row lg:gap-24">
      <div className="w-full max-w-sm text-white lg:max-w-md">
        <h1 className="text-[56px] font-extrabold leading-[0.9] tracking-[-0.045em] lg:text-[96px]">Hub Pessoal</h1>
        <div aria-hidden="true" className="mt-10 hidden grid-cols-7 gap-1 lg:grid">
          {MOSAICO.map((cor, i) => <div key={i} className={`aspect-square rounded ${cor}`} />)}
        </div>
      </div>
      <form onSubmit={enviar} className="w-full max-w-sm space-y-4 rounded-lg bg-white p-6 sm:p-8">
        <h2 className="text-2xl font-extrabold tracking-tight">{modo === 'entrar' ? 'Entrar' : 'Recuperar senha'}</h2>
        {!supabaseConfigurado && (
          <Erro msg="Supabase não configurado: defina VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY." />
        )}
        <Erro msg={erro} />
        {aviso && <div className="rounded bg-claro px-4 py-3">{aviso}</div>}
        <div>
          <label className="label" htmlFor="email">E-mail</label>
          <input id="email" className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        {modo === 'entrar' && (
          <div>
            <label className="label" htmlFor="senha">Senha</label>
            <input id="senha" className="input" type="password" autoComplete="current-password" required value={senha} onChange={(e) => setSenha(e.target.value)} />
          </div>
        )}
        <button className="btn-primary w-full" disabled={enviando}>
          {enviando ? 'Aguarde…' : modo === 'entrar' ? 'Entrar' : 'Enviar link'}
        </button>
        <button type="button" className="min-h-11 w-full cursor-pointer text-center font-semibold text-cobalto hover:underline" onClick={() => setModo(modo === 'entrar' ? 'esqueci' : 'entrar')}>
          {modo === 'entrar' ? 'Esqueci minha senha' : 'Voltar para o login'}
        </button>
      </form>
    </div>
  )
}
