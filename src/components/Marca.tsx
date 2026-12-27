/** Símbolo WM: as duas letras em um traço só, sob o telhado da casa. */
export function Simbolo({ altura = 28 }: { altura?: number }) {
  return (
    <svg aria-hidden="true" height={altura} width={(altura * 113.2) / 80.6} viewBox="0 0 113.2 80.6" fill="currentColor" className="shrink-0 overflow-visible">
      <path className="anima-telhado" d="M27.7 25.8 56.7 0l18.6 15.8v-9h8.8v17l1.4 1.4v10.6L56.7 10.8 27.7 37z" />
      <path d="M0 30h8.7v38.4l21.8-20.6 21.9 20V25.2H60l23.2 22 22.7-22.2h7.3v49.2h-8.7v-36L83 58.8 61.3 38.4v42.2h-8.2L30.5 59 8.3 80.6H0z" />
    </svg>
  )
}

export function Nome() {
  return <><span aria-hidden="true">WM<span className="mx-[0.06em]">•</span>OS</span><span className="sr-only">WM OS</span></>
}
