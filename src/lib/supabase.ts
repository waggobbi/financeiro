import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

export const supabaseConfigurado = Boolean(url && key)

/** O que o link do e-mail trouxe no endereço. É lido antes do createClient, que limpa o endereço. */
const link = new URLSearchParams(location.hash.slice(1))
export const linkDeConvite = link.get('type') === 'invite' && link.has('access_token')
export const linkVencido = link.has('error_code')

export const supabase = createClient(url ?? 'http://localhost', key ?? 'missing', {
  auth: { persistSession: true, autoRefreshToken: true },
})
