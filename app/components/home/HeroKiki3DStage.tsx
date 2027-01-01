'use client'

import { type FormEvent, type ReactElement, useEffect, useRef, useState } from 'react'
import { FiCpu, FiSend, FiSquare, FiTerminal, FiX, FiZap } from 'react-icons/fi'

import type { HomeCopyDeck } from '@/app/components/home/homeCopy'
import {
  activateHomeBuiltInAi,
  buildHomeKikiSystemPrompt,
  destroyHomeBuiltInAiSession,
  type HomeBuiltInAiInfo,
  isHomeBuiltInAiWarm,
  probeHomeBuiltInAi,
  runHomeBuiltInAiTurn,
  warmHomeBuiltInAiSession,
} from '@/app/components/home/homeLocalChat'
import { KikiAvatar, type KikiState } from '@/components/agent/workspace-agent/KikiAvatar'
import { useThemeMode } from '@/components/theme/ThemeProvider'
import type { BrowserAiStatus } from '@/shared/agent/browser-ai-client'
import type { Locale } from '@/shared/i18n'

/** Props for the interactive WebGL2 3D Kiki Hero stage. */
export interface HeroKiki3DStageProps {
  /** Active homepage locale code used as fallback reply language for Kiki. */
  locale?: Locale
  /** Localized label for the Idle toggle button. */
  idleLabel: string
  /** Localized label for the Working toggle button. */
  workingLabel: string
  /** Localized interactive hint caption below Kiki. */
  hintText: string
  /** Localized label for the `⌘J` Ask Kiki floating chip. */
  chipAsk: string
  /** Localized label for the TypeScript runtime floating chip. */
  chipRuntime: string
  /** Localized label for the WebMCP floating chip. */
  chipMcp: string
  /** Localized strings for cross-platform local AI live chat. */
  nanoChat: HomeCopyDeck['hero']['nanoChat']
}

interface NanoTurnMessage {
  role: 'user' | 'assistant'
  content: string
}

/** Exact integer multiple of 2*PI so modulo wrap preserves C^1 sin/cos continuity. */
const TWO_PI_WRAP = Math.PI * 200

const VERTEX_SHADER_SRC = `#version 300 es
in vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`

const FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;
out vec4 outColor;

uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_phase;    // Phase-integrated (floatPhase, wagPhase) — eliminates frequency-change jitter
uniform vec2 u_gaze;     // Normalized (+X right, +Y up) cursor gaze in [-1.2, 1.2]
uniform float u_squish;  // Damped spring jelly bounce
uniform float u_blink;   // 0..1 eye blink factor
uniform float u_happy;   // 0..1 happy ^ ^ squint factor
uniform float u_working; // 0..1 working spirit orbit factor
uniform float u_dark;    // 0..1 dark theme factor

mat2 rot2(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * h * k * (1.0 / 6.0);
}

float smax(float a, float b, float k) {
  return -smin(-a, -b, k);
}

float sdEllipsoid(vec3 p, vec3 r) {
  float k0 = length(p / r);
  float k1 = length(p / (r * r));
  return k0 * (k0 - 1.0) / max(k1, 0.0001);
}

float sdCapsule(vec3 p, vec3 a, vec3 b, float r) {
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - r;
}

// Transform world coordinate into Kiki's local head frame with explicit Look-At yaw, pitch, roll & lean
vec3 toLocal(vec3 p) {
  float floatY = sin(u_phase.x) * 0.045;
  p.y -= floatY;

  // Spatial lean toward cursor (+X right, +Y up)
  p.x -= u_gaze.x * 0.13;
  p.y -= u_gaze.y * 0.09;

  // Cute subtle head tilt roll when looking sideways
  float roll = -u_gaze.x * 0.12;
  float cr = cos(roll), sr = sin(roll);
  p.xy = vec2(p.x * cr - p.y * sr, p.x * sr + p.y * cr);

  // Explicit Look-At Yaw: u_gaze.x > 0 (cursor right) turns Kiki's face RIGHT
  float yaw = u_gaze.x * 0.64;
  float cy = cos(yaw), sy = sin(yaw);
  p.xz = vec2(p.x * cy - p.z * sy, p.x * sy + p.z * cy);

  // Explicit Look-At Pitch: u_gaze.y > 0 (cursor up) tilts Kiki's face UP
  float pitch = u_gaze.y * 0.46;
  float cp = cos(pitch), sp = sin(pitch);
  p.yz = vec2(p.y * cp - p.z * sp, p.y * sp + p.z * cp);

  // Jelly spring squish deformation
  float scaleX = 1.0 + u_squish * 0.17;
  float scaleY = 1.0 - u_squish * 0.19;
  p.x /= scaleX;
  p.y /= scaleY;
  p.z /= scaleX;
  return p;
}

// Material IDs: 1.0 = mochi glass body, 2.0 = cyan inner ear, 3.0 = slate-navy eyes & smile, 4.0+ = magic spirit orbs
vec2 mapScene(vec3 wp) {
  vec3 p = toLocal(wp);

  // Plump mochi sphere (softly wider at lower cheeks)
  vec3 bp = p;
  bp.x *= 1.0 + bp.y * 0.09;
  float dBody = sdEllipsoid(bp, vec3(0.68, 0.57, 0.58));

  // Delicate 3D S-wave top hair tuft hugging the crown
  float dTuft1 = sdCapsule(p, vec3(-0.09, 0.54, 0.02), vec3(0.05, 0.575, 0.03), 0.048);
  float dTuft2 = sdCapsule(p, vec3(0.05, 0.575, 0.03), vec3(0.125, 0.645, 0.02), 0.031);
  float dTuft = smin(dTuft1, dTuft2, 0.035);
  dBody = smin(dBody, dTuft, 0.045);

  // Symmetrical plump 3D cupped ears
  vec3 ep = vec3(abs(p.x) - 0.58, p.y - 0.33, p.z + 0.05);
  ep.xy *= rot2(0.38);
  float dEarOuter = sdEllipsoid(ep, vec3(0.235, 0.225, 0.135));
  float dEarHollow = sdEllipsoid(ep - vec3(-0.01, -0.015, 0.085), vec3(0.145, 0.138, 0.095));
  float dEarCup = smax(dEarOuter, -dEarHollow * 0.72, 0.038);
  dBody = smin(dBody, dEarCup, 0.035);

  // Smooth circular open C-hook 3D tail on right hip (uses phase-continuous u_phase.y)
  float wag = sin(u_phase.y) * 0.08;
  vec3 tp = p - vec3(0.64, -0.21, -0.05);
  tp.xy *= rot2(wag * 0.45);
  vec2 arcDir = tp.xy * rot2(0.58);
  float aCentered = clamp(atan(arcDir.y, arcDir.x), -1.85, 1.28);
  vec2 closestArc = (vec2(cos(aCentered), sin(aCentered)) * 0.195) * rot2(-0.58);
  float tipFactor = smoothstep(0.75, 1.28, aCentered);
  float dTail = length(vec3(tp.xy - closestArc, tp.z)) - (0.046 + tipFactor * 0.008);
  dBody = smin(dBody, dTail, 0.038);

  vec2 res = vec2(dBody, 1.0);

  // Inner glowing cyan ear recess
  float dEarInnerPad = sdEllipsoid(ep - vec3(-0.01, -0.015, 0.052), vec3(0.142, 0.134, 0.062));
  if (dEarInnerPad < res.x + 0.008) {
    res = vec2(min(res.x, dEarInnerPad), 2.0);
  }

  // Additional eye & smile gaze lead across the front surface so Kiki locks eye contact with cursor
  vec2 gazeLead = clamp(u_gaze, vec2(-1.0), vec2(1.0)) * vec2(0.082, 0.058);
  vec3 fp = p - vec3(gazeLead.x, gazeLead.y, -0.03 * dot(gazeLead, gazeLead));

  vec3 eyeP = vec3(abs(fp.x) - 0.212, fp.y - 0.085, fp.z - 0.542);
  float dEyes;
  if (u_happy > 0.5) {
    float arc = abs(eyeP.y + 2.8 * eyeP.x * eyeP.x - 0.022) - 0.015;
    dEyes = max(arc, max(abs(eyeP.x) - 0.068, abs(eyeP.z) - 0.042));
  } else {
    dEyes = sdEllipsoid(eyeP, vec3(0.054, mix(0.102, 0.018, u_blink), 0.046));
  }

  vec3 mp = fp - vec3(0.0, -0.045, 0.564);
  float cx = clamp(mp.x, -0.062, 0.062);
  vec3 closestSmile = vec3(cx, 7.2 * cx * cx, 0.014 - 0.5 * cx * cx);
  float dMouth = length(mp - closestSmile) - 0.020;

  float dFace = min(dEyes, dMouth);
  if (dFace < res.x) {
    res = vec2(dFace, 3.0);
  }

  // Working state: 3D orbiting luminous spirit orbs (constant angular speed, scaled smoothly by u_working)
  if (u_working > 0.04) {
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float ang = u_time * 2.2 + fi * 2.094;
      vec3 orbPos = vec3(cos(ang) * 0.96, sin(ang * 1.5) * 0.18 + 0.02, sin(ang) * 0.80);
      orbPos.xy *= rot2(-0.22);
      float rOrb = (0.044 + 0.012 * sin(u_time * 4.2 + fi)) * u_working;
      float dOrb = length(wp - orbPos) - rOrb;
      if (dOrb < res.x) {
        res = vec2(dOrb, 4.0 + fi * 0.1);
      }
    }
  }

  return res;
}

vec3 calcNormal(vec3 p) {
  vec2 e = vec2(0.0015, 0.0);
  return normalize(vec3(
    mapScene(p + e.xyy).x - mapScene(p - e.xyy).x,
    mapScene(p + e.yxy).x - mapScene(p - e.yxy).x,
    mapScene(p + e.yyx).x - mapScene(p - e.yyx).x
  ));
}

vec4 renderSample(vec2 fragCoord) {
  vec2 uv = (fragCoord - 0.5 * u_res) / min(u_res.x, u_res.y);

  vec3 ro = vec3(0.02, 0.02, 3.45);
  vec3 rd = normalize(vec3(uv, -1.55));

  float t = 0.0;
  float mat = 0.0;
  bool hit = false;

  for (int i = 0; i < 80; i++) {
    vec3 p = ro + rd * t;
    vec2 h = mapScene(p);
    if (h.x < 0.0012) {
      hit = true;
      mat = h.y;
      break;
    }
    t += h.x * 0.86;
    if (t > 5.2) break;
  }

  if (!hit) {
    vec2 haloCenter = vec2(u_gaze.x * 0.03, u_gaze.y * 0.02);
    float r = length(uv - haloCenter);
    float halo = exp(-r * 3.5) * (0.14 + u_working * 0.12);
    vec3 haloCol = mix(vec3(0.32, 0.80, 1.0), vec3(0.24, 0.88, 1.0), u_dark);
    return vec4(haloCol, halo * 0.65);
  }

  vec3 p = ro + rd * t;
  vec3 n = calcNormal(p);
  vec3 v = -rd;
  vec3 lp = toLocal(p);

  float fresnel = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.1);

  vec3 col;
  if (mat < 1.5) {
    vec3 pearlCore = vec3(0.99, 0.996, 1.0);
    vec3 skyRim = vec3(0.61, 0.84, 1.0);
    vec3 topCrown = vec3(0.56, 0.80, 1.0);
    vec3 bottomAqua = vec3(0.25, 0.92, 1.0);

    col = mix(pearlCore, skyRim, clamp(fresnel * 1.18, 0.0, 1.0));
    float topMask = smoothstep(0.18, 0.62, lp.y);
    col = mix(col, topCrown, topMask * 0.46);
    float botMask = smoothstep(0.02, -0.56, lp.y);
    col = mix(col, bottomAqua, botMask * 0.78);

    vec3 l1 = normalize(vec3(0.52, 0.66, 0.72));
    vec3 l2 = normalize(vec3(-0.78, -0.10, 0.62));
    float spec1 = pow(max(dot(reflect(-l1, n), v), 0.0), 38.0);
    float spec2 = pow(max(dot(reflect(-l2, n), v), 0.0), 28.0);
    col += vec3(1.0) * (spec1 * 0.78 + spec2 * 0.48);
  } else if (mat < 2.5) {
    float earGrad = clamp((lp.y - 0.22) * 3.5, 0.0, 1.0);
    col = mix(vec3(0.70, 0.92, 1.0), vec3(0.33, 0.77, 0.97), earGrad);
    col += vec3(0.18, 0.55, 0.85) * fresnel * 0.25;
  } else if (mat < 3.5) {
    col = vec3(0.255, 0.333, 0.443);
    vec3 lEye = normalize(vec3(0.35, 0.55, 0.85));
    float eyeSpec = pow(max(dot(reflect(-lEye, n), v), 0.0), 42.0);
    col += vec3(0.88, 0.96, 1.0) * eyeSpec * (0.30 + u_working * 0.70);
  } else {
    col = mix(vec3(0.22, 0.92, 1.0), vec3(0.42, 0.65, 1.0), (mat - 4.0) * 4.0);
    col += vec3(1.0) * pow(max(dot(n, v), 0.0), 2.0) * 0.88;
  }

  return vec4(clamp(col, 0.0, 1.0), 1.0);
}

void main() {
  // 4-tap Rotated Grid Supersampling (RGSS) for razor-smooth 3D silhouette edges on light & dark backgrounds
  const vec2 offsets[4] = vec2[4](
    vec2(-0.375,  0.125),
    vec2( 0.125,  0.375),
    vec2( 0.375, -0.125),
    vec2(-0.125, -0.375)
  );
  vec3 premulRgb = vec3(0.0);
  float totalAlpha = 0.0;
  for (int s = 0; s < 4; s++) {
    vec4 samp = renderSample(gl_FragCoord.xy + offsets[s]);
    premulRgb += samp.rgb * samp.a;
    totalAlpha += samp.a;
  }
  totalAlpha *= 0.25;
  vec3 finalRgb = totalAlpha > 0.0001 ? (premulRgb * 0.25) / totalAlpha : vec3(0.0);
  outColor = vec4(finalRgb, totalAlpha);
}
`

function compileGlShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader)
    return null
  }
  return shader
}

/**
 * Advance phase-continuous animation accumulators without frequency-change jumps.
 * @param prev Current `(floatPhase, wagPhase)` tuple in radians
 * @param dtSec Frame delta time in seconds (clamped for tab background pauses)
 * @param workFactor Smooth working blend factor in `[0, 1]`
 * @returns Updated `(floatPhase, wagPhase)` tuple wrapped cleanly mod `200 * PI`
 */
export function stepKikiPhase(prev: readonly [number, number], dtSec: number, workFactor: number): [number, number] {
  const clampedDt = Math.max(0, Math.min(0.05, dtSec))
  const w = Math.max(0, Math.min(1, workFactor))
  const nextFloat = (prev[0] + clampedDt * (1.8 + w * 1.1)) % TWO_PI_WRAP
  const nextWag = (prev[1] + clampedDt * (2.2 + w * 2.0)) % TWO_PI_WRAP
  return [nextFloat, nextWag]
}

/**
 * Interactive WebGL2 3D Smooth-Union Glass-Jelly Kiki stage for the Homepage Hero.
 * Tracks pointer movement across the entire browser window in real 3D space, uses
 * phase-continuous animation accumulators so `Idle <-> Working` transitions never jitter,
 * and unlocks live on-device chat when Chrome Built-in Gemini Nano is detected.
 * @param props Localized stage controls, floating capability chip labels, and Nano chat copy
 * @returns Interactive 3D Kiki Hero showcase card
 */
export function HeroKiki3DStage(props: HeroKiki3DStageProps): ReactElement {
  const { locale = 'en', idleLabel, workingLabel, hintText, chipAsk, chipRuntime, chipMcp, nanoChat } = props
  const systemPrompt = buildHomeKikiSystemPrompt(locale)
  const theme = useThemeMode()
  const [manualState, setManualState] = useState<KikiState>('idle')
  const [webglSupported, setWebglSupported] = useState(true)

  // Lightweight Browser Built-in AI demo (Chrome Gemini Nano / Edge Built-in AI / Chromium on Win, Linux, macOS)
  const [builtInAi, setBuiltInAi] = useState<HomeBuiltInAiInfo | null>(null)
  const [preparePhase, setPreparePhase] = useState<'idle' | 'downloading' | 'preparing'>('idle')
  const [downloadPercent, setDownloadPercent] = useState<number | undefined>(undefined)
  const [coldLoadPercent, setColdLoadPercent] = useState(0)
  const [chatInput, setChatInput] = useState('')
  const [isGenerating, setIsGenerating] = useState(false)
  const [lastQuestion, setLastQuestion] = useState<string | null>(null)
  const [activeReply, setActiveReply] = useState<string | null>(null)
  const historyRef = useRef<NanoTurnMessage[]>([])
  const abortRef = useRef<AbortController | null>(null)
  const isComposingRef = useRef(false)

  const isPreparingModel = preparePhase === 'downloading' || preparePhase === 'preparing'
  const effectiveState: KikiState = isGenerating || isPreparingModel ? 'working' : manualState

  const stageRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stateRef = useRef<KikiState>(effectiveState)
  const themeRef = useRef(theme)
  const squishVelRef = useRef(0)
  const happyRef = useRef(0)
  const happyTimerRef = useRef<number | null>(null)

  stateRef.current = effectiveState
  themeRef.current = theme

  // Probe Browser Built-in AI only (zero external or localhost service requests)
  useEffect(() => {
    let cancelled = false
    void probeHomeBuiltInAi().then((found) => {
      if (cancelled) return
      setBuiltInAi(found)
    })
    return () => {
      cancelled = true
      abortRef.current?.abort()
      destroyHomeBuiltInAiSession()
    }
  }, [])

  // Smooth asymptotic progress ticker during first-run GPU/VRAM cold start (when Chrome doesn't emit byte ticks)
  useEffect(() => {
    if (preparePhase !== 'preparing') {
      setColdLoadPercent(0)
      return undefined
    }
    const startedAt = performance.now()
    setColdLoadPercent(10)
    const timer = window.setInterval(() => {
      const elapsed = performance.now() - startedAt
      const next = Math.min(92, Math.round(10 + 82 * (1 - Math.exp(-elapsed / 3000))))
      setColdLoadPercent((prev) => (next > prev ? next : prev))
    }, 120)
    return () => {
      window.clearInterval(timer)
    }
  }, [preparePhase])

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const canvas = canvasRef.current
    const stage = stageRef.current
    if (!canvas || !stage) return undefined

    const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: false })
    if (!gl) {
      setWebglSupported(false)
      return undefined
    }

    const vs = compileGlShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC)
    const fs = compileGlShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC)
    const program = gl.createProgram()
    if (!vs || !fs || !program) {
      setWebglSupported(false)
      return undefined
    }

    gl.attachShader(program, vs)
    gl.attachShader(program, fs)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      setWebglSupported(false)
      return undefined
    }

    const quadBuffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)

    const locPos = gl.getAttribLocation(program, 'a_pos')
    const uRes = gl.getUniformLocation(program, 'u_res')
    const uTime = gl.getUniformLocation(program, 'u_time')
    const uPhase = gl.getUniformLocation(program, 'u_phase')
    const uGaze = gl.getUniformLocation(program, 'u_gaze')
    const uSquish = gl.getUniformLocation(program, 'u_squish')
    const uBlink = gl.getUniformLocation(program, 'u_blink')
    const uHappy = gl.getUniformLocation(program, 'u_happy')
    const uWorking = gl.getUniformLocation(program, 'u_working')
    const uDark = gl.getUniformLocation(program, 'u_dark')

    let targetGazeX = 0
    let targetGazeY = 0
    let curGazeX = 0
    let curGazeY = 0
    let dragging = false
    let dragOriginX = 0
    let dragOriginY = 0
    let squishVal = 0
    let workSmooth = 0
    let phases: [number, number] = [0, 0]
    let lastNow = 0
    let rafId = 0

    const updateGazeFromClientPoint = (clientX: number, clientY: number): void => {
      if (dragging) {
        targetGazeX = Math.max(-1.25, Math.min(1.25, (clientX - dragOriginX) * 0.0075))
        targetGazeY = Math.max(-0.95, Math.min(0.95, -(clientY - dragOriginY) * 0.0075))
        return
      }
      const rect = stage.getBoundingClientRect()
      const cx = rect.left + rect.width * 0.5
      const cy = rect.top + rect.height * 0.5
      const spanX = Math.max(280, window.innerWidth * 0.42)
      const spanY = Math.max(240, window.innerHeight * 0.42)
      const nx = (clientX - cx) / spanX
      const ny = -(clientY - cy) / spanY
      targetGazeX = Math.max(-1.05, Math.min(1.05, nx * 1.15))
      targetGazeY = Math.max(-0.88, Math.min(0.88, ny * 1.15))
    }

    const onWindowPointerMove = (e: PointerEvent): void => {
      updateGazeFromClientPoint(e.clientX, e.clientY)
    }

    const onWindowMouseMove = (e: MouseEvent): void => {
      updateGazeFromClientPoint(e.clientX, e.clientY)
    }

    const onStagePointerDown = (e: PointerEvent): void => {
      dragging = true
      dragOriginX = e.clientX - targetGazeX / 0.0075
      dragOriginY = e.clientY + targetGazeY / 0.0075
    }

    const onWindowPointerUp = (): void => {
      dragging = false
    }

    const onDocumentMouseLeave = (): void => {
      if (!dragging) {
        targetGazeX = 0
        targetGazeY = 0
      }
    }

    window.addEventListener('pointermove', onWindowPointerMove, { passive: true })
    window.addEventListener('mousemove', onWindowMouseMove, { passive: true })
    window.addEventListener('pointerup', onWindowPointerUp, { passive: true })
    document.addEventListener('mouseleave', onDocumentMouseLeave)
    stage.addEventListener('pointerdown', onStagePointerDown)

    const renderFrame = (now: number): void => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = Math.max(1, Math.floor(stage.clientWidth * dpr))
      const h = Math.max(1, Math.floor(stage.clientHeight * dpr))
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }

      const dtSec = lastNow > 0 ? (now - lastNow) * 0.001 : 0
      lastNow = now
      const t = reducedMotion ? 0 : now * 0.001

      curGazeX += (targetGazeX - curGazeX) * 0.13
      curGazeY += (targetGazeY - curGazeY) * 0.13

      squishVelRef.current += -squishVal * 0.24
      squishVelRef.current *= 0.83
      squishVal += squishVelRef.current

      const targetWork = stateRef.current === 'working' ? 1 : 0
      workSmooth += (targetWork - workSmooth) * 0.08

      if (!reducedMotion) {
        phases = stepKikiPhase(phases, dtSec, workSmooth)
      }

      const cycle = t % 3.9
      const blink = cycle > 3.72 ? Math.sin(((cycle - 3.72) / 0.18) * Math.PI) : 0

      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)

      gl.useProgram(program)
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer)
      gl.enableVertexAttribArray(locPos)
      gl.vertexAttribPointer(locPos, 2, gl.FLOAT, false, 0, 0)

      gl.uniform2f(uRes, canvas.width, canvas.height)
      gl.uniform1f(uTime, t)
      gl.uniform2f(uPhase, phases[0], phases[1])
      gl.uniform2f(uGaze, curGazeX, curGazeY)
      gl.uniform1f(uSquish, squishVal)
      gl.uniform1f(uBlink, blink)
      gl.uniform1f(uHappy, happyRef.current)
      gl.uniform1f(uWorking, workSmooth)
      gl.uniform1f(uDark, themeRef.current === 'dark' ? 1 : 0)

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      rafId = window.requestAnimationFrame(renderFrame)
    }

    rafId = window.requestAnimationFrame(renderFrame)

    return () => {
      window.cancelAnimationFrame(rafId)
      window.removeEventListener('pointermove', onWindowPointerMove)
      window.removeEventListener('mousemove', onWindowMouseMove)
      window.removeEventListener('pointerup', onWindowPointerUp)
      document.removeEventListener('mouseleave', onDocumentMouseLeave)
      stage.removeEventListener('pointerdown', onStagePointerDown)
      if (happyTimerRef.current !== null) {
        window.clearTimeout(happyTimerRef.current)
      }
      gl.deleteBuffer(quadBuffer)
      gl.deleteProgram(program)
      gl.deleteShader(vs)
      gl.deleteShader(fs)
    }
  }, [])

  function triggerJellyBounce(): void {
    squishVelRef.current = 0.15
    happyRef.current = 1
    if (happyTimerRef.current !== null) {
      window.clearTimeout(happyTimerRef.current)
    }
    happyTimerRef.current = window.setTimeout(() => {
      happyRef.current = 0
    }, 680)
  }

  async function handleActivateLocalAi(): Promise<void> {
    try {
      setPreparePhase('preparing')
      const upgraded = await activateHomeBuiltInAi(systemPrompt, (nextStatus: BrowserAiStatus, pct?: number) => {
        if (nextStatus === 'downloading') setPreparePhase('downloading')
        else if (nextStatus === 'preparing') setPreparePhase('preparing')
        setDownloadPercent(pct)
      })
      setBuiltInAi(upgraded)
      setPreparePhase('idle')
      triggerJellyBounce()
    } catch {
      setBuiltInAi(null)
      setPreparePhase('idle')
    }
  }

  function handleStopGeneration(): void {
    abortRef.current?.abort()
    abortRef.current = null
    setIsGenerating(false)
  }

  function handleInputFocusPrewarm(): void {
    if (!builtInAi || builtInAi.status !== 'available' || isHomeBuiltInAiWarm(systemPrompt)) return
    void warmHomeBuiltInAiSession(systemPrompt).catch(() => {
      // Ignore silent prewarm errors; explicit send will surface error state if needed
    })
  }

  async function sendPromptToKiki(rawQuestion: string): Promise<void> {
    const trimmed = rawQuestion.trim()
    if (!trimmed || isGenerating || !builtInAi || builtInAi.status !== 'available') return

    const needsColdStart = !isHomeBuiltInAiWarm(systemPrompt)
    setChatInput('')
    setLastQuestion(trimmed)
    setActiveReply('')
    setIsGenerating(true)
    if (needsColdStart) {
      setPreparePhase('preparing')
    }

    const controller = new AbortController()
    abortRef.current = controller

    const turnMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
      { role: 'system', content: systemPrompt },
      ...historyRef.current.slice(-6),
      { role: 'user', content: trimmed },
    ]

    let streamed = ''
    try {
      const finalAnswer = await runHomeBuiltInAiTurn({
        messages: turnMessages,
        signal: controller.signal,
        onStatusChange: (nextStatus, pct) => {
          if (nextStatus === 'downloading') {
            setPreparePhase('downloading')
            setDownloadPercent(pct)
          } else if (nextStatus === 'preparing') {
            setPreparePhase('preparing')
          } else if (nextStatus === 'available') {
            setPreparePhase('idle')
            setDownloadPercent(undefined)
          }
        },
        onDelta: (delta) => {
          if (!streamed) {
            setPreparePhase('idle')
          }
          streamed += delta
          setActiveReply(streamed)
        },
      })

      const resolved = (finalAnswer || streamed).trim()
      setActiveReply(resolved || nanoChat.errorLabel)
      if (resolved) {
        historyRef.current = [...historyRef.current.slice(-6), { role: 'user', content: trimmed }, { role: 'assistant', content: resolved }]
        triggerJellyBounce()
      }
    } catch (error) {
      if ((error as { name?: string })?.name !== 'AbortError') {
        setActiveReply(nanoChat.errorLabel)
      }
    } finally {
      abortRef.current = null
      setPreparePhase('idle')
      setIsGenerating(false)
    }
  }

  function handleSendNanoChat(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault()
    if (isComposingRef.current) return
    void sendPromptToKiki(chatInput)
  }

  const showSpeechBubble = lastQuestion !== null && (isGenerating || activeReply !== null)
  const isLocalReady = builtInAi?.status === 'available' && (!isPreparingModel || showSpeechBubble)
  const isLocalDownloadable = builtInAi?.status === 'downloadable' && !isPreparingModel
  const activeProgressPct = preparePhase === 'downloading' ? Math.max(4, downloadPercent ?? 5) : coldLoadPercent
  const activeProgressLabel = preparePhase === 'downloading' ? nanoChat.preparingLabel : nanoChat.coldStartLabel

  return (
    <div className="relative mx-auto w-full max-w-[500px] lg:max-w-none">
      {/* Ambient multi-color aura behind the 3D stage */}
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-6 rounded-[40px] bg-gradient-to-tr from-sky-400/20 via-blue-500/15 to-indigo-500/20 blur-2xl dark:from-cyan-400/20 dark:via-blue-500/15 dark:to-indigo-500/25"
      />

      <div className="relative overflow-hidden rounded-[32px] border border-white/80 bg-[radial-gradient(circle_at_50%_42%,#ffffff_0%,#eef6ff_68%,#e0efff_100%)] p-4 shadow-[0_24px_64px_-20px_rgba(37,99,235,0.22)] ring-1 ring-blue-500/10 dark:border-slate-800/90 dark:bg-[radial-gradient(circle_at_50%_42%,#162440_0%,#0d1528_70%,#090e1c_100%)] dark:shadow-[0_28px_72px_-20px_rgba(0,0,0,0.75)] dark:ring-sky-400/10 sm:p-5">
        {/* Top bar inside stage: Built-in AI Demo Badge + Live Kiki State Switcher */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 whitespace-nowrap rounded-full border border-sky-500/20 bg-white/85 px-3 py-1 text-xs font-semibold text-slate-700 shadow-sm backdrop-blur dark:border-sky-400/20 dark:bg-slate-900/80 dark:text-slate-200">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${isLocalReady ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]' : 'bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.85)]'}`}
            />
            <span>{isLocalReady && builtInAi ? `Kiki 3D · ${builtInAi.label}` : 'Kiki 3D Spirit'}</span>
          </span>

          <div
            role="group"
            aria-label="Kiki animation state"
            className="inline-flex rounded-full border border-slate-200/80 bg-white/85 p-1 shadow-sm backdrop-blur dark:border-slate-700/80 dark:bg-slate-900/80"
          >
            <button
              type="button"
              onClick={() => setManualState('idle')}
              disabled={isGenerating}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                effectiveState === 'idle'
                  ? 'bg-gradient-to-r from-blue-500 to-indigo-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {idleLabel}
            </button>
            <button
              type="button"
              onClick={() => setManualState('working')}
              disabled={isGenerating}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                effectiveState === 'working'
                  ? 'bg-gradient-to-r from-sky-500 to-indigo-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {workingLabel}
            </button>
          </div>
        </div>

        {/* Main Interactive 3D Canvas Stage */}
        <div
          ref={stageRef}
          onClick={triggerJellyBounce}
          role="button"
          tabIndex={0}
          aria-label="Interactive 3D Kiki mascot"
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              triggerJellyBounce()
            }
          }}
          className="relative flex h-[310px] w-full cursor-pointer select-none items-center justify-center focus-visible:outline-none sm:h-[355px]"
        >
          {webglSupported ? <canvas ref={canvasRef} className="block h-full w-full" /> : <KikiAvatar state={effectiveState} size={250} alt="Kiki 3D Spirit" />}

          {/* Floating decorative product context chips (hidden while Nano speech bubble is open to prevent overlap) */}
          {!showSpeechBubble ? (
            <>
              <div className="pointer-events-none absolute bottom-3 left-2 hidden items-center gap-2 rounded-full border border-slate-200/80 bg-white/90 px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-lg backdrop-blur sm:inline-flex dark:border-slate-700/80 dark:bg-slate-900/85 dark:text-slate-100">
                <KikiAvatar state={effectiveState} size={18} />
                <span>{chipAsk}</span>
                <kbd className="rounded bg-slate-200/80 px-1.5 py-0.5 font-sans text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">⌘J</kbd>
              </div>

              <div className="pointer-events-none absolute right-2 top-4 hidden items-center gap-1.5 rounded-full border border-blue-500/20 bg-white/85 px-3 py-1 text-[11px] font-semibold text-blue-700 shadow-md backdrop-blur sm:inline-flex dark:border-sky-400/25 dark:bg-slate-900/85 dark:text-sky-300">
                <FiTerminal className="h-3.5 w-3.5" />
                <span>{chipRuntime}</span>
              </div>

              <div className="pointer-events-none absolute bottom-3 right-2 hidden items-center gap-1.5 rounded-full border border-indigo-500/20 bg-white/85 px-3 py-1 text-[11px] font-semibold text-indigo-700 shadow-md backdrop-blur sm:inline-flex dark:border-indigo-400/25 dark:bg-slate-900/85 dark:text-indigo-300">
                <FiCpu className="h-3.5 w-3.5" />
                <span>{chipMcp}</span>
              </div>
            </>
          ) : null}

          {/* Floating Kiki Speech Bubble for Live Gemini Nano Replies */}
          {showSpeechBubble ? (
            <div
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              role="status"
              aria-live="polite"
              className="absolute inset-x-2 bottom-2 z-20 max-h-40 overflow-y-auto rounded-2xl border border-sky-400/30 bg-white/95 px-3.5 py-2.5 text-left shadow-xl backdrop-blur-md dark:border-sky-400/25 dark:bg-slate-900/95"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="truncate text-[11px] font-medium text-slate-400 dark:text-slate-500">{lastQuestion}</p>
                {!isGenerating ? (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveReply(null)
                      setLastQuestion(null)
                    }}
                    aria-label="Close reply"
                    className="shrink-0 rounded-md p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  >
                    <FiX className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
              {activeReply ? (
                <p className="mt-1 text-xs leading-[1.65] text-slate-800 dark:text-slate-100 sm:text-[13px]">{activeReply}</p>
              ) : isPreparingModel ? (
                <div className="mt-2 space-y-1.5" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={activeProgressPct} aria-label={activeProgressLabel}>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-sky-700 dark:text-sky-300">{activeProgressLabel}</span>
                    <span className="shrink-0 font-mono text-[11px] font-semibold text-sky-600 dark:text-sky-400">{activeProgressPct}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/85 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-sky-400 via-blue-500 to-indigo-500 transition-[width] duration-200 ease-out"
                      style={{ width: `${activeProgressPct}%` }}
                    />
                  </div>
                </div>
              ) : (
                <p className="mt-1 animate-pulse text-xs leading-[1.65] text-sky-600 dark:text-sky-300 sm:text-[13px]">{nanoChat.thinkingLabel}</p>
              )}
            </div>
          ) : null}
        </div>

        {/* Bottom Zone: Direct Cross-Platform Local AI Chat Bar + Project Quick Prompts when available, Activate CTA when downloadable, or 3D Hint */}
        <div className="relative z-10 mt-1.5">
          {isLocalReady ? (
            <div className="space-y-2">
              <div className="px-1">
                <p className="text-[11.5px] font-medium leading-[1.45] text-slate-600 dark:text-slate-300">{nanoChat.introText}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {nanoChat.quickPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={isGenerating}
                      onClick={() => void sendPromptToKiki(prompt)}
                      className="rounded-full border border-sky-500/25 bg-white/85 px-2.5 py-1 text-[11.5px] font-medium leading-none text-blue-700 shadow-sm transition hover:border-blue-500/50 hover:bg-blue-50 disabled:opacity-45 dark:border-sky-400/25 dark:bg-slate-900/80 dark:text-sky-300 dark:hover:border-sky-400/50 dark:hover:bg-slate-800/90"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>

              <form onSubmit={handleSendNanoChat} className="flex items-center gap-2">
                <input
                  type="text"
                  value={chatInput}
                  onFocus={handleInputFocusPrewarm}
                  onChange={(e) => setChatInput(e.target.value)}
                  onCompositionStart={() => {
                    isComposingRef.current = true
                  }}
                  onCompositionEnd={() => {
                    isComposingRef.current = false
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && isGenerating) {
                      e.preventDefault()
                      handleStopGeneration()
                    }
                  }}
                  placeholder={nanoChat.placeholder}
                  maxLength={500}
                  disabled={isGenerating}
                  className="h-9 min-w-0 flex-1 rounded-full border border-slate-200/90 bg-white/90 px-4 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:opacity-65 sm:text-[13px] dark:border-slate-700/90 dark:bg-slate-900/90 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400"
                />
                {isGenerating ? (
                  <button
                    type="button"
                    onClick={handleStopGeneration}
                    aria-label={nanoChat.stopLabel}
                    title={nanoChat.stopLabel}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-500 text-white shadow-sm transition hover:bg-rose-600"
                  >
                    <FiSquare className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!chatInput.trim()}
                    aria-label={nanoChat.sendLabel}
                    title={nanoChat.sendLabel}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-r from-blue-500 to-indigo-600 text-white shadow-sm transition hover:brightness-105 disabled:opacity-45"
                  >
                    <FiSend className="h-3.5 w-3.5" />
                  </button>
                )}
              </form>
            </div>
          ) : isLocalDownloadable ? (
            <div className="flex items-center justify-center">
              <button
                type="button"
                onClick={() => void handleActivateLocalAi()}
                className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/35 bg-white/90 px-4 py-1.5 text-xs font-semibold text-blue-600 shadow-sm transition hover:border-blue-500/50 hover:bg-blue-50 dark:border-sky-400/30 dark:bg-slate-900/85 dark:text-sky-300 dark:hover:bg-slate-800"
              >
                <FiZap className="h-3.5 w-3.5 text-sky-500" />
                <span>{nanoChat.activateCta}</span>
              </button>
            </div>
          ) : isPreparingModel ? (
            <div
              className="rounded-2xl border border-sky-400/30 bg-white/90 px-4 py-2.5 shadow-sm backdrop-blur dark:border-sky-400/25 dark:bg-slate-900/85"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={activeProgressPct}
              aria-label={activeProgressLabel}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-sky-700 dark:text-sky-300">{activeProgressLabel}</span>
                <span className="shrink-0 font-mono text-[11px] font-semibold text-sky-600 dark:text-sky-400">{activeProgressPct}%</span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/85 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-400 via-blue-500 to-indigo-500 transition-[width] duration-200 ease-out"
                  style={{ width: `${activeProgressPct}%` }}
                />
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-center">
              <p className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/70 bg-white/80 px-3.5 py-1 text-center text-xs text-slate-600 backdrop-blur dark:border-slate-800 dark:bg-slate-900/75 dark:text-slate-400">
                <FiZap className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                <span>{hintText}</span>
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
