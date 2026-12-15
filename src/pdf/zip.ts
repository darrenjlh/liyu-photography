/**
 * 极简 ZIP 打包（STORE 存储，不压缩）。
 * 图片本身已是 jpg/webp 压缩格式，再 deflate 收益极小还拖慢打包，
 * 所以直接原样装进 zip——浏览器零依赖实现，几十张图秒级完成。
 * 文件名按 UTF-8 编码并置 0x0800 标志位，中文文件夹名在 macOS/Windows 解压都正常。
 */

export interface ZipEntry {
  /** zip 内路径，如「上海乐高乐园/06.jpg」 */
  name: string
  /** 必须是普通 ArrayBuffer 支撑的 Uint8Array（不能用 SharedArrayBuffer） */
  data: Uint8Array<ArrayBuffer>
}

/* ---------------- CRC32 ---------------- */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function crc32(data: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/* ---------------- DOS 时间 ---------------- */

function dosDateTime(d: Date): { time: number; date: number } {
  const time =
    (d.getHours() << 11) | (d.getMinutes() << 5) | (Math.floor(d.getSeconds() / 2) & 0x1f)
  const date =
    ((Math.max(0, d.getFullYear() - 1980) & 0x7f) << 9) |
    ((d.getMonth() + 1) << 5) |
    (d.getDate() & 0x1f)
  return { time, date }
}

/** zip 内路径不允许的字符（Windows 保留字符），替换成下划线 */
export function sanitizeZipName(name: string): string {
  return name.replace(/[\\/:*?"<>|\r\n]/g, '_').trim() || '未命名'
}

/**
 * 打包 zip。返回 Blob（各段直接拼装，不复制大数组）。
 * 所有条目用 STORE：crc + 原始长度即可，解压端零额外开销。
 */
export function buildZip(entries: ZipEntry[], now = new Date()): Blob {
  const enc = new TextEncoder()
  const { time, date } = dosDateTime(now)

  /** 各段顺序推入，最后一次性合成 Blob，避免几十 MB 的手动 memcpy */
  const parts: ArrayBufferView[] = []
  /** 中央目录里记录的每个条目信息 */
  const central: { name: Uint8Array; crc: number; size: number; offset: number }[] = []

  let offset = 0
  for (const e of entries) {
    const nameBytes = enc.encode(e.name)
    const crc = crc32(e.data)
    const size = e.data.length

    const local = new Uint8Array(30 + nameBytes.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true) // local file header sig
    lv.setUint16(4, 20, true) // version needed
    lv.setUint16(6, 0x0800, true) // flags: UTF-8 文件名
    lv.setUint16(8, 0, true) // method: STORE
    lv.setUint16(10, time, true)
    lv.setUint16(12, date, true)
    lv.setUint32(14, crc, true)
    lv.setUint32(18, size, true) // compressed
    lv.setUint32(22, size, true) // uncompressed
    lv.setUint16(26, nameBytes.length, true)
    lv.setUint16(28, 0, true) // extra len
    local.set(nameBytes, 30)

    parts.push(local, e.data)
    central.push({ name: nameBytes, crc, size, offset })
    offset += local.length + size
  }

  const cdStart = offset
  for (const c of central) {
    const cd = new Uint8Array(46 + c.name.length)
    const dv = new DataView(cd.buffer)
    dv.setUint32(0, 0x02014b50, true) // central dir sig
    dv.setUint16(4, 20, true) // version made by
    dv.setUint16(6, 20, true) // version needed
    dv.setUint16(8, 0x0800, true) // flags
    dv.setUint16(10, 0, true) // method
    dv.setUint16(12, time, true)
    dv.setUint16(14, date, true)
    dv.setUint32(16, c.crc, true)
    dv.setUint32(20, c.size, true)
    dv.setUint32(24, c.size, true)
    dv.setUint16(28, c.name.length, true)
    // extra/comment/disk/internal attrs 全 0，external attrs = 0（普通文件）
    dv.setUint32(38, 0, true)
    dv.setUint32(42, c.offset, true)
    cd.set(c.name, 46)
    parts.push(cd)
    offset += cd.length
  }
  const cdSize = offset - cdStart

  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054b50, true) // EOCD sig
  ev.setUint16(8, central.length, true)
  ev.setUint16(10, central.length, true)
  ev.setUint32(12, cdSize, true)
  ev.setUint32(16, cdStart, true)
  parts.push(eocd)

  return new Blob(parts as unknown as BlobPart[], { type: 'application/zip' })
}
