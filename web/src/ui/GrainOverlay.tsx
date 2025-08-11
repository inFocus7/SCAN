import { useEffect, useRef } from 'react'

export default function GrainOverlay({ enabled }: { enabled: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d', { alpha: true })!

    // Create a small noise tile for performance
    const tile = document.createElement('canvas')
    tile.width = 128
    tile.height = 128
    const tctx = tile.getContext('2d')!

    let raf = 0
    const drawNoiseTile = () => {
      const img = tctx.createImageData(tile.width, tile.height)
      const d = img.data
      for (let i = 0; i < d.length; i += 4) {
        // Sparse bright pixels for subtle grain
        const on = Math.random() < 0.12
        const v = on ? (180 + ((Math.random() * 75) | 0)) : 0
        d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = on ? 90 : 0
      }
      tctx.putImageData(img, 0, 0)
    }

    const render = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const cssW = canvas.clientWidth || window.innerWidth
      const cssH = canvas.clientHeight || window.innerHeight
      if (canvas.width !== Math.floor(cssW * dpr) || canvas.height !== Math.floor(cssH * dpr)) {
        canvas.width = Math.floor(cssW * dpr)
        canvas.height = Math.floor(cssH * dpr)
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      }
      // update noise tile ~12fps to save CPU
      if (Math.random() < 0.25) drawNoiseTile()
      const pattern = ctx.createPattern(tile, 'repeat')!
      ctx.globalCompositeOperation = 'screen'
      ctx.globalAlpha = 0.08
      ctx.fillStyle = pattern
      ctx.fillRect(0, 0, cssW, cssH)
      raf = requestAnimationFrame(render)
    }
    if (enabled) raf = requestAnimationFrame(render)
    return () => cancelAnimationFrame(raf)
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


