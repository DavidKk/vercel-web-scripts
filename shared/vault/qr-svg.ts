/**
 * Zero-dependency offline ISO/IEC 18004 QR Code SVG generator (Versions 1..10, EC Level L, Byte Mode).
 *
 * Used strictly locally inside the Extension Admin UI (`admin.html#vault/settings`) to render
 * `otpauth://totp/...` QR codes without sending sensitive TOTP secrets to any external network service.
 */

interface QrVersionSpec {
  version: number
  totalCodewords: number
  ecCodewordsPerBlock: number
  group1Blocks: number
  group1DataCodewords: number
  group2Blocks: number
  group2DataCodewords: number
  alignmentCenters: number[]
}

/** ISO/IEC 18004 Table 9 & Annex E specifications for Versions 1..10 at Error Correction Level L. */
const QR_LEVEL_L_SPECS: readonly QrVersionSpec[] = [
  { version: 1, totalCodewords: 26, ecCodewordsPerBlock: 7, group1Blocks: 1, group1DataCodewords: 19, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [] },
  { version: 2, totalCodewords: 44, ecCodewordsPerBlock: 10, group1Blocks: 1, group1DataCodewords: 34, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 18] },
  { version: 3, totalCodewords: 70, ecCodewordsPerBlock: 15, group1Blocks: 1, group1DataCodewords: 55, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 22] },
  { version: 4, totalCodewords: 100, ecCodewordsPerBlock: 20, group1Blocks: 1, group1DataCodewords: 80, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 26] },
  { version: 5, totalCodewords: 134, ecCodewordsPerBlock: 26, group1Blocks: 1, group1DataCodewords: 108, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 30] },
  { version: 6, totalCodewords: 172, ecCodewordsPerBlock: 18, group1Blocks: 2, group1DataCodewords: 68, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 34] },
  { version: 7, totalCodewords: 196, ecCodewordsPerBlock: 20, group1Blocks: 2, group1DataCodewords: 78, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 22, 38] },
  { version: 8, totalCodewords: 242, ecCodewordsPerBlock: 24, group1Blocks: 2, group1DataCodewords: 97, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 24, 42] },
  { version: 9, totalCodewords: 292, ecCodewordsPerBlock: 30, group1Blocks: 2, group1DataCodewords: 116, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 26, 46] },
  { version: 10, totalCodewords: 346, ecCodewordsPerBlock: 18, group1Blocks: 2, group1DataCodewords: 68, group2Blocks: 2, group2DataCodewords: 69, alignmentCenters: [6, 28, 50] },
]

function gfMul(x: number, y: number): number {
  let res = 0
  let a = x
  let b = y
  for (let i = 7; i >= 0; i -= 1) {
    res = (res << 1) ^ ((res >>> 7) * 0x11d)
    res ^= ((b >>> i) & 1) * a
  }
  return res
}

function computeReedSolomonDivisor(degree: number): Uint8Array {
  const result = new Uint8Array(degree)
  result[degree - 1] = 1
  let root = 1
  for (let i = 0; i < degree; i += 1) {
    for (let j = 0; j < degree; j += 1) {
      result[j] = gfMul(result[j], root)
      if (j + 1 < degree) {
        result[j] ^= result[j + 1]
      }
    }
    root = gfMul(root, 0x02)
  }
  return result
}

function computeReedSolomonRemainder(data: Uint8Array, divisor: Uint8Array): Uint8Array {
  const result = new Uint8Array(divisor.length)
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ result[0]
    result.copyWithin(0, 1)
    result[divisor.length - 1] = 0
    for (let j = 0; j < divisor.length; j += 1) {
      result[j] ^= gfMul(divisor[j], factor)
    }
  }
  return result
}

function selectSpec(byteLen: number): QrVersionSpec {
  for (const spec of QR_LEVEL_L_SPECS) {
    const totalDataCodewords = spec.group1Blocks * spec.group1DataCodewords + spec.group2Blocks * spec.group2DataCodewords
    const countBits = spec.version <= 9 ? 8 : 16
    const maxBytes = Math.floor((totalDataCodewords * 8 - 4 - countBits) / 8)
    if (byteLen <= maxBytes) {
      return spec
    }
  }
  throw new Error(`Payload length (${byteLen} bytes) exceeds offline QR generator limit (271 bytes).`)
}

function encodeDataCodewords(bytes: Uint8Array, spec: QrVersionSpec): Uint8Array {
  const totalDataCodewords = spec.group1Blocks * spec.group1DataCodewords + spec.group2Blocks * spec.group2DataCodewords
  const capacityBits = totalDataCodewords * 8
  const bits: number[] = []
  const pushBits = (val: number, len: number): void => {
    for (let i = len - 1; i >= 0; i -= 1) {
      bits.push((val >>> i) & 1)
    }
  }

  // Byte mode indicator (0100) + character count
  pushBits(0b0100, 4)
  pushBits(bytes.length, spec.version <= 9 ? 8 : 16)
  for (let i = 0; i < bytes.length; i += 1) {
    pushBits(bytes[i], 8)
  }

  // Terminator (up to 4 zero bits) & byte boundary alignment
  const terminatorLen = Math.min(4, capacityBits - bits.length)
  pushBits(0, terminatorLen)
  while (bits.length % 8 !== 0) {
    bits.push(0)
  }

  // Alternating pad bytes 0xEC, 0x11
  let padToggle = 0
  while (bits.length < capacityBits) {
    pushBits(padToggle === 0 ? 0xec : 0x11, 8)
    padToggle ^= 1
  }

  const out = new Uint8Array(totalDataCodewords)
  for (let i = 0; i < totalDataCodewords; i += 1) {
    let byte = 0
    for (let b = 0; b < 8; b += 1) {
      byte = (byte << 1) | bits[i * 8 + b]
    }
    out[i] = byte
  }
  return out
}

function interleaveBlocks(dataCodewords: Uint8Array, spec: QrVersionSpec): Uint8Array {
  const divisor = computeReedSolomonDivisor(spec.ecCodewordsPerBlock)
  const dataBlocks: Uint8Array[] = []
  const ecBlocks: Uint8Array[] = []
  let offset = 0

  for (let i = 0; i < spec.group1Blocks; i += 1) {
    const block = dataCodewords.slice(offset, offset + spec.group1DataCodewords)
    offset += spec.group1DataCodewords
    dataBlocks.push(block)
    ecBlocks.push(computeReedSolomonRemainder(block, divisor))
  }
  for (let i = 0; i < spec.group2Blocks; i += 1) {
    const block = dataCodewords.slice(offset, offset + spec.group2DataCodewords)
    offset += spec.group2DataCodewords
    dataBlocks.push(block)
    ecBlocks.push(computeReedSolomonRemainder(block, divisor))
  }

  const result = new Uint8Array(spec.totalCodewords)
  let outIdx = 0
  const maxDataLen = Math.max(spec.group1DataCodewords, spec.group2DataCodewords)
  for (let col = 0; col < maxDataLen; col += 1) {
    for (const block of dataBlocks) {
      if (col < block.length) {
        result[outIdx] = block[col]
        outIdx += 1
      }
    }
  }
  for (let col = 0; col < spec.ecCodewordsPerBlock; col += 1) {
    for (const ec of ecBlocks) {
      result[outIdx] = ec[col]
      outIdx += 1
    }
  }
  return result
}

function computeFormatBits(mask: number): number {
  // EC Level L = 01
  const data = (0b01 << 3) | mask
  let rem = data
  for (let i = 0; i < 10; i += 1) {
    rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
  }
  return ((data << 10) | rem) ^ 0x5412
}

function computeVersionBits(version: number): number {
  let rem = version
  for (let i = 0; i < 12; i += 1) {
    rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25)
  }
  return (version << 12) | rem
}

function applyMaskBit(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0:
      return (row + col) % 2 === 0
    case 1:
      return row % 2 === 0
    case 2:
      return col % 3 === 0
    case 3:
      return (row + col) % 3 === 0
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0
    default:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0
  }
}

function computePenaltyScore(modules: boolean[][], size: number): number {
  let score = 0
  // Rule 1: runs of >= 5 identical modules in row/col
  for (let r = 0; r < size; r += 1) {
    let runColor = modules[r][0]
    let runLen = 1
    for (let c = 1; c < size; c += 1) {
      if (modules[r][c] === runColor) {
        runLen += 1
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5)
        runColor = modules[r][c]
        runLen = 1
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5)
  }
  for (let c = 0; c < size; c += 1) {
    let runColor = modules[0][c]
    let runLen = 1
    for (let r = 1; r < size; r += 1) {
      if (modules[r][c] === runColor) {
        runLen += 1
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5)
        runColor = modules[r][c]
        runLen = 1
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5)
  }
  // Rule 2: 2x2 blocks
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const color = modules[r][c]
      if (modules[r][c + 1] === color && modules[r + 1][c] === color && modules[r + 1][c + 1] === color) {
        score += 3
      }
    }
  }
  return score
}

/**
 * Encode a UTF-8 string into a square boolean QR module matrix (`true` = dark module).
 * @param text UTF-8 input payload (up to 271 bytes)
 * @returns 2D boolean matrix representing dark/light QR modules
 */
export function encodeQrCodeMatrix(text: string): boolean[][] {
  const utf8 = new TextEncoder().encode(text)
  const spec = selectSpec(utf8.length)
  const size = 17 + spec.version * 4
  const modules: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false))
  const isFunction: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false))

  const setFunctionModule = (r: number, c: number, dark: boolean): void => {
    if (r < 0 || r >= size || c < 0 || c >= size) return
    modules[r][c] = dark
    isFunction[r][c] = true
  }

  const drawFinder = (centerR: number, centerC: number): void => {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy))
        setFunctionModule(centerR + dy, centerC + dx, dist !== 2 && dist !== 4)
      }
    }
  }

  const drawAlignment = (centerR: number, centerC: number): void => {
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        setFunctionModule(centerR + dy, centerC + dx, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
      }
    }
  }

  // 1. Finder patterns + separators
  drawFinder(3, 3)
  drawFinder(3, size - 4)
  drawFinder(size - 4, 3)

  // 2. Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    setFunctionModule(6, i, i % 2 === 0)
    setFunctionModule(i, 6, i % 2 === 0)
  }

  // 3. Alignment patterns
  const centers = spec.alignmentCenters
  for (let i = 0; i < centers.length; i += 1) {
    for (let j = 0; j < centers.length; j += 1) {
      const isFinderCorner = (i === 0 && j === 0) || (i === 0 && j === centers.length - 1) || (i === centers.length - 1 && j === 0)
      if (!isFinderCorner) {
        drawAlignment(centers[i], centers[j])
      }
    }
  }

  // 4. Reserve format information & dark module
  const writeFormatInfo = (target: boolean[][], mask: number): void => {
    const bits = computeFormatBits(mask)
    for (let i = 0; i <= 5; i += 1) target[8][i] = ((bits >>> (14 - i)) & 1) === 1
    target[8][7] = ((bits >>> 8) & 1) === 1
    target[8][8] = ((bits >>> 7) & 1) === 1
    target[7][8] = ((bits >>> 6) & 1) === 1
    for (let i = 9; i < 15; i += 1) target[14 - i][8] = ((bits >>> (14 - i)) & 1) === 1

    for (let i = 0; i < 8; i += 1) target[8][size - 1 - i] = ((bits >>> i) & 1) === 1
    for (let i = 8; i < 15; i += 1) target[size - 15 + i][8] = ((bits >>> i) & 1) === 1
    target[size - 8][8] = true
  }

  // Mark format & version areas as function modules
  for (let i = 0; i < 9; i += 1) {
    if (i !== 6) {
      isFunction[8][i] = true
      isFunction[i][8] = true
    }
  }
  for (let i = 0; i < 8; i += 1) {
    isFunction[8][size - 1 - i] = true
    isFunction[size - 1 - i][8] = true
  }
  modules[size - 8][8] = true

  if (spec.version >= 7) {
    const vBits = computeVersionBits(spec.version)
    for (let i = 0; i < 18; i += 1) {
      const bit = ((vBits >>> i) & 1) === 1
      const a = size - 11 + (i % 3)
      const b = Math.floor(i / 3)
      setFunctionModule(b, a, bit)
      setFunctionModule(a, b, bit)
    }
  }

  // 5. Zig-zag codeword bit placement
  const codewords = interleaveBlocks(encodeDataCodewords(utf8, spec), spec)
  let bitIdx = 0
  const totalBits = codewords.length * 8
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let vert = 0; vert < size; vert += 1) {
      for (let j = 0; j < 2; j += 1) {
        const col = right - j
        const upward = ((right + 1) & 2) === 0
        const row = upward ? size - 1 - vert : vert
        if (!isFunction[row][col] && bitIdx < totalBits) {
          modules[row][col] = ((codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) === 1
          bitIdx += 1
        }
      }
    }
  }

  // 6. Pick optimal mask (0..7)
  let bestMask = 0
  let bestPenalty = Number.POSITIVE_INFINITY
  let bestGrid = modules

  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = modules.map((row, r) => row.map((cell, c) => (!isFunction[r][c] && applyMaskBit(mask, r, c) ? !cell : cell)))
    writeFormatInfo(candidate, mask)
    const penalty = computePenaltyScore(candidate, size)
    if (penalty < bestPenalty) {
      bestPenalty = penalty
      bestMask = mask
      bestGrid = candidate
    }
  }
  writeFormatInfo(bestGrid, bestMask)
  return bestGrid
}

/**
 * Render an offline SVG markup string for a QR Code payload (zero external network calls).
 * @param text UTF-8 text (e.g. `otpauth://totp/...`) to encode
 * @param options Optional quiet-zone border width (in modules) and pixel size
 * @returns Self-contained `<svg>` markup string
 */
export function renderQrCodeSvg(text: string, options?: { margin?: number; sizePx?: number }): string {
  const matrix = encodeQrCodeMatrix(text)
  const margin = Math.max(1, options?.margin ?? 2)
  const sizePx = Math.max(96, options?.sizePx ?? 168)
  const count = matrix.length
  const viewSize = count + margin * 2
  const paths: string[] = []

  for (let r = 0; r < count; r += 1) {
    for (let c = 0; c < count; c += 1) {
      if (matrix[r][c]) {
        paths.push(`M${c + margin},${r + margin}h1v1h-1z`)
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${sizePx}" height="${sizePx}" viewBox="0 0 ${viewSize} ${viewSize}" shape-rendering="crispEdges" role="img" aria-label="TOTP QR Code"><rect width="100%" height="100%" fill="#ffffff"/><path d="${paths.join('')}" fill="#0f172a"/></svg>`
}
