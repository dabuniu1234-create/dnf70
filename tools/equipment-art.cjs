// Repack the hand-painted WebPs for Phaser. Run with sharp installed as a tooling dependency.
const sharp = require('sharp')
const ids = require('../src/data/equipment-icon-ids.json')
const root = 'public/assets/icons/equipment/'
const columns = 16
const size = 64

async function pack() {
  const layers = await Promise.all(ids.map(async (id, index) => {
    const icon = sharp(root + id + '.webp')
    const meta = await icon.metadata()
    if (!meta.hasAlpha || meta.width !== 128 || meta.height !== 128) throw Error(id)
    return {
      input: await icon.resize(size, size).png().toBuffer(),
      left: index % columns * size,
      top: Math.floor(index / columns) * size,
    }
  }))
  await sharp({ create: {
    width: columns * size, height: Math.ceil(ids.length / columns) * size,
    channels: 4, background: '#00000000',
  } }).composite(layers).webp({ lossless: true }).toFile(root + 'atlas.webp')
}
pack().catch(error => { console.error(error); process.exitCode = 1 })
