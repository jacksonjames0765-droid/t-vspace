<template>
  <div ref="container" class="aurora-container"></div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import * as THREE from 'three'
import { MeshLineMaterial } from 'three.meshline' // optional; keep if installed
import { Spring } from 'simple-spring'
import _ from 'lodash'

const container = ref(null)

const colors = ['#A2CCB6', '#FCEEB5', '#EE786E']
const numLines = 20
const segments = 80
const maxYClamp = 400

let scene, camera, renderer
let width = window.innerWidth
let height = window.innerHeight
let lines = [] // { mesh, geometry, material, idx, posArray, lastValid }
let velocities = {} // velocities[lineIdx][sampleIndex] = Spring
let animationId = null
let impulseInterval = null

// helpers
function sampleX(i) {
  return THREE.MathUtils.lerp(-width / 2, width / 2, i / segments)
}
function safeNum(v, fallback = 0) {
  return Number.isFinite(v) ? v : fallback
}
function safeSpringValue(s) {
  if (!s || typeof s.getValue !== 'function') return 0
  const v = s.getValue()
  return Number.isFinite(v) ? v : 0
}

// physics
function getValAtPoint(val, x, idx, xp, yp) {
  return (
    val *
    Math.max(1 - (Math.abs(idx - yp) / (height / 120)) ** 2, 0) *
    Math.max(1 - (Math.abs(x - xp) / (width / 1.5)) ** 2, 0) *
    Math.cos(((x - xp) / (width / 4)) * Math.PI)
  )
}
function getY(x, idx) {
  let y = 0
  const springs = velocities[idx]
  if (!springs) return 0
  for (let i = 0; i <= segments; i++) {
    const s = springs[i]
    if (!s) continue
    const val = safeSpringValue(s)
    if (val === 0) continue
    const xp = sampleX(i)
    const contrib = getValAtPoint(val, x, idx, xp, idx)
    if (Number.isFinite(contrib)) y += contrib
  }
  y = Math.max(Math.min(y, maxYClamp), -maxYClamp)
  return Number.isFinite(y) ? y : 0
}

// create preallocated geometry for a line (simple polyline)
function createLine(idx) {
  // positions: (segments+1) * 3
  const posArray = new Float32Array((segments + 1) * 3)
  // fill initial positions
  for (let i = 0; i <= segments; i++) {
    const x = sampleX(i)
    posArray[i * 3 + 0] = x
    posArray[i * 3 + 1] = 0
    posArray[i * 3 + 2] = 0
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(posArray, 3))
  // set an initial safe bounding sphere to avoid computeBoundingSphere NaN
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), Math.max(width, height))

  // material: you can use MeshLineMaterial or a simple LineBasicMaterial
  const material = new THREE.LineBasicMaterial({
    color: new THREE.Color(colors[idx % colors.length]),
    transparent: true,
    opacity: 0.9,
    linewidth: 1 // note: linewidth not supported in many platforms; MeshLineMaterial can be used instead
  })

  const line = new THREE.Line(geometry, material)
  line.position.y = -height / 2 + (idx / numLines) * height
  scene.add(line)

  // initialize springs keyed by integer sample index
  velocities[idx] = {}
  for (let i = 0; i <= segments; i++) {
    velocities[idx][i] = new Spring({ tension: 4, friction: 2, precision: 0.01 })
    velocities[idx][i].target = 0
  }

  lines.push({ mesh: line, geometry, material, idx, posArray, lastValid: posArray.slice() })
}

// update in-place with validation and fallback
function updateLine(lineObj) {
  const { geometry, posArray, idx } = lineObj
  const positions = posArray // alias
  // compute new positions into a temp array to validate before writing
  const temp = new Float32Array(positions.length)
  for (let i = 0; i <= segments; i++) {
    const x = sampleX(i)
    const y = getY(x, idx)
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      // abort and keep last valid
      return
    }
    temp[i * 3 + 0] = x
    temp[i * 3 + 1] = y
    temp[i * 3 + 2] = 0
  }

  // final validation
  for (let k = 0; k < temp.length; k++) {
    if (!Number.isFinite(temp[k])) return
  }

  // copy temp into posArray (in-place update)
  positions.set(temp)
  geometry.attributes.position.needsUpdate = true

  // set a safe bounding sphere manually (avoid computeBoundingSphere)
  // radius = sqrt((halfWidth)^2 + (maxAbsY)^2)
  const halfWidth = width / 2
  // compute max abs Y from positions (cheap: track during update if needed; here compute)
  let maxAbsY = 0
  for (let i = 0; i <= segments; i++) {
    const y = Math.abs(positions[i * 3 + 1])
    if (y > maxAbsY) maxAbsY = y
  }
  const radius = Math.sqrt(halfWidth * halfWidth + maxAbsY * maxAbsY)
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), radius)
}

// animation
function animate() {
  for (const l of lines) updateLine(l)
  renderer.render(scene, camera)
  animationId = requestAnimationFrame(animate)
}

// random impulses (map to integer sample index)
function randomImpulse() {
  const i = Math.floor(Math.random() * numLines)
  const sampleIndex = Math.floor(Math.random() * (segments + 1))
  if (!velocities[i]) velocities[i] = {}
  if (!velocities[i][sampleIndex]) velocities[i][sampleIndex] = new Spring({ tension: 4, friction: 2, precision: 0.01 })
  velocities[i][sampleIndex].setTarget(Math.random() * 200 - 100).start()
  setTimeout(() => velocities[i][sampleIndex]?.setTarget(0).start(), 1200)
}

// pointer -> nearest sample index
function onPointerMove(e) {
  if (!renderer) return
  const rect = renderer.domElement.getBoundingClientRect()
  const mouseX = e.clientX - rect.left - width / 2
  const mouseY = -(e.clientY - rect.top - height / 2)
  const lineIdx = Math.floor(((mouseY + height / 2) / height) * numLines)
  if (lineIdx < 0 || lineIdx >= numLines) return

  let nearest = 0
  let best = Infinity
  for (let i = 0; i <= segments; i++) {
    const dx = Math.abs(mouseX - sampleX(i))
    if (dx < best) { best = dx; nearest = i }
  }

  if (!velocities[lineIdx]) velocities[lineIdx] = {}
  if (!velocities[lineIdx][nearest]) velocities[lineIdx][nearest] = new Spring({ tension: 4, friction: 2, precision: 0.01 })

  const delta = Number.isFinite(e.movementY) ? e.movementY : 0
  velocities[lineIdx][nearest].target += delta * 1.5
  velocities[lineIdx][nearest].start()
  setTimeout(() => velocities[lineIdx][nearest]?.setTarget(0).start(), 1200)
}

// resize
function onResize() {
  width = window.innerWidth
  height = window.innerHeight
  if (!camera || !renderer) return
  camera.left = width / -2
  camera.right = width / 2
  camera.top = height / 2
  camera.bottom = height / -2
  camera.updateProjectionMatrix()
  renderer.setSize(width, height)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  for (const l of lines) {
    if (l.material && l.material.uniforms && l.material.uniforms.resolution) {
      l.material.uniforms.resolution.value.set(width, height)
    }
    l.mesh.position.y = -height / 2 + (l.idx / numLines) * height
  }
}

// lifecycle
onMounted(() => {
  scene = new THREE.Scene()
  camera = new THREE.OrthographicCamera(width / -2, width / 2, height / 2, height / -2, 1, 1000)
  camera.position.z = 10

  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setSize(width, height)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setClearColor(0x000000, 0)
  container.value.appendChild(renderer.domElement)

  for (let i = 0; i < numLines; i++) createLine(i)

  impulseInterval = setInterval(randomImpulse, 500)
  renderer.domElement.addEventListener('mousemove', onPointerMove)
  window.addEventListener('resize', onResize)

  animate()
})

onBeforeUnmount(() => {
  cancelAnimationFrame(animationId)
  clearInterval(impulseInterval)
  if (renderer) {
    renderer.domElement.removeEventListener('mousemove', onPointerMove)
    window.removeEventListener('resize', onResize)
  }
  for (const l of lines) {
    if (l.mesh) {
      scene.remove(l.mesh)
      if (l.geometry && typeof l.geometry.dispose === 'function') l.geometry.dispose()
      if (l.material && typeof l.material.dispose === 'function') l.material.dispose()
    }
    if (velocities[l.idx]) {
      Object.values(velocities[l.idx]).forEach(s => { if (s && typeof s.stop === 'function') s.stop() })
    }
  }
  lines = []
  velocities = {}
  if (renderer) {
    renderer.dispose()
    if (container.value && renderer.domElement.parentNode === container.value) container.value.removeChild(renderer.domElement)
    renderer = null
  }
})
</script>

<style scoped>
.aurora-container {
  position: fixed;
  inset: 0;
  background: #000;
  z-index: 100;
  overflow: hidden;
}
canvas { display: block; width: 100%; height: 100%; }
</style>
