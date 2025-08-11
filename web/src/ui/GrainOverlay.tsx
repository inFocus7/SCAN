import { useEffect, useRef } from 'react'

export default function GrainOverlay({ enabled }: { enabled: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d', { alpha: true })!

    // Create a small noise tile once
    const tile = document.createElement('canvas')
    tile.width = 128
    tile.height = 128
    const tctx = tile.getContext('2d')!

    const drawNoiseTile = () => {
      const img = tctx.createImageData(tile.width, tile.height)
      const d = img.data
      const CLUSTER = 2 // medium grain blot size
      const DENSITY = 0.10 // probability a cluster is drawn
      for (let y = 0; y < tile.height; y += CLUSTER) {
        for (let x = 0; x < tile.width; x += CLUSTER) {
          const on = Math.random() < DENSITY
          const v = on ? (170 + ((Math.random() * 85) | 0)) : 0
          const a = on ? 85 : 0
          if (!on) continue
          for (let dy = 0; dy < CLUSTER; dy++) {
            for (let dx = 0; dx < CLUSTER; dx++) {
              const xi = x + dx; const yi = y + dy
              if (xi >= tile.width || yi >= tile.height) continue
              const idx = (yi * tile.width + xi) * 4
              d[idx] = v; d[idx + 1] = v; d[idx + 2] = v; d[idx + 3] = a
            }
          }
        }
      }
      tctx.putImageData(img, 0, 0)
    }

    let timer: number | null = null
    const drawFrame = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const cssW = canvas.clientWidth || window.innerWidth
      const cssH = canvas.clientHeight || window.innerHeight
      const w = Math.floor(cssW * dpr)
      const h = Math.floor(cssH * dpr)
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      }
      // redraw noise tile each frame (throttled by interval)
      drawNoiseTile()
      const pattern = ctx.createPattern(tile, 'repeat')!
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = 1
      ctx.clearRect(0, 0, cssW, cssH)
      ctx.fillStyle = pattern
      ctx.fillRect(0, 0, cssW, cssH)
    }

    if (enabled) {
      drawFrame()
      timer = window.setInterval(drawFrame, 83) as unknown as number // ~12 fps
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
    }

    const onResize = () => drawFrame()
    window.addEventListener('resize', onResize)
    return () => {
      if (timer) clearInterval(timer)
      window.removeEventListener('resize', onResize)
    }
  }, [enabled])

  return (
    <canvas
      ref={ref}
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100vh',
        pointerEvents: 'none',
        mixBlendMode: 'screen',
        opacity: enabled ? 0.06 : 0,
        zIndex: 80,
      }}
    />
  )
}


