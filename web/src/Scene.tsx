import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import type { Snapshot } from './types'

// Animation update cap (in Hz) for orbits/overlays; adjust here if needed
const UPDATE_FPS = 30
const UPDATE_INTERVAL_MS = 1000 / UPDATE_FPS

type HoverInfo = { id: string; name?: string; kind?: string; ns?: string; phase?: string }

export default function Scene({ snapshot, onHover, onSelect, selectedId, onSelectedPosition, onFPS }: { snapshot: Snapshot | null; onHover?: (info: HoverInfo | null, screen: { x: number, y: number }) => void; onSelect?: (id: string | null) => void; selectedId?: string | null; onSelectedPosition?: (pos: [number, number, number]) => void; onFPS?: (fps: number) => void }) {
  const mountRef = useRef<HTMLDivElement | null>(null)

  const renderer = useMemo(() => new THREE.WebGLRenderer({ antialias: true }), [])
  const scene = useMemo(() => new THREE.Scene(), [])
  const camera = useMemo(() => new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 2000), [])
  const raycaster = useMemo(() => new THREE.Raycaster(), [])
  const mouse = useMemo(() => new THREE.Vector2(), [])
  const meshesRef = useRef<THREE.Mesh[]>([])
  const starGlowsRef = useRef<THREE.Mesh[]>([])
  const statusOverlaysRef = useRef<THREE.Mesh[]>([])
  const starMapRef = useRef<Map<string, { star: THREE.Mesh; light: THREE.PointLight; glow: THREE.Mesh }>>(new Map())
  const planetMapRef = useRef<Map<string, THREE.Mesh>>(new Map())
  const moonMapRef = useRef<Map<string, THREE.Mesh>>(new Map())
  const nsBoxMapRef = useRef<Map<string, { center: THREE.Vector3; edges: THREE.LineSegments; pick: THREE.Mesh; fill?: THREE.Mesh }>>(new Map())
  const nsTiltMapRef = useRef<Map<string, THREE.Quaternion>>(new Map())
  const missingStarSeqsRef = useRef<Map<string, number>>(new Map())
  const missingPlanetSeqsRef = useRef<Map<string, number>>(new Map())
  const missingMoonSeqsRef = useRef<Map<string, number>>(new Map())
  const orbitRAFRef = useRef<number | null>(null)
  const controlsRef = useRef<any>(null)
  const composerRef = useRef<EffectComposer | null>(null)
  const crtPassRef = useRef<ShaderPass | null>(null)
  const onHoverRef = useRef<typeof onHover>()
  const onSelectRef = useRef<typeof onSelect>()
  const onFPSRef = useRef<typeof onFPS>()
  const selectedRef = useRef<string | null>(null)
  const followOffsetRef = useRef<THREE.Vector3 | null>(null)
  const followActiveRef = useRef<boolean>(false)
  const onPosRef = useRef<typeof onSelectedPosition>()
  onHoverRef.current = onHover
  onSelectRef.current = onSelect
  onPosRef.current = onSelectedPosition
  onFPSRef.current = onFPS
  useEffect(() => { selectedRef.current = selectedId ?? null }, [selectedId])

  function smoothFocus(target: THREE.Vector3, distance: number = 10, ms: number = 450) {
    const startCam = camera.position.clone()
    const startTar = controlsRef.current?.target.clone() || new THREE.Vector3(0, 0, 0)
    const dir = new THREE.Vector3().subVectors(startCam, startTar).normalize()
    const endTar = target.clone()
    const endCam = target.clone().add(dir.multiplyScalar(distance))
    const t0 = performance.now()
    function tick() {
      const t = Math.min(1, (performance.now() - t0) / ms)
      const e = 1 - Math.pow(1 - t, 3) // ease-out-cubic
      camera.position.lerpVectors(startCam, endCam, e)
      if (controlsRef.current?.target) controlsRef.current.target.lerpVectors(startTar, endTar, e)
      if (t < 1) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }
  // Deterministic helpers so positions don't jump on clicks/updates
  function hash32(str: string): number {
    let h = 2166136261 >>> 0
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i)
      h = Math.imul(h, 16777619) >>> 0
    }
    return h >>> 0
  }
  function rand01(seed: number, salt: number): number {
    // xorshift32
    let x = (seed ^ salt) >>> 0
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5
    return ((x >>> 0) % 100000) / 100000
  }

  // Simple CRT/pixelation shader
  const crtShader = useMemo(() => ({
    uniforms: {
      tDiffuse: { value: null as any },
      time: { value: 0 },
      resolution: { value: new THREE.Vector2(1, 1) },
      pixelSize: { value: 1.5 },
      scanlineIntensity: { value: 0.25 },
      vignetteIntensity: { value: 0.45 },
      vignetteRadius: { value: 0.85 },
      colorSteps: { value: 6 },
      aberration: { value: 0.0015 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      varying vec2 vUv;
      uniform sampler2D tDiffuse;
      uniform vec2 resolution;
      uniform float time;
      uniform float pixelSize;
      uniform float scanlineIntensity;
      uniform float vignetteIntensity;
      uniform float vignetteRadius;
      uniform float aberration;
      uniform float colorSteps;

      // Quantize color to a fixed number of steps
      vec3 posterize(vec3 color, float steps) {
        return floor(color * steps) / steps;
      }

      void main() {
        // Pixelation (in screen space)
        vec2 uv = vUv;
        vec2 px = pixelSize / resolution; // pixel size in UV
        uv = floor(uv / px) * px + px * 0.5;

        // Slight chromatic aberration
        vec2 off = vec2(aberration);
        float r = texture2D(tDiffuse, uv + off).r;
        float g = texture2D(tDiffuse, uv).g;
        float b = texture2D(tDiffuse, uv - off).b;
        vec3 col = vec3(r, g, b);

        // Scanlines
        float scan = sin((vUv.y + time * 0.5) * resolution.y * 3.14159);
        col *= 1.0 - scanlineIntensity * (0.5 + 0.5 * scan);

        // Vignette
        vec2 centered = vUv * 2.0 - 1.0;
        float dist = length(centered);
        float vig = smoothstep(vignetteRadius, 1.2, dist);
        col *= mix(1.0, 1.0 - vignetteIntensity, vig);

        // Color depth reduction
        col = posterize(col, colorSteps);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  }), [])

  useEffect(() => {
    if (!mountRef.current) return
    const mount = mountRef.current
    const width = mount.clientWidth || 800
    const height = mount.clientHeight || 500
    camera.aspect = width / height
    camera.position.set(0, 45, 110)
    camera.lookAt(0, 0, 0)
    camera.updateProjectionMatrix()

    renderer.setSize(width, height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.BasicShadowMap
    mount.appendChild(renderer.domElement)

    // Postprocessing pipeline
    const composer = new EffectComposer(renderer)
    composer.setSize(width, height)
    const renderPass = new RenderPass(scene, camera)
    composer.addPass(renderPass)
    // Bloom for blobby/merging glow
    const bloomStrength = 1.02
    const bloomRadius = 0.12
    const bloomThreshold = 0.16
    const bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), bloomStrength, bloomRadius, bloomThreshold)
    composer.addPass(bloomPass)
    // CRT pass after bloom
    const crtPass = new ShaderPass(new THREE.ShaderMaterial(crtShader))
    ;(crtPass.material.uniforms.resolution.value as THREE.Vector2).set(width, height)
    ;(crtPass.material.uniforms.pixelSize.value as number) = Math.max(1.2, 2.0 / Math.max(1.0, window.devicePixelRatio))
    composer.addPass(crtPass)
    composerRef.current = composer
    crtPassRef.current = crtPass

    // Lights
    scene.add(new THREE.AmbientLight(0xffffff, 0.4))
    scene.add(new THREE.HemisphereLight(0xffeebb, 0x223344, 0.28))

    // Starfield background
    const starsGeom = new THREE.BufferGeometry()
    const starCount = 12000
    const positions = new Float32Array(starCount * 3)
    const colors = new Float32Array(starCount * 3)
    for (let i = 0; i < starCount * 3; i += 3) {
      const r = 8000
      positions[i] = (Math.random() - 0.5) * r
      positions[i + 1] = (Math.random() - 0.5) * r
      positions[i + 2] = (Math.random() - 0.5) * r
      // assign star color roughly by temperature buckets
      const p = Math.random()
      let c: THREE.Color
      if (p < 0.15) c = new THREE.Color(0xffa0a0) // red giant-ish
      else if (p < 0.6) c = new THREE.Color(0xffffff) // white/yellow
      else if (p < 0.85) c = new THREE.Color(0x9bbcff) // blue-white
      else c = new THREE.Color(0xffddaa) // warm yellow
      colors[i] = c.r; colors[i + 1] = c.g; colors[i + 2] = c.b
    }
    starsGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    starsGeom.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    const stars = new THREE.Points(starsGeom, new THREE.PointsMaterial({ size: 1.2, vertexColors: true, sizeAttenuation: true }))
    scene.add(stars)

    // Controls
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.05
    controls.enablePan = true
    controls.minDistance = 2
    controls.maxDistance = 500
    controlsRef.current = controls

    let hasFocus = true
    const visibilityHandler = () => { hasFocus = !document.hidden }
    const focusHandler = () => { hasFocus = true }
    const blurHandler = () => { hasFocus = false }
    document.addEventListener('visibilitychange', visibilityHandler)
    window.addEventListener('focus', focusHandler)
    window.addEventListener('blur', blurHandler)

    const animate = () => {
      controls.update()
      // If following a moving selection (planet/moon), keep camera locked to it
      if (followActiveRef.current && selectedRef.current) {
        const mesh = meshesRef.current.find(m => (m.userData as any).id === selectedRef.current)
        if (mesh) {
          const target = mesh.position
          // Keep the tracked object at the center; let the user freely rotate/zoom around it
          if (controlsRef.current?.target) controlsRef.current.target.lerp(target, 0.35)
          onPosRef.current?.([target.x, target.y, target.z])
        }
      }
      // update crt time
      const pass = crtPassRef.current as any
      if (pass && pass.material && pass.material.uniforms && pass.material.uniforms.time) {
        pass.material.uniforms.time.value = performance.now() * 0.001
      }
      if (hasFocus) {
        composerRef.current?.render()
      }
      requestAnimationFrame(animate)
    }
    animate()

    const onResize = () => {
      const w = mount.clientWidth || 800
      const h = mount.clientHeight || 500
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
      composerRef.current?.setSize(w, h)
      const pass = crtPassRef.current as any
      if (pass && pass.material && pass.material.uniforms && pass.material.uniforms.resolution) {
        pass.material.uniforms.resolution.value.set(w, h)
      }
    }
    const onMouseMove = (ev: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect()
      mouse.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1
      mouse.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(mouse, camera)
      const intersects = raycaster.intersectObjects(meshesRef.current, false)
      if (intersects.length > 0) {
        const picked = intersects.find(h => ((h.object as any).userData?.kind || '') !== 'Namespace') || intersects[0]
        const first = picked.object as THREE.Mesh
        const info = first.userData as HoverInfo
        onHoverRef.current?.(info, { x: ev.clientX, y: ev.clientY })
      } else {
        onHoverRef.current?.(null, { x: ev.clientX, y: ev.clientY })
      }
    }
    const onClick = (ev: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect()
      mouse.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1
      mouse.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(mouse, camera)
      const intersects = raycaster.intersectObjects(meshesRef.current, false)
      if (intersects.length > 0) {
        const picked = intersects.find(h => ((h.object as any).userData?.kind || '') !== 'Namespace') || intersects[0]
        const first = picked.object as THREE.Mesh
        const info = first.userData as HoverInfo
        onSelectRef.current?.(info.id)
        // auto focus the camera on select (smooth)
        const k = (first.userData as any)?.kind
        smoothFocus(first.position, k === 'Namespace' ? 110 : 10)
        // enable follow for moving bodies (pods/containers)
        if (k === 'Pod' || k === 'Container') {
          followActiveRef.current = true
        } else {
          followActiveRef.current = false
        }
      } else {
        onSelectRef.current?.(null)
        // reset camera smoothly
        smoothFocus(new THREE.Vector3(0, 0, 0), 110)
        followActiveRef.current = false
      }
    }
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'r' || ev.key === 'R') {
        camera.position.set(0, 45, 110)
        controlsRef.current?.target.set(0, 0, 0)
        followActiveRef.current = false
        followOffsetRef.current = null
      }
      if ((ev.key === 'f' || ev.key === 'F') && selectedRef.current) {
        const mesh = meshesRef.current.find(m => (m.userData as any).id === selectedRef.current)
        if (mesh) {
          smoothFocus(mesh.position, 10)
          const k = (mesh.userData as any)?.kind
          if (k === 'Pod' || k === 'Container') {
            followActiveRef.current = true
          } else {
            followActiveRef.current = false
          }
        }
      }
    }
    window.addEventListener('resize', onResize)
    renderer.domElement.addEventListener('mousemove', onMouseMove)
    renderer.domElement.addEventListener('dblclick', onClick)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('resize', onResize)
      renderer.domElement.removeEventListener('mousemove', onMouseMove)
      renderer.domElement.removeEventListener('dblclick', onClick)
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('visibilitychange', visibilityHandler)
      window.removeEventListener('focus', focusHandler)
      window.removeEventListener('blur', blurHandler)
      mount.removeChild(renderer.domElement)
      composerRef.current?.dispose?.()
      renderer.dispose()
    }
  }, [camera, renderer, scene, mouse, raycaster])

  // Focus when selection changes via UI navigation
  useEffect(() => {
    if (!selectedId) {
      // Reset camera smoothly to cluster overview when selection is cleared
      smoothFocus(new THREE.Vector3(0, 0, 0), 110, 800)
      followActiveRef.current = false
      return
    }
    const mesh = meshesRef.current.find(m => (m.userData as any).id === selectedId)
    if (mesh) {
      const k = (mesh.userData as any)?.kind
      smoothFocus(mesh.position, k === 'Namespace' ? 110 : 10, 800)
      followActiveRef.current = k === 'Pod' || k === 'Container'
      onPosRef.current?.([mesh.position.x, mesh.position.y, mesh.position.z])
    }
  }, [selectedId])

  // FPS meter (smoothed, reported ~1x/sec)
  useEffect(() => {
    let rafId: number | null = null
    let last = performance.now()
    let frames = 0
    let acc = 0
    const loop = () => {
      const now = performance.now()
      const dt = now - last
      last = now
      frames += 1
      acc += dt
      if (acc >= 1000) {
        const fps = Math.round((frames * 1000) / acc)
        onFPSRef.current?.(fps)
        frames = 0
        acc = 0
      }
      rafId = requestAnimationFrame(loop)
    }
    rafId = requestAnimationFrame(loop)
    return () => { if (rafId) cancelAnimationFrame(rafId) }
  }, [])

  // Relayout when snapshot sequence changes (diff-based, cached)
  useEffect(() => {
    if (!snapshot) return
    const snap = snapshot

    const disposeMesh = (m: THREE.Mesh) => {
      scene.remove(m)
      m.geometry?.dispose?.()
      const mat = m.material as any
      if (Array.isArray(mat)) mat.forEach((mm: THREE.Material) => mm.dispose())
      else if (mat?.dispose) mat.dispose()
    }

    // Compute helper ranges
    let minCPU = Infinity, maxCPU = -Infinity, minMem = Infinity, maxMem = -Infinity
    for (const n of snap.nodes) {
      const cpu = n.metrics?.cpu_m
      const mem = n.metrics?.mem_mb
      if (typeof cpu === 'number') { minCPU = Math.min(minCPU, cpu); maxCPU = Math.max(maxCPU, cpu) }
      if (typeof mem === 'number') { minMem = Math.min(minMem, mem); maxMem = Math.max(maxMem, mem) }
    }
    if (!isFinite(minCPU)) { minCPU = 0; maxCPU = 1 }
    if (!isFinite(minMem)) { minMem = 0; maxMem = 1 }
    const scale01 = (v: number, min: number, max: number) => max <= min ? 0.5 : Math.min(1, Math.max(0, (v - min) / (max - min)))

    // Namespace centers and per-namespace star placement
    const namespaces = Array.from(new Set(snap.nodes.map(n => n.ns || 'default'))).sort()
    const nsCenter = new Map<string, THREE.Vector3>()
    nsTiltMapRef.current.clear()
    {
      const phiNS = Math.PI * (3 - Math.sqrt(5))
      const armNS = 260
      for (let i = 0; i < namespaces.length; i++) {
        const ns = namespaces[i]
        const ang = i * phiNS
        const r = armNS * Math.sqrt(i + 1)
        const y = (rand01(hash32(ns), 11) - 0.5) * 240
        nsCenter.set(ns, new THREE.Vector3(r * Math.cos(ang), y, r * Math.sin(ang)))
        const tiltX = (rand01(hash32(ns), 19) - 0.5) * 0.5 // ~±14°
        const tiltZ = (rand01(hash32(ns), 23) - 0.5) * 0.5
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(tiltX, 0, tiltZ))
        nsTiltMapRef.current.set(ns, q)
      }
    }

    // Slight clustering of deployments within a namespace (denser local groups)
    const deploymentsByNs = new Map<string, any[]>()
    for (const d of snap.nodes.filter(n => n.kind === 'Deployment') as any[]) {
      const arr = deploymentsByNs.get(d.ns || 'default') || []
      arr.push(d)
      deploymentsByNs.set(d.ns || 'default', arr)
    }
    const idToStarPosition = new Map<string, THREE.Vector3>()
    const phi = Math.PI * (3 - Math.sqrt(5))
    const arm = 48
    for (const [ns, arr] of deploymentsByNs) {
      const center = nsCenter.get(ns) || new THREE.Vector3()
      const tiltQ = nsTiltMapRef.current.get(ns)
      arr.sort((a: any, b: any) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      for (let i = 0; i < arr.length; i++) {
        const n = arr[i]
        const r = arm * Math.sqrt(i + 1)
        const ang = i * phi
        // clumpy jitter to create local clusters
        const jitterR = 6 + (hash32(n.id) % 6)
        const jitterA = (hash32(n.id + '|j') % 360) * (Math.PI / 180)
        const local = new THREE.Vector3(
          r * Math.cos(ang) + Math.cos(jitterA) * jitterR,
          (rand01(hash32(n.id), 7) - 0.5) * 60,
          r * Math.sin(ang) + Math.sin(jitterA) * jitterR,
        )
        if (tiltQ) local.applyQuaternion(tiltQ)
        const pos = new THREE.Vector3(center.x + local.x, center.y + local.y, center.z + local.z)
        idToStarPosition.set(n.id, pos)
      }
    }

    // Orphan pods (no ownerId) placement within namespace, safely away from systems
    const orphansByNs = new Map<string, any[]>()
    for (const p of snap.nodes.filter(n => n.kind === 'Pod' && !n.ownerId) as any[]) {
      const ns = p.ns || 'default'
      const arr = orphansByNs.get(ns) || []
      arr.push(p)
      orphansByNs.set(ns, arr)
    }
    const idToOrphanPosition = new Map<string, THREE.Vector3>()
    for (const [ns, arr] of orphansByNs) {
      const center = nsCenter.get(ns) || new THREE.Vector3()
      const tiltQ = nsTiltMapRef.current.get(ns)
      // Estimate max star spread to place orphans outside systems
      let maxStarRadius = 0
      const stars = (deploymentsByNs.get(ns) || []) as any[]
      for (const d of stars) {
        const p = idToStarPosition.get(d.id)
        if (!p) continue
        const r = p.clone().sub(center).length()
        if (r > maxStarRadius) maxStarRadius = r
      }
      const baseRadius = Math.max(20, maxStarRadius + 24) // margin away from systems
      const phiO = Math.PI * (3 - Math.sqrt(5))
      // Deterministic order for stable layout
      arr.sort((a: any, b: any) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      for (let i = 0; i < arr.length; i++) {
        const pod = arr[i]
        const seed = hash32(pod.id)
        const ang = i * phiO + (seed % 360) * (Math.PI / 180)
        const jitter = 2 + (seed % 3) // small radial jitter
        const r = baseRadius + jitter
        const y = (rand01(seed, 17) - 0.5) * 8
        const local = new THREE.Vector3(Math.cos(ang) * r, y, Math.sin(ang) * r)
        if (tiltQ) local.applyQuaternion(tiltQ)
        const pos = new THREE.Vector3(center.x + local.x, center.y + local.y, center.z + local.z)
        idToOrphanPosition.set(pod.id, pos)
      }
    }

    const deploymentsSorted = [...(snap.nodes.filter(n => n.kind === 'Deployment') as any[])]
      .sort((a: any, b: any) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

    // Prepare owners map for planets
    const ownerIds = new Set(deploymentsSorted.map((n: any) => n.id))
    // Upsert stars
    const desiredStars = new Set(ownerIds)
    for (const id of desiredStars) {
      const n = snap.nodes.find(x => x.id === id)!
      const mem01 = scale01(n.metrics?.mem_mb ?? 0, minMem, maxMem)
      let starRec = starMapRef.current.get(id)
      if (!starRec) {
        const star = new THREE.Mesh(new THREE.SphereGeometry((1.0 + mem01) * 5.0, 24, 24), new THREE.MeshStandardMaterial({ color: 0xffe066, emissive: 0xffc300, emissiveIntensity: 1.0 }))
        const pos = idToStarPosition.get(id) || new THREE.Vector3()
        star.position.copy(pos)
        star.userData = { id, name: n.name, kind: n.kind, ns: n.ns, baseColor: 0xffe066, starSize: (1.0 + mem01) * 5.0 }
        const light = new THREE.PointLight(0xfff1c0, 3.2 + mem01 * 1.6, 120 + mem01 * 60, 0.8)
        light.castShadow = true
        light.shadow.mapSize.set(512, 512)
        light.shadow.bias = -0.0003
        light.shadow.camera.near = 0.1
        light.shadow.camera.far = 160
        star.add(light)
        const glow = new THREE.Mesh(new THREE.SphereGeometry(((1.0 + mem01) * 5.0) * 1.5, 16, 16), new THREE.MeshBasicMaterial({ color: 0xffe6a3, transparent: true, opacity: 0.21, blending: THREE.AdditiveBlending, depthWrite: false }))
        glow.position.copy(star.position)
        ;(glow.userData as any).isStarGlow = true
        ;(glow.userData as any).baseScale = 1.0
        ;(glow.userData as any).amplitude = 0.22
        ;(glow.userData as any).phase = rand01(hash32(id), 33) * Math.PI * 2
        ;(glow.userData as any).speed = 0.35 + rand01(hash32(id), 71) * 0.8
        ;(glow.userData as any).opacityBase = 0.26
        scene.add(star); scene.add(glow)
        starMapRef.current.set(id, { star, light, glow })
        // include for raycasting/selection
        meshesRef.current.push(star)
      } else {
        const p = idToStarPosition.get(id)
        if (p) starRec.star.position.copy(p)
        ;(starRec.star.userData as any).name = n.name
        // update light shadow map size in case config changed
        starRec.light.shadow.mapSize.set(512, 512)
      }
    }
    // Remove stale stars
    for (const [id, rec] of Array.from(starMapRef.current.entries())) {
      if (!desiredStars.has(id)) {
        const c = (missingStarSeqsRef.current.get(id) || 0) + 1
        missingStarSeqsRef.current.set(id, c)
        if (c >= 2) { disposeMesh(rec.star); disposeMesh(rec.glow); starMapRef.current.delete(id); missingStarSeqsRef.current.delete(id) }
      } else {
        missingStarSeqsRef.current.delete(id)
      }
    }

    // Namespace bounding boxes with pickable centers (include orphans in sizing)
    const desiredNamespaces = new Set(namespaces)
    for (const ns of desiredNamespaces) {
      const center = nsCenter.get(ns) || new THREE.Vector3()
      const stars = (deploymentsByNs.get(ns) || []) as any[]
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, minY = Infinity, maxY = -Infinity
      for (const d of stars) {
        const p = idToStarPosition.get(d.id)
        if (!p) continue
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x)
        minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z)
        minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y)
      }
      // Include orphan pod positions for sizing
      const orphans = (orphansByNs.get(ns) || []) as any[]
      for (const o of orphans) {
        const p = idToOrphanPosition.get(o.id)
        if (!p) continue
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x)
        minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z)
        minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y)
      }
      if (!isFinite(minX)) { minX = center.x - 20; maxX = center.x + 20; minZ = center.z - 20; maxZ = center.z + 20; minY = center.y - 10; maxY = center.y + 10 }
      const pad = 40
      const boxCenter = new THREE.Vector3((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2)
      const sizeX = Math.max(60, (maxX - minX) + pad)
      const sizeZ = Math.max(60, (maxZ - minZ) + pad)
      const sizeY = Math.max(60, (maxY - minY) + 30)
      const prev = nsBoxMapRef.current.get(ns)
      if (!prev) {
        const boxGeo = new THREE.BoxGeometry(sizeX, sizeY, sizeZ)
        const pickGeo = new THREE.BoxGeometry(sizeX, sizeY, sizeZ)
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(boxGeo), new THREE.LineBasicMaterial({ color: 0xff3355, transparent: true, opacity: 0.5 }))
        const fill = new THREE.Mesh(boxGeo, new THREE.MeshBasicMaterial({ color: 0xff3355, transparent: true, opacity: 0.05, depthWrite: false }))
        const pick = new THREE.Mesh(pickGeo, new THREE.MeshBasicMaterial({ visible: false, transparent: true, opacity: 0 }))
        edges.position.copy(boxCenter); fill.position.copy(boxCenter); pick.position.copy(boxCenter)
        pick.userData = { id: `ns:${ns}`, name: ns, kind: 'Namespace', baseColor: 0xff3355 }
        scene.add(fill); scene.add(edges); scene.add(pick)
        nsBoxMapRef.current.set(ns, { center: boxCenter.clone(), edges, pick, fill })
        meshesRef.current.push(pick)
      } else {
        const boxGeo = new THREE.BoxGeometry(sizeX, sizeY, sizeZ)
        const pickGeo = new THREE.BoxGeometry(sizeX, sizeY, sizeZ)
        prev.edges.geometry.dispose(); (prev.edges as any).geometry = new THREE.EdgesGeometry(boxGeo)
        if (prev.fill) { prev.fill.geometry.dispose(); (prev.fill as any).geometry = boxGeo }
        prev.pick.geometry.dispose(); (prev.pick as any).geometry = pickGeo
        prev.center.copy(boxCenter)
        prev.edges.position.copy(boxCenter); prev.fill?.position.copy(boxCenter); prev.pick.position.copy(boxCenter)
        // if namespace is focused, disable picking to allow selecting interior objects
        const isNsFocused = selectedRef.current === `ns:${ns}`
        ;(prev.pick.material as THREE.Material & { opacity?: number }).opacity = isNsFocused ? 0 : 0
        prev.pick.visible = !isNsFocused
      }
    }
    for (const [ns, rec] of Array.from(nsBoxMapRef.current.entries())) {
      if (!desiredNamespaces.has(ns)) {
        scene.remove(rec.edges); rec.edges.geometry.dispose(); (rec.edges.material as THREE.Material).dispose()
        if (rec.fill) { scene.remove(rec.fill); rec.fill.geometry.dispose(); (rec.fill.material as THREE.Material).dispose() }
        scene.remove(rec.pick); rec.pick.geometry.dispose(); (rec.pick.material as THREE.Material).dispose()
        nsBoxMapRef.current.delete(ns)
      }
    }

    // Pods by owner, stable order by id
    const podsByOwner = new Map<string, { podIds: string[]; pods: any[] }>()
    for (const p of snap.nodes.filter(n => n.kind === 'Pod')) {
      const key = p.ownerId || '__orphans__'
      const e = podsByOwner.get(key) || { podIds: [], pods: [] as any[] }
      e.podIds.push(p.id); e.pods.push(p as any)
      podsByOwner.set(key, e)
    }
    for (const e of podsByOwner.values()) {
      const zipped = e.pods.map((p, i) => p)
      zipped.sort((a: any, b: any) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      e.pods = zipped
      e.podIds = zipped.map((p: any) => p.id)
    }

    // Upsert planets
    const desiredPlanets = new Set<string>(snap.nodes.filter(n => n.kind === 'Pod').map(n => n.id))
    for (const pod of snap.nodes.filter(n => n.kind === 'Pod') as any[]) {
      const owner = pod.ownerId ? starMapRef.current.get(pod.ownerId) : undefined
      const mem01 = scale01(pod.metrics?.mem_mb ?? 0, minMem, maxMem)
      const planetRadiusBase = 0.35 + mem01 * 0.5
      const planetRadius = planetRadiusBase * 3.0
      let planet = planetMapRef.current.get(pod.id)
      if (!planet) {
        planet = new THREE.Mesh(new THREE.SphereGeometry(planetRadius, 22, 22), new THREE.MeshStandardMaterial({ color: 0x71c7ec }))
        planet.castShadow = true; planet.receiveShadow = true
        planet.userData = { id: pod.id, name: pod.name, kind: 'Pod', ns: pod.ns, baseColor: 0x71c7ec }
        scene.add(planet)
        planetMapRef.current.set(pod.id, planet)
        meshesRef.current.push(planet)
      }
      // Set orbit params deterministically
      let center = new THREE.Vector3(0, 0, 0)
      let radius = 4.0
      if (owner?.star && pod.ownerId) {
        const sib = podsByOwner.get(pod.ownerId)
        const idx = sib ? sib.podIds.indexOf(pod.id) : 0
        const band = 1 + (idx % 3)
        const ownerStarSize = ((owner.star.userData as any).starSize ?? 5.0) as number
        radius = ownerStarSize + 4.0 + band * (2.5 + planetRadius * 0.9) + planetRadius
        center = owner.star.position
        const theta = (idx / Math.max(sib?.podIds.length || 1, 1)) * Math.PI * 2
        const ns = (owner.star.userData as any).ns || 'default'
        const tiltQ = nsTiltMapRef.current.get(ns)
        const local = new THREE.Vector3(Math.cos(theta) * radius, 0, Math.sin(theta) * radius)
        if (tiltQ) local.applyQuaternion(tiltQ)
        planet.position.set(center.x + local.x, center.y + local.y, center.z + local.z)
        ;(planet as any).isPlanet = true
        ;(planet as any).orbitCenter = owner.star
        ;(planet as any).orbitRadius = radius
        ;(planet as any).orbitSpeed = 0.1 + scale01(pod.metrics?.cpu_m ?? 0, minCPU, maxCPU) * 0.4 + (band * 0.02)
        ;(planet as any).orbitTilt = tiltQ || null
      } else {
        // Orphan pod: place statically within namespace
        const pos = idToOrphanPosition.get(pod.id)
        if (pos) {
          planet.position.copy(pos)
        }
        ;(planet as any).isPlanet = true
        ;(planet as any).orbitCenter = null
        ;(planet as any).orbitRadius = 0
        ;(planet as any).orbitSpeed = 0
        ;(planet as any).orbitTilt = null
      }
    }
    // Remove stale planets
    for (const [id, m] of Array.from(planetMapRef.current.entries())) {
      if (!desiredPlanets.has(id)) {
        const c = (missingPlanetSeqsRef.current.get(id) || 0) + 1
        missingPlanetSeqsRef.current.set(id, c)
        if (c >= 2) { disposeMesh(m); planetMapRef.current.delete(id); const i = meshesRef.current.indexOf(m); if (i >= 0) meshesRef.current.splice(i, 1); missingPlanetSeqsRef.current.delete(id) }
      } else {
        missingPlanetSeqsRef.current.delete(id)
      }
    }

    // Upsert moons
    const desiredMoons = new Set<string>()
    for (const pod of snap.nodes.filter(n => n.kind === 'Pod') as any[]) {
      const planet = planetMapRef.current.get(pod.id)
      if (!planet) continue
      const mem01 = scale01(pod.metrics?.mem_mb ?? 0, minMem, maxMem)
      const planetRadiusBase = 0.35 + mem01 * 0.5
      const planetRadius = planetRadiusBase * 3.0
      const containers = pod.containers || []
      for (let i = 0; i < containers.length; i++) {
        const cname = String(containers[i]?.name ?? `c${i}`)
        const key = `${pod.id}/c/${cname}`
        desiredMoons.add(key)
        const moonSizeBase = Math.max(0.12, planetRadiusBase * 0.35)
        const moonSize = moonSizeBase * 1.5
        let moon = moonMapRef.current.get(key)
        if (!moon) {
          moon = new THREE.Mesh(new THREE.SphereGeometry(moonSize, 16, 16), new THREE.MeshStandardMaterial({ color: 0x9aa6b2 }))
          moon.castShadow = true; moon.receiveShadow = true
          moon.userData = { id: key, name: cname, kind: 'Container', ns: pod.ns, podName: pod.name }
          scene.add(moon); moonMapRef.current.set(key, moon); meshesRef.current.push(moon)
        }
        const moonOrbitBase = Math.max(1.7, planetRadius * 1.25)
        const moonOrbit = moonOrbitBase + 0.6 * i
        moon.position.copy(planet.position.clone().add(new THREE.Vector3(moonOrbit, 0.12, 0)))
        ;(moon as any).isMoon = true
        ;(moon as any).orbitCenter = planet
        ;(moon as any).orbitRadius = moonOrbit
        ;(moon as any).orbitSpeed = 0.4 + 0.12 * i
        ;(moon as any).orbitTilt = (planet as any).orbitTilt || null
      }
    }
    for (const [key, m] of Array.from(moonMapRef.current.entries())) {
      if (!desiredMoons.has(key)) {
        const c = (missingMoonSeqsRef.current.get(key) || 0) + 1
        missingMoonSeqsRef.current.set(key, c)
        if (c >= 2) { disposeMesh(m); moonMapRef.current.delete(key); const i = meshesRef.current.indexOf(m); if (i >= 0) meshesRef.current.splice(i, 1); missingMoonSeqsRef.current.delete(key) }
      } else {
        missingMoonSeqsRef.current.delete(key)
      }
    }
    // Throttled animation
    const start = performance.now()
    let lastUpdateMs = 0
    const tick = () => {
      const nowMs = performance.now() - start
      const shouldUpdate = nowMs - lastUpdateMs >= UPDATE_INTERVAL_MS
      const t = nowMs / 1000
      if (shouldUpdate) {
        lastUpdateMs = nowMs
        for (const obj of meshesRef.current) {
          if ((obj as any).isPlanet && (obj as any).orbitCenter) {
          const centerStar = (obj as any).orbitCenter as THREE.Mesh
          const r = (obj as any).orbitRadius as number
          const s = (obj as any).orbitSpeed as number
          const tiltQ = (obj as any).orbitTilt as THREE.Quaternion | null
          const local = new THREE.Vector3(Math.cos(t * s) * r, 0, Math.sin(t * s) * r)
          if (tiltQ) local.applyQuaternion(tiltQ)
          obj.position.set(centerStar.position.x + local.x, centerStar.position.y + local.y, centerStar.position.z + local.z)
          }
          if ((obj as any).isMoon) {
          const center = (obj as any).orbitCenter as THREE.Mesh
          const r = (obj as any).orbitRadius as number
          const s = (obj as any).orbitSpeed as number
          const tiltQ = (obj as any).orbitTilt as THREE.Quaternion | null
          const local = new THREE.Vector3(Math.cos(t * s) * r, 0.05 * Math.sin(t * s * 2), Math.sin(t * s) * r)
          if (tiltQ) local.applyQuaternion(tiltQ)
          obj.position.set(center.position.x + local.x, center.position.y + local.y, center.position.z + local.z)
          }
        }
        for (const glow of starGlowsRef.current) {
          const u = glow.userData as any
          const osc = 1.0 + u.amplitude * Math.sin(t * u.speed * 2.0 * Math.PI + u.phase)
          glow.scale.setScalar(u.baseScale * osc)
          const mat = glow.material as THREE.Material & { opacity?: number }
          if (mat && 'opacity' in mat) {
            const a = (osc - 1.0) / Math.max(0.0001, u.amplitude)
            ;(mat as any).opacity = u.opacityBase * (0.85 + 0.25 * a)
          }
        }
        for (const overlay of statusOverlaysRef.current) {
          const u = overlay.userData as any
          const center = u.center as THREE.Mesh
          if (center) overlay.position.copy(center.position)
          const osc = 1.0 + u.amplitude * Math.sin(t * u.speed * 2.0 * Math.PI + u.phase)
          overlay.scale.setScalar(u.baseScale * osc)
          const mat = overlay.material as THREE.Material & { opacity?: number }
          if (mat && 'opacity' in mat) {
            let base = u.status === 'crashloopbackoff' ? 0.32 : 0.26
            if (u.status === 'crashloopbackoff') { base *= 0.8 + 0.4 * (0.5 + 0.5 * Math.sin(t * 20 + u.phase)); if (Math.random() < 0.05) base *= 0.5 }
            ;(mat as any).opacity = base
          }
          if (u.status === 'crashloopbackoff') { const j = 1.0 + 0.02 * (Math.random() - 0.5); overlay.scale.multiplyScalar(j) }
        }
      }
      orbitRAFRef.current = requestAnimationFrame(tick)
    }
    orbitRAFRef.current = requestAnimationFrame(tick)

    return () => {
      if (orbitRAFRef.current !== null) { cancelAnimationFrame(orbitRAFRef.current); orbitRAFRef.current = null }
      // no mass dispose here; we remove only via diff logic above to avoid wipes
    }
  }, [snapshot ? snapshot.seq : 0])

  // Lightweight updates on status/metrics without relayout
  const statusOverlayMapRef = useRef<Map<string, THREE.Mesh>>(new Map())
  useEffect(() => {
    if (!snapshot) return
    const idToNode = new Map(snapshot.nodes.map(n => [n.id, n]))
    for (const mesh of meshesRef.current) {
      const id = (mesh.userData as any)?.id as string | undefined
      if (!id) continue
      const node = idToNode.get(id)
      if (!node) continue
      if ((mesh.userData as any)?.kind !== 'Pod') continue
      const mat = mesh.material as THREE.MeshStandardMaterial
      if (!mat) continue
      let phase = (node as any).phase as string | undefined
      if (typeof phase === 'string') phase = phase.toLowerCase()
      ;(mesh.userData as any).phase = phase
      // Pending dimming
      if (phase === 'pending') { mat.transparent = true; mat.opacity = 0.55 }
      else { mat.opacity = 1.0; mat.transparent = false }

      const existing = statusOverlayMapRef.current.get(id)
      const needsOverlay = !!(phase && (phase === 'terminating' || phase === 'crashloopbackoff'))
      if (needsOverlay && !existing) {
        const r = (mesh.geometry as THREE.SphereGeometry).parameters.radius as number
        const pulse = new THREE.Mesh(new THREE.SphereGeometry(r * 1.35, 16, 16), new THREE.MeshBasicMaterial({ color: 0xff3344, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false }))
        ;(pulse.userData as any).status = phase
        ;(pulse.userData as any).center = mesh
        ;(pulse.userData as any).baseScale = 1.0
        ;(pulse.userData as any).amplitude = phase === 'terminating' ? 0.22 : 0.28
        ;(pulse.userData as any).speed = phase === 'terminating' ? 1.1 : 2.0
        ;(pulse.userData as any).phase = rand01(hash32(id), 123) * Math.PI * 2
        scene.add(pulse)
        statusOverlaysRef.current.push(pulse)
        statusOverlayMapRef.current.set(id, pulse)
      } else if (!needsOverlay && existing) {
        scene.remove(existing)
        existing.geometry.dispose()
        ;(existing.material as THREE.Material).dispose()
        statusOverlayMapRef.current.delete(id)
        const arr = statusOverlaysRef.current
        const idx = arr.indexOf(existing)
        if (idx >= 0) arr.splice(idx, 1)
      } else if (needsOverlay && existing) {
        ;(existing.userData as any).status = phase
      }
    }
  }, [snapshot])

  // Update highlight without relayout
  useEffect(() => {
    meshesRef.current.forEach(m => {
      const mat = (m.material as THREE.MeshStandardMaterial)
      if (!mat) return
      const base = (m.userData?.baseColor as number) || (m.userData?.kind === 'Deployment' ? 0xffe066 : 0x71c7ec)
      if (selectedId && m.userData?.id === selectedId) mat.color.setHex(0xffc107)
      else mat.color.setHex(base)
    })
  }, [selectedId])

  return <div ref={mountRef} style={{ width: '100%', height: 500 }} />
}


