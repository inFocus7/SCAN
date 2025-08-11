export type Palette = {
  name: string
  vars: Record<string, string>
}

export const palettes: Palette[] = [
  {
    name: 'Crimson Grid',
    vars: {
      '--bg': '#0b0a0d',
      '--bg-muted': '#121018',
      '--surface': '#16131f',
      '--panel': '#1f1a2b',
      '--accent': '#ff2d55',
      '--accent-2': '#ff8db3',
      '--text': '#f8eaff',
      '--grid': '#ff2d5522',
    },
  },
  {
    name: 'Fuchsia Pulse',
    vars: {
      '--bg': '#0a0a0f',
      '--bg-muted': '#11111a',
      '--surface': '#181422',
      '--panel': '#221a33',
      '--accent': '#ff4dd2',
      '--accent-2': '#ffa6e8',
      '--text': '#ffeaff',
      '--grid': '#ff4dd233',
    },
  },
  {
    name: 'Retro Amber',
    vars: {
      '--bg': '#0b0a08',
      '--bg-muted': '#14110e',
      '--surface': '#1a1511',
      '--panel': '#231b14',
      '--accent': '#ff7a18',
      '--accent-2': '#ffd29b',
      '--text': '#fff7e6',
      '--grid': '#ff7a1826',
    },
  },
]

export function applyPalette(idx: number) {
  const p = palettes[idx % palettes.length]
  const root = document.documentElement
  for (const [k, v] of Object.entries(p.vars)) root.style.setProperty(k, v)
}


