// The letters of a filter, in order, wherever the text has them; none are marked unless all are there.
export function Marked({ text, term }: { text: string; term: string }) {
  const want = term.toLowerCase().replace(/\s+/g, '')
  const at = text.toLowerCase().indexOf(want)
  const picked = new Set<number>()
  if (at >= 0) for (let i = 0; i < want.length; i++) picked.add(at + i)
  else
    for (let i = 0, from = 0; i < want.length; i++) {
      const next = text.toLowerCase().indexOf(want[i], from)
      if (next < 0) return <>{text}</>
      picked.add(next)
      from = next + 1
    }
  return <>{[...text].map((letter, i) => (picked.has(i) ? <mark key={i}>{letter}</mark> : letter))}</>
}
export const folder = (file: string) => file.split('/').slice(0, -1).join('/')
