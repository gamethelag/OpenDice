import { create } from 'zustand'
import { readStored, store, mergeSettings } from '../state/stored.js'
import { THINNEST, LEAST_SIDE } from './moldPlan.js'

// Sizes are in mm, except that capPercent is a percentage; see planMold. Zero for the pot means any size, and for the price that it isn't known.
export const USUAL_MOLD = {
  shape: 'round', hold: 'printed', clipWide: 41, layout: 'all', side: 13, between: 8, beyond: 5, capPercent: 100, gap: 0.3,
  label: '', labelHigh: 9, labelSpan: 150, // a stamp for the top of the silicone: its words, the height of a capital, and the widest mold it goes across
  potDiameter: 0, potHeight: 0,
  format: '3mf', // of the exported files, or 'stl', which has no colors
  density: 1.1, price: 0, extra: 10, // of the silicone: g/ml, cost per kg, and how much more to mix (%)
}

/** The least that each thickness of silicone can be */
export const LEAST_SILICONE = { side: LEAST_SIDE, between: THINNEST, beyond: THINNEST }
/** Saved settings, with any silicone that is thinner than that put back to the usual */
const readSettings = () => {
  const saved = readStored('mold', {})
  const settings = mergeSettings(USUAL_MOLD, saved)
  if (!saved?.capPercent) settings.beyond = USUAL_MOLD.beyond // from when more was usual
  for (const [key, least] of Object.entries(LEAST_SILICONE)) if (settings[key] < least) settings[key] = USUAL_MOLD[key]
  return settings
}

export const useMoldStore = create(set => ({
  settings: readSettings(),
  setSetting: (key, value) => set(state => {
    const settings = { ...state.settings, [key]: value }
    store('mold', settings)
    return { settings }
  }),
  resetSizes: () => set(state => {
    const { shape, hold, clipWide, format, label, labelHigh, labelSpan, potDiameter, potHeight, density, price, extra } = state.settings
    const settings = { ...USUAL_MOLD, shape, hold, clipWide, format, label, labelHigh, labelSpan, potDiameter, potHeight, density, price, extra }
    store('mold', settings)
    return { settings }
  }),
  pour: 'body', // which of the two pours is shown, 'body' or 'cap'
  setPour: (pour) => set({ pour }),
  exploded: false, // whether the parts are shown pulled apart
  setExploded: (exploded) => set({ exploded }),
  shown: 0, // which mold, when each die has its own
  setShown: (shown) => set({ shown }),
}))

/** What to mix for a pour of some ml: { ml, grams, cost }, with some to spare. cost is null if the price isn't known. */
export function silicone(ml, { density, price, extra }) {
  const mixed = ml * (1 + extra / 100), grams = mixed * density
  return { ml: mixed, grams, cost: price > 0 ? grams / 1000 * price : null }
}
