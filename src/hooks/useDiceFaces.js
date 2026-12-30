import { useMemo } from 'react'
import { describeDie } from '../modeling/buildDie.js'

/** Face descriptors for the current die; pass a memoised die so they stay stable */
export function useDiceFaces(die) {
  return useMemo(() => describeDie(die), [die])
}
