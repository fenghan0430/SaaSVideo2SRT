export const bucketWidths = [1, 8, 64, 512, 4096, 32768] as const
const blockSize = bucketWidths[bucketWidths.length - 1]
const littleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1

// Disk format is always signed, little-endian [min, max] pairs.
export function swapIfNeeded(data: Int16Array) {
  if (!littleEndian) {
    for (let i = 0; i < data.length; i++)
      data[i] = (data[i] << 8) | ((data[i] >> 8) & 255)
  }
}

function quantize(value: number) {
  const bounded = Math.max(-1, Math.min(1, value))
  return Math.round(bounded * (bounded < 0 ? 32768 : 32767))
}

// Full blocks align with the coarsest level, so only the final block needs padding logic.
export function reducePeaks(input: Int16Array) {
  const output = new Int16Array(Math.ceil(input.length / 16) * 2)
  for (let i = 0, j = 0; i < input.length; i += 16) {
    let min = input[i]
    let max = input[i + 1]
    for (let k = i + 2; k < Math.min(i + 16, input.length); k += 2) {
      min = Math.min(min, input[k])
      max = Math.max(max, input[k + 1])
    }
    output[j++] = min
    output[j++] = max
  }
  return output
}

export class PeakAccumulator {
  private readonly buffer = new Int16Array(blockSize * 2)
  private offset = 0
  private bucket = 0
  private min = Infinity
  private max = -Infinity
  private origin?: number
  private nextFrame = 0
  private readonly write: (data: Int16Array<ArrayBuffer>) => Promise<void>
  readonly rate: number

  constructor(
    rate: number,
    write: (data: Int16Array<ArrayBuffer>) => Promise<void>
  ) {
    this.rate = rate
    this.write = write
  }

  get seconds() {
    return this.nextFrame / this.rate
  }

  private append() {
    this.buffer[this.offset++] = Number.isFinite(this.min)
      ? quantize(this.min)
      : 0
    this.buffer[this.offset++] = Number.isFinite(this.max)
      ? quantize(this.max)
      : 0
    this.min = Infinity
    this.max = -Infinity
    this.bucket++
  }

  async add(planes: Float32Array[], frames: number, timestamp: number) {
    this.origin ??= Math.max(0, timestamp)
    const first = Math.round((timestamp - this.origin) * this.rate)
    const start = Math.abs(first - this.nextFrame) <= 1 ? this.nextFrame : first
    // Use absolute frame numbers rather than rounding 44.1 frames to 44 per ms.
    for (let i = Math.max(0, this.nextFrame - start); i < frames; i++) {
      const target = Math.floor(((start + i) * 1000) / this.rate)
      while (this.bucket < target) {
        this.append()
        if (this.offset === this.buffer.length) {
          await this.write(this.buffer)
          this.offset = 0
        }
      }
      for (let channel = 0; channel < planes.length; channel++) {
        const sample = planes[channel][i]
        if (!Number.isFinite(sample)) continue
        this.min = Math.min(this.min, sample)
        this.max = Math.max(this.max, sample)
      }
    }
    this.nextFrame = Math.max(this.nextFrame, start + frames)
  }

  async finish() {
    if (!this.nextFrame) throw new Error("没有可解码的音频样本")
    this.append()
    await this.write(this.buffer.subarray(0, this.offset))
  }
}
