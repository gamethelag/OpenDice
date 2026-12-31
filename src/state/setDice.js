/** Designs are kept by set member (or none, for a single die), type and shape */
export const designKey = (member, type, shape) => `${member ?? ''}|${type}/${shape ?? ''}`

export const DESIGN_FIELDS = ['sizeInMM', 'secondSize', 'd2Sides', 'd2Height', 'd8Height', 'd10Radius', 'pose', 'rounding', 'faces', 'pinLocations']

/** "Dragon" is shown as "Dragon set", but "My first set" or "Crystal set, Rye" as it is */
export const setTitle = name => (/\bset\b/i.test(name.trim()) ? name.trim() : `${name.trim()} set`)

/** What to call the set being made */
export const setLabel = dieSet => (dieSet.owned ? 'own dice' : setTitle(dieSet.name))

/** Name to offer when saving a set: "Crystal set, Caesar Dressing", with the font used most. Once saved, it keeps its name. */
export function suggestSetName(dieSet, dice, fonts) {
  if (dieSet.savedId || dieSet.owned) return dieSet.name
  const font = fonts[mostUsedFont(dice, fonts)]?.name
  return font ? `${setTitle(dieSet.name)}, ${font}` : setTitle(dieSet.name)
}

/** The font used most on some dice */
export function mostUsedFont(dice, fonts) {
  const uses = new Map()
  for (const { fontIndex } of dice.flatMap(d => d.faces).flatMap(f => f.texts)) uses.set(fontIndex, (uses.get(fontIndex) ?? 0) + 1)
  const [most] = [...uses].filter(([i]) => fonts[i]).sort((a, b) => b[1] - a[1])
  return most ? most[0] : 0
}

/** What to engrave on the lid of a set's case, for buildCase, or null. The name and font follow the set until chosen. */
export function markFor({ caseSettings: { named, name, nameFont, nameSize, nameX, nameY, logo, logoSize, logoX, logoY }, dieSet, loadedFonts }, dice) {
  if (!named && !logo) return null
  const chosen = loadedFonts.find(f => f.name === nameFont)
  return {
    name: named ? { text: name ?? dieSet.name, font: chosen ?? loadedFonts[mostUsedFont(dice, loadedFonts)], size: nameSize, x: nameX, y: nameY } : null,
    logo: logo && { svgData: logo.svgData, size: logoSize, x: logoX, y: logoY },
  }
}

/** For saving: faces refer to fonts by position, which changes when you upload one, so note their names */
export const nameFonts = (faces, fonts) => faces.map(f => ({
  ...f, texts: f.texts.map(t => ({ ...t, fontName: fonts[t.fontIndex]?.name })),
}))

/** For opening: find the fonts by name again. One that is no longer there becomes the default font. */
export function findFonts(faces, fonts) {
  const standard = Math.max(0, fonts.findIndex(f => !f.userUploaded))
  return faces.map(f => ({
    ...f,
    texts: f.texts.map(({ fontName, ...t }) => {
      if (!fontName) return t // saved before names were kept
      const at = fonts.findIndex(x => x.name === fontName)
      return { ...t, fontIndex: at < 0 ? standard : at }
    }),
  }))
}

/** Every die in the set being made, with its design, or null when making a single die */
export function getSetDice(state) {
  if (!state.dieSet || !state.activeMember) return null
  return state.dieSet.members.map(({ id, diceType, diceShape }) => ({
    id, diceType, diceShape,
    ...(id === state.activeMember
      ? Object.fromEntries(DESIGN_FIELDS.map(k => [k, state[k]])) // still being edited
      : state.designs[designKey(id, diceType, diceShape)]),
  }))
}

/** The dice to make a mold for: the whole set, or the single die being made */
export const getMoldDice = state => getSetDice(state) ?? [{
  id: 'single', diceType: state.diceType, diceShape: state.diceShape, ...Object.fromEntries(DESIGN_FIELDS.map(k => [k, state[k]])),
}]
