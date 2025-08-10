import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { Snapshot } from './types'

export default function Scene({ snapshot }: { snapshot: Snapshot | null }) {
  const mountRef = useRef<HTMLDivElement | null>(null)

  const renderer = useMemo(() => new THREE.WebGLRenderer({ antialias: true }), [])
  const scene = useMemo(() => new THREE.Scene(), [])
  const camera = useMemo(() => new THREE.PerspectiveCamera(60, 16/9, 0.1, 1000), [])

  useEffect(() => {
    if (!mountRef.current) return
    const mount = mountRef.current
    const width = mount.clientWidth || 800
    const height = mount.clientHeight || 500
    camera.aspect = width / height
    camera.position.set(0, 0, 20)
    camera.lookAt(0, 0, 0)
    camera.updateProjectionMatrix()

    renderer.setSize(width, height)
    mount.appendChild(renderer.domElement)

    const light = new THREE.AmbientLight(0xffffff, 0.9)
    scene.add(light)

    const animate = () => {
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
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      mount.removeChild(renderer.domElement)
      renderer.dispose()
    }
  }, [camera, renderer, scene])

  useEffect(() => {
    // simple layout: place nodes on a circle
    if (!snapshot) return
    // Clear previous meshes
    scene.children = scene.children.filter((obj: THREE.Object3D) => !(obj as any).isMesh)
    const count = snapshot.nodes.length || 1
    const radius = 8
    snapshot.nodes.forEach((n, i) => {
      const angle = (i / count) * Math.PI * 2
      const x = Math.cos(angle) * radius
      const y = Math.sin(angle) * radius
      const geom = new THREE.SphereGeometry(0.4, 16, 16)
      const mat = new THREE.MeshStandardMaterial({ color: 0x6699ff })
      const mesh = new THREE.Mesh(geom, mat)
      mesh.position.set(x, y, 0)
      mesh.userData = { id: n.id, name: n.name }
      scene.add(mesh)
    })
  }, [snapshot, scene])

  return <div ref={mountRef} style={{ width: '100%', height: 500 }} />
}


