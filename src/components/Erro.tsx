export function Erro({ msg }: { msg: string | null }) {
  if (!msg) return null
  return <div role="alert" className="mb-3 rounded bg-rosa px-4 py-3 font-medium text-tinta">{msg}</div>
}
