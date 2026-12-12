import bwip from 'bwip-js'
import { writeFile } from 'node:fs/promises'
for (const [file, bcid, text] of [
  ['bottle', 'ean13', '020000000001'],
  ['carton', 'ean13', '020000000002'],
  ['tea', 'qrcode', 'DEMO-TEA-250'],
  ['mini', 'ean8', '2000001'],
  ['cup', 'upca', '01234567890'],
]) {
  const png = await bwip.toBuffer({
    bcid,
    text,
    scale: 5,
    padding: 15,
    backgroundcolor: 'FFFFFF',
    ...(bcid === 'qrcode' ? {} : { height: 24, includetext: true }),
  })
  await writeFile(new URL('../public/samples/' + file + '.png', import.meta.url), png)
}
