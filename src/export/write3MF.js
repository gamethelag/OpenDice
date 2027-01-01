import { zipSync, strToU8 } from 'three/examples/jsm/libs/fflate.module.js'

/*
 * A build plate as a 3MF file, which unlike STL keeps things apart, with their names and colors.
 *
 * The colors are written twice: as the 3MF standard has them, and as the filament numbers that OrcaSlicer and Bambu Studio
 * read from a file of their own. Other slicers may need the filament of a part to be chosen by hand.
 */

const escaped = text => String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const number = v => String(+v.toFixed(5))

/** Up is Y in the app but Z for slicers, so it is stood up to match, as in writeSTL */
const meshXML = ({ points, triangles }, [x0, y0]) => [
  '<mesh><vertices>',
  ...points.map(([x, y, z]) => `<vertex x="${number(x + x0)}" y="${number(y0 - z)}" z="${number(y)}"/>`),
  '</vertices><triangles>',
  ...triangles.map(([a, b, c]) => `<triangle v1="${a}" v2="${b}" v3="${c}"/>`),
  '</triangles></mesh>',
].join('')

/**
 * @param {Array} things     [{ name, parts: [{ name, mesh, color }] }], each mesh as from toMesh, laid out round the middle of the plate. color is a position in `colors`.
 * @param {Array} colors     [{ name, hex }], in the order of the filaments
 * @param {number[]} middle  where the middle of the plate is (mm)
 * @returns {Uint8Array}
 */
export function write3MF(things, colors, middle) {
  const materials = 1
  let id = materials
  const objects = [], items = [], settings = []
  for (const { name, parts } of things) {
    const ids = parts.map(part => {
      objects.push(`<object id="${++id}" type="model" name="${escaped(part.name)}" pid="${materials}" pindex="${part.color}">${meshXML(part.mesh, middle)}</object>`)
      return id
    })
    objects.push(`<object id="${++id}" type="model" name="${escaped(name)}"><components>${ids.map(i => `<component objectid="${i}"/>`).join('')}</components></object>`)
    items.push(`<item objectid="${id}"/>`)
    settings.push(`<object id="${id}"><metadata key="name" value="${escaped(name)}"/><metadata key="extruder" value="${parts[0].color + 1}"/>${
      parts.map((part, i) => `<part id="${ids[i]}" subtype="normal_part"><metadata key="name" value="${escaped(part.name)}"/><metadata key="extruder" value="${part.color + 1}"/></part>`).join('')}</object>`)
  }
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n'
  const files = {
    '[Content_Types].xml': `${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/><Default Extension="config" ContentType="text/xml"/></Types>`,
    '_rels/.rels': `${xml}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`,
    '3D/3dmodel.model': `${xml}<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Application">OpenDice</metadata><resources><basematerials id="${materials}">${
      colors.map(c => `<base name="${escaped(c.name)}" displaycolor="${c.hex}"/>`).join('')}</basematerials>${objects.join('\n')}</resources><build>${items.join('')}</build></model>`,
    'Metadata/model_settings.config': `${xml}<config>${settings.join('')}</config>`,
  }
  return zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])))
}
