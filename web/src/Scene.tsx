import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { Snapshot } from './types'

type HoverInfo = { id: string; name?: string; kind?: string; ns?: string; phase?: string }

export default function Scene({ snapshot, onHover, onSelect, selectedId }: { snapshot: Snapshot | null; onHover?: (info: HoverInfo | null, screen: { x: number, y: number }) => void; onSelect?: (id: string | null) => void; selectedId?: string | null }) {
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
  onHoverRef.current = onHover
  onSelectRef.current = onSelect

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
    const starCount = 800
    const positions = new Float32Array(starCount * 3)
    for (let i = 0; i < starCount * 3; i += 3) {
      const r = 400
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
      } else {
        onSelectRef.current?.(null)
      }
    }
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'r' || ev.key === 'R') {
        camera.position.set(0, 15, 28)
        controlsRef.current?.target.set(0, 0, 0)
      }
      if ((ev.key === 'f' || ev.key === 'F') && selectedId) {
        const mesh = meshesRef.current.find(m => (m.userData as any).id === selectedId)
        if (mesh) {
          controlsRef.current?.target.copy(mesh.position)
          const dir = new THREE.Vector3().subVectors(camera.position, controlsRef.current.target).normalize()
          camera.position.copy(mesh.position.clone().add(dir.multiplyScalar(10)))
        }
      }
    }
    window.addEventListener('resize', onResize)
    renderer.domElement.addEventListener('mousemove', onMouseMove)
    renderer.domElement.addEventListener('click', onClick)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('resize', onResize)
      renderer.domElement.removeEventListener('mousemove', onMouseMove)
      renderer.domElement.removeEventListener('click', onClick)
      window.removeEventListener('keydown', onKey)
      mount.removeChild(renderer.domElement)
      renderer.dispose()
    }
  }, [camera, renderer, scene, mouse, raycaster, selectedId])

  useEffect(() => {
    // Layout: galaxy rings by namespace
    if (!snapshot) return
    // Remove previous node meshes
    meshesRef.current.forEach(m => scene.remove(m))
    meshesRef.current = []

    const byNs = new Map<string, number>()
    for (const n of snapshot.nodes) {
      byNs.set(n.ns || 'default', (byNs.get(n.ns || 'default') || 0) + 1)
    }
    const namespaces = Array.from(byNs.keys())
    const baseRadius = 6
    namespaces.forEach((ns, ringIndex) => {
      const count = snapshot.nodes.filter(n => (n.ns || 'default') === ns).length
      const ringR = baseRadius + ringIndex * 4
      let k = 0
      for (const n of snapshot.nodes) {
        if ((n.ns || 'default') !== ns) continue
        const angle = (k / Math.max(count, 1)) * Math.PI * 2
        const x = Math.cos(angle) * ringR
        const z = Math.sin(angle) * ringR
        const y = ((ringIndex % 2) - 0.5) * 1.5
        const geom = new THREE.SphereGeometry(0.6, 24, 24)
        const mat = new THREE.MeshStandardMaterial({ color: (n.id === selectedId ? 0xffc107 : 0x4c6ef5) })
        const mesh = new THREE.Mesh(geom, mat)
        mesh.position.set(x, y, z)
        mesh.userData = { id: n.id, name: n.name, kind: n.kind, ns: n.ns }
        scene.add(mesh)
        meshesRef.current.push(mesh)
        k++
      }
    })
  }, [snapshot, scene, selectedId])

  return <div ref={mountRef} style={{ width: '100%', height: 500 }} />
}


