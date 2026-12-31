/** Things remembered between visits. Storage can be full or blocked, in which case the app still works until it is closed. */
export function readStored(key, fallback) {
  try {
    const raw = localStorage.getItem(`openDice_${key}`)
    return raw ? JSON.parse(raw) : fallback
  } catch { return fallback }
}

/** @returns {boolean} whether it was kept */
export function store(key, value) {
  try {
    if (value === null) localStorage.removeItem(`openDice_${key}`)
    else localStorage.setItem(`openDice_${key}`, JSON.stringify(value))
    return true
  } catch { return false }
}

/** Settings with saved values put in place of the usual ones, leaving out any that no longer exist or make no sense */
export function mergeSettings(usual, saved) {
  if (!saved || typeof saved !== 'object') return usual
  return Object.fromEntries(Object.entries(usual).map(([key, value]) => {
    const other = saved[key]
    if (value && typeof value === 'object') return [key, mergeSettings(value, other)]
    return [key, typeof other === typeof value && (typeof other !== 'number' || Number.isFinite(other)) ? other : value]
  }))
}
