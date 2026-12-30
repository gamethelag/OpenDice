/** Designs are kept by set member (or none, for a single die), type and shape */
export const designKey = (member, type, shape) => `${member ?? ''}|${type}/${shape ?? ''}`

export const DESIGN_FIELDS = ['sizeInMM', 'secondSize', 'd2Sides', 'd2Height', 'd8Height', 'd10Radius', 'pose', 'rounding', 'faces', 'pinLocations']

/** "Dragon" is shown as "Dragon set", but "My first set" or "Crystal set, Rye" as it is */
export const setTitle = name => (/\bset\b/i.test(name.trim()) ? name.trim() : `${name.trim()} set`)

/** Name to offer when saving a set: "Crystal set, Caesar Dressing", with the font used most. Once saved, it keeps its name. */
export function suggestSetName(dieSet, dice, fonts) {
  if (dieSet.savedId) return dieSet.name
  const uses = new Map()
  for (const { fontIndex } of dice.flatMap(d => d.faces).flatMap(f => f.texts)) {
    const font = fonts[fontIndex]?.name
    if (font) uses.set(font, (uses.get(font) ?? 0) + 1)
  }
  const [most] = [...uses].sort((a, b) => b[1] - a[1])
  return most ? `${setTitle(dieSet.name)}, ${most[0]}` : setTitle(dieSet.name)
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
