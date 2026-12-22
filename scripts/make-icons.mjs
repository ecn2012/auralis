// Generates the application icon files (PNG sizes + Windows ICO) from resources/icon.svg.
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import pngToIco from 'png-to-ico'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const svg = await readFile(resolve(root, 'resources/icon.svg'))
await mkdir(resolve(root, 'build'), { recursive: true })
await mkdir(resolve(root, 'resources/icons'), { recursive: true })

const sizes = [16, 24, 32, 48, 64, 128, 256, 512]
const pngBuffers = []
for (const size of sizes) {
  const buf = await sharp(svg, { density: 300 }).resize(size, size).png().toBuffer()
  await writeFile(resolve(root, `resources/icons/${size}x${size}.png`), buf)
  if (size <= 256) pngBuffers.push(buf)
  if (size === 512) await writeFile(resolve(root, 'resources/icon.png'), buf)
}
await writeFile(resolve(root, 'build/icon.png'), await sharp(svg, { density: 300 }).resize(512, 512).png().toBuffer())
const ico = await pngToIco(pngBuffers)
await writeFile(resolve(root, 'build/icon.ico'), ico)
console.log('Icons generated in build/ and resources/icons/')
