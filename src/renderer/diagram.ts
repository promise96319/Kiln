import mermaid from 'mermaid'
import { mix, type Palette } from './themes'

// Mermaid, which is what Claude writes diagrams in. Loaded with the first diagram: it is large.

export type Drawing = { src: string; width: number }

// The palette in Mermaid's terms. Pie slices, branches and the like take the accents in turn.
function colours(p: Palette) {
  const line = mix(p.block, p.ink, 0.5)
  const node = mix(p.block, p.check, p.mode === 'dark' ? 0.16 : 0.1)
  const edge = mix(p.block, p.check, 0.5)
  const accents = [p.check, p.send, p.success, p.warning, p.danger, p.secondary]
  const tints = accents.map((c) => mix(p.block, c, p.mode === 'dark' ? 0.38 : 0.28))
  return {
    darkMode: p.mode === 'dark',
    background: p.block,
    primaryColor: node,
    primaryBorderColor: edge,
    primaryTextColor: p.text,
    secondaryColor: tints[1],
    secondaryTextColor: p.text,
    tertiaryColor: mix(p.block, p.ink, 0.05),
    tertiaryBorderColor: p.blockEdge,
    tertiaryTextColor: p.text,
    nodeTextColor: p.text,
    textColor: p.text,
    titleColor: p.text,
    lineColor: line,
    signalColor: line,
    activationBkgColor: edge,
    activationBorderColor: edge,
    edgeLabelBackground: p.block,
    noteBkgColor: mix(p.block, p.warning, 0.16),
    noteBorderColor: mix(p.block, p.warning, 0.45),
    noteTextColor: p.text,
    pieStrokeColor: p.block,
    pieOuterStrokeColor: p.block,
    pieTitleTextSize: '16px',
    pieSectionTextSize: '14px',
    pieLegendTextSize: '14px',
    pieOpacity: '1',
    ...Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => tints[i % tints.length]).flatMap((c, i) => [
        ['pie' + (i + 1), c],
        ['cScale' + i, c],
        ['cScaleInv' + i, accents[i % accents.length]],
        ['cScaleLabel' + i, p.text],
        ['git' + i, accents[i % accents.length]],
        ['gitBranchLabel' + i, p.window],
      ]),
    ),
  }
}
// A diagram as a picture. Being one, nothing in it can run, or reach the page around it.
export async function draw(text: string, p: Palette): Promise<Drawing> {
  const { svg, width, height } = await mermaid.render('diagram', text, {
    config: {
      theme: 'base',
      securityLevel: 'strict',
      fontFamily: '-apple-system, "PingFang SC", "Segoe UI", "Microsoft YaHei", sans-serif',
      themeVariables: { ...colours(p), fontSize: '14px' },
    },
  })
  // It asks for the full width of a page; as a picture it needs a size of its own.
  const sized = svg
    .replace(' width="100%"', ` width="${width}" height="${height}"`)
    .replace(/max-width:[^;"]*;?/, `background:${p.block};`)
  return { src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(sized), width }
}
