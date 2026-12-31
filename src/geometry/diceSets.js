/** Ready-made sets. Each die is [type, shape]; a null shape is the usual one. */
const STANDARD = [['d4', null], ['d6', null], ['d8', null], ['d10', null], ['d%', null], ['d12', null], ['d20', null]]

export const DICE_SETS = [
  {
    id: 'standard', name: 'Standard', dice: STANDARD,
    about: 'The seven dice used by most tabletop games.',
  },
  {
    id: 'advantage', name: 'Standard + advantage', dice: [...STANDARD, ['d20', null]],
    about: 'The same seven, and a second D20 for rolling twice.',
  },
  {
    id: 'crystal', name: 'Crystal',
    dice: [['d4', 'crystal'], ['d6', 'crystal'], ['d8', 'crystal'], ['d10', 'crystal'], ['d%', 'crystal'], ['d12', 'crystal'], ['d20', 'pyramid']],
    about: 'Long crystals that roll on their sides. The D20 is a double pyramid.',
  },
  {
    // There is no twisted D20, as the shape only works up to a D12
    id: 'twisted', name: 'Twisted crystal',
    dice: [['d4', 'twisted'], ['d6', 'twisted'], ['d8', 'kite-crystal'], ['d10', 'kite-crystal'], ['d%', 'kite-crystal'], ['d12', 'kite-crystal'], ['d20', null]],
    about: 'Slender crystals with twisted ends and sharp tips, and a standard D20.',
  },
  {
    id: 'stretched', name: 'Stretched',
    dice: [['d4', 'crystal'], ['d6', 'stretched'], ['d8', 'stretched'], ['d10', 'stretched'], ['d%', 'stretched'], ['d12', 'stretched'], ['d20', 'stretched']],
    about: 'Tall, narrow dice that come to a point. The D4 is a crystal.',
  },
]
