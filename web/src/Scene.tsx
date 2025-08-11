import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { Snapshot } from './types'

type HoverInfo = { id: string; name?: string; kind?: string; ns?: string; phase?: string }

export default function Scene({ snapshot, onHover, onSelect, selectedId, onSelectedPosition }: { snapshot: Snapshot | null; onHover?: (info: HoverInfo | null, screen: { x: number, y: number }) => void; onSelect?: (id: string | null) => void; selectedId?: string | null; onSelectedPosition?: (pos: [number, number, number]) => void }) {
  const mountRef = useRef<HTMLDivElement | null>(null)

  const renderer = useMemo(() => new THREE.WebGLRenderer({ antialias: true }), [])
  const scene = useMemo(() => new THREE.Scene(), [])
  const camera = useMemo(() => new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 2000), [])
  const raycaster = useMemo(() => new THREE.Raycaster(), [])
  const mouse = useMemo(() => new THREE.Vector2(), [])
  const meshesRef = useRef<THREE.Mesh[]>([])
  const controlsRef = useRef<any>(null)
  const onHoverRef = useRef<typeof onHover>()
  const onSelectRef = useRef<typeof onSelect>()
  const selectedRef = useRef<string | null>(null)
  const followOffsetRef = useRef<THREE.Vector3 | null>(null)
  const followActiveRef = useRef<boolean>(false)
  const onPosRef = useRef<typeof onSelectedPosition>()
  onHoverRef.current = onHover
  onSelectRef.current = onSelect
  onPosRef.current = onSelectedPosition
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

  useEffect(() => {
    if (!mountRef.current) return
    const mount = mountRef.current
    const width = mount.clientWidth || 800
    const height = mount.clientHeight || 500
    camera.aspect = width / height
    camera.position.set(0, 15, 28)
    camera.lookAt(0, 0, 0)
    camera.updateProjectionMatrix()

    renderer.setSize(width, height)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    mount.appendChild(renderer.domElement)

    // Lights
    scene.add(new THREE.AmbientLight(0xffffff, 0.7))
    const dir = new THREE.DirectionalLight(0xffffff, 0.5)
    dir.position.set(10, 20, 10)
    scene.add(dir)

    // Starfield background
    const starsGeom = new THREE.BufferGeometry()
    const starCount = 1200
    const positions = new Float32Array(starCount * 3)
    for (let i = 0; i < starCount * 3; i += 3) {
      const r = 500
      positions[i] = (Math.random() - 0.5) * r
      positions[i + 1] = (Math.random() - 0.5) * r
      positions[i + 2] = (Math.random() - 0.5) * r
    }
    starsGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const stars = new THREE.Points(starsGeom, new THREE.PointsMaterial({ color: 0x8899ff, size: 0.7 }))
    scene.add(stars)

    // Controls
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.05
    controls.enablePan = true
    controls.minDistance = 2
    controls.maxDistance = 500
    controlsRef.current = controls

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
      renderer.render(scene, camera)
      requestAnimationFrame(animate)
    }
    animate()

    const onResize = () => {
      const w = mount.clientWidth || 800
      const h = mount.clientHeight || 500
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
    }
    const onMouseMove = (ev: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect()
      mouse.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1
      mouse.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(mouse, camera)
      const intersects = raycaster.intersectObjects(meshesRef.current, false)
      if (intersects.length > 0) {
        const first = intersects[0].object as THREE.Mesh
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
        const first = intersects[0].object as THREE.Mesh
        const info = first.userData as HoverInfo
        onSelectRef.current?.(info.id)
        // auto focus the camera on select (smooth)
        smoothFocus(first.position, 10)
        // enable follow for moving bodies (pods/containers)
        const k = (first.userData as any)?.kind
        if (k === 'Pod' || k === 'Container') {
          followActiveRef.current = true
        } else {
          followActiveRef.current = false
        }
      } else {
        onSelectRef.current?.(null)
        // reset camera smoothly
        smoothFocus(new THREE.Vector3(0, 0, 0), 28)
        followActiveRef.current = false
      }
    }
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'r' || ev.key === 'R') {
        camera.position.set(0, 15, 28)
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
      mount.removeChild(renderer.domElement)
      renderer.dispose()
    }
  }, [camera, renderer, scene, mouse, raycaster])

  // Focus when selection changes via UI navigation
  useEffect(() => {
    if (!selectedId) {
      // Reset camera smoothly to cluster overview when selection is cleared
      smoothFocus(new THREE.Vector3(0, 0, 0), 28, 800)
      followActiveRef.current = false
      return
    }
    const mesh = meshesRef.current.find(m => (m.userData as any).id === selectedId)
    if (mesh) {
      smoothFocus(mesh.position, 10, 800)
      const k = (mesh.userData as any)?.kind
      followActiveRef.current = k === 'Pod' || k === 'Container'
      onPosRef.current?.([mesh.position.x, mesh.position.y, mesh.position.z])
    }
  }, [selectedId])

  useEffect(() => {
    // Layout: solar systems
    if (!snapshot) return
    // Remove previous node meshes
    meshesRef.current.forEach(m => scene.remove(m))
    meshesRef.current = []

    // Index by owner (Deployment: star; Pods: planets)
    const owners = new Map<string, { star?: THREE.Mesh, planets: THREE.Mesh[] }>()
    const getOwnerGroup = (ownerId: string) => {
      if (!owners.has(ownerId)) owners.set(ownerId, { planets: [] })
      return owners.get(ownerId)!
    }

    // Group pods by owner and list deployments
    const deployments = snapshot.nodes.filter(n => n.kind === 'Deployment')
    const podsByOwner = new Map<string, typeof snapshot.nodes>()
    for (const n of snapshot.nodes) {
      if (n.kind === 'Pod' && n.ownerId) {
        const arr = podsByOwner.get(n.ownerId) || []
        ;(arr as any).push(n)
        podsByOwner.set(n.ownerId, arr as any)
      }
    }

    // Compute global metric ranges for relative scaling
    let minCPU = Infinity, maxCPU = -Infinity, minMem = Infinity, maxMem = -Infinity
    for (const n of snapshot.nodes) {
      const cpu = n.metrics?.cpu_m
      const mem = n.metrics?.mem_mb
      if (typeof cpu === 'number') { minCPU = Math.min(minCPU, cpu); maxCPU = Math.max(maxCPU, cpu) }
      if (typeof mem === 'number') { minMem = Math.min(minMem, mem); maxMem = Math.max(maxMem, mem) }
    }
    if (!isFinite(minCPU)) { minCPU = 0; maxCPU = 1 }
    if (!isFinite(minMem)) { minMem = 0; maxMem = 1 }
    const scale01 = (v: number, min: number, max: number) => {
      if (max <= min) return 0.5
      return Math.min(1, Math.max(0, (v - min) / (max - min)))
    }

    // Place stars using a golden-angle spiral for consistent spacing
    const phi = Math.PI * (3 - Math.sqrt(5)) // ~2.399963
    const arm = 14 // radial spacing factor
    deployments.forEach((n, i) => {
      const mem01 = scale01(n.metrics?.mem_mb ?? 0, minMem, maxMem)
      const starSize = 1.0 + mem01 * 1.0 // 1.0 .. 2.0
      const geom = new THREE.SphereGeometry(starSize, 24, 24)
      const mat = new THREE.MeshStandardMaterial({ color: 0xffe066, emissive: 0xffc300, emissiveIntensity: 0.5 })
      const star = new THREE.Mesh(geom, mat)
      const r = arm * Math.sqrt(i + 1)
      const ang = i * phi
      const x = r * Math.cos(ang)
      const z = r * Math.sin(ang)
      const y = (rand01(hash32(n.id), 7) - 0.5) * 1.5
      star.position.set(x, y, z)
      star.userData = { id: n.id, name: n.name, kind: n.kind, ns: n.ns, baseColor: 0xffe066 }
      scene.add(star)
      meshesRef.current.push(star)
      owners.set(n.id, { star, planets: [] })
    })

    // Create planets (Pods) orbiting their owner star, otherwise place in a default ring
    const defaultCenter = new THREE.Vector3(0, 0, 0)
    const defaultPlanets: THREE.Mesh[] = []
    for (const n of snapshot.nodes) {
      if (n.kind !== 'Pod') continue
      const mem01 = scale01(n.metrics?.mem_mb ?? 0, minMem, maxMem)
      const planetRadius = 0.35 + mem01 * 0.5 // 0.35 .. 0.85
      const planetGeom = new THREE.SphereGeometry(planetRadius, 22, 22)
      const planetMat = new THREE.MeshStandardMaterial({ color: 0x71c7ec })
      const planet = new THREE.Mesh(planetGeom, planetMat)
      planet.userData = { id: n.id, name: n.name, kind: n.kind, ns: n.ns, baseColor: 0x71c7ec }
      let center = defaultCenter
      const h = hash32(n.id)
      const owner = n.ownerId ? owners.get(n.ownerId) : undefined
      let radius = 2.5
      // If multiple pods share same owner, space them across concentric orbits by index
      if (owner?.star && n.ownerId) {
        const siblings = podsByOwner.get(n.ownerId as string) as any[] | undefined
        const idx = siblings ? siblings.findIndex(p => p.id === n.id) : 0
        const band = 1 + (idx % 3) // up to 3 rings
        radius = 2.0 + band * 1.2 + planetRadius
        center = owner.star.position
        const theta = (idx / Math.max(siblings?.length || 1, 1)) * Math.PI * 2
        planet.position.set(center.x + Math.cos(theta) * radius, center.y, center.z + Math.sin(theta) * radius)
        ;(planet as any).isPlanet = true
        ;(planet as any).orbitCenter = owner.star // keep reference to star
        ;(planet as any).orbitRadius = radius
        ;(planet as any).orbitSpeed = 0.1 + scale01(n.metrics?.cpu_m ?? 0, minCPU, maxCPU) * 0.4 + (band * 0.02)
      }
      scene.add(planet)
      meshesRef.current.push(planet)
      if (center === defaultCenter) defaultPlanets.push(planet)

      // Moons: one per container (show container name on hover)
      const containers = n.containers || []
      for (let i = 0; i < containers.length; i++) {
        const c = containers[i]
        const moonSize = Math.max(0.12, planetRadius * 0.35)
        const moon = new THREE.Mesh(new THREE.SphereGeometry(moonSize, 16, 16), new THREE.MeshStandardMaterial({ color: 0x9aa6b2 }))
        moon.userData = { id: `${n.id}/c/${c.name}`, name: c.name, kind: 'Container', ns: n.ns, podName: n.name }
        moon.position.copy(planet.position.clone().add(new THREE.Vector3(0.5 + 0.22 * i + planetRadius * 0.2, 0.1, 0)))
        ;(moon as any).isMoon = true
        ;(moon as any).orbitCenter = planet
        ;(moon as any).orbitRadius = 0.5 + 0.22 * i + planetRadius * 0.2
        ;(moon as any).orbitSpeed = 0.4 + 0.12 * i
        scene.add(moon)
        meshesRef.current.push(moon)
      }
    }

    // Simple animation for planets and moons
    const start = performance.now()
    const tick = () => {
      const t = (performance.now() - start) / 1000
      for (const obj of meshesRef.current) {
        if ((obj as any).isPlanet) {
          const centerStar = (obj as any).orbitCenter as THREE.Mesh
          const r = (obj as any).orbitRadius as number
          const s = (obj as any).orbitSpeed as number
          obj.position.set(
            centerStar.position.x + Math.cos(t * s) * r,
            centerStar.position.y,
            centerStar.position.z + Math.sin(t * s) * r,
          )
        }
        if ((obj as any).isMoon) {
          const center = (obj as any).orbitCenter as THREE.Mesh
          const r = (obj as any).orbitRadius as number
          const s = (obj as any).orbitSpeed as number
          obj.position.set(
            center.position.x + Math.cos(t * s) * r,
            center.position.y + 0.1 * Math.sin(t * s * 2),
            center.position.z + Math.sin(t * s) * r,
          )
        }
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }, [snapshot, scene])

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


