import type { ComponentType } from 'react'
import type { RouteObject } from 'react-router'
import { compras } from './compras'
import { financeiro } from './financeiro'
import { nos } from './nos'

/**
 * Cada módulo do hub se registra aqui. Para criar um módulo novo:
 * 1. crie src/modules/<nome>/index.tsx exportando um HubModule
 * 2. adicione-o à lista abaixo
 * 3. crie as tabelas em supabase/migrations com prefixo próprio e RLS
 */
export type HubModule = {
  id: string
  nome: string
  /** caminho base, ex.: "/financeiro" */
  path: string
  /** páginas do módulo, na segunda linha do cabeçalho; com uma página só, a linha não aparece */
  menu: { to: string; label: string }[]
  /** botão principal do cabeçalho; o componente é montado quando ele é clicado */
  acao?: { label: string; Componente: ComponentType<{ onFechar: () => void }> }
  /** resumo do módulo na página Início */
  Bloco: ComponentType
  rotas: RouteObject[]
}

/** Na ordem em que aparecem no menu e na página Início. */
export const modulos: HubModule[] = [financeiro, nos, compras]
