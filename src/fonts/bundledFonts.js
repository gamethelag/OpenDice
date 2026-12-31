/*
 * Fonts that come with the app, from public/fonts. Licences are in
 * public/fonts/licenses.
 *
 * Saved dice refer to fonts by position, so only ever add to the end.
 * Files must be genuine TTF or OTF: Google Fonts' web API serves WOFF2, which
 * opentype.js cannot read. Check that a new font's thinnest strokes are at
 * least 0.25 mm at a size of 6 mm, or its numbers will not print.
 */
export const BUNDLED_FONTS = [
  { name: 'Arimo', file: 'Arimo-Regular.ttf', group: 'Plain' },
  { name: 'Bebas Neue', file: 'BebasNeue-Regular.ttf', group: 'Plain' },
  { name: 'Medieval Sharp', file: 'MedievalSharp.ttf', group: 'Medieval' },
  { name: 'Almendra Regular', file: 'Almendra-Regular.ttf', group: 'Medieval' },
  { name: 'Almendra Bold', file: 'Almendra-Bold.ttf', group: 'Medieval' },
  { name: 'Pirata One', file: 'PirataOne-Regular.ttf', group: 'Blackletter' },
  { name: 'Metamorphous', file: 'Metamorphous-Regular.ttf', group: 'Fantasy' },
  { name: 'Cinzel Decorative', file: 'CinzelDecorative-Bold.ttf', group: 'Fantasy' },
  { name: 'Macondo Swash', file: 'MacondoSwashCaps-Regular.ttf', group: 'Fantasy' },
  { name: 'Eagle Lake', file: 'EagleLake-Regular.ttf', group: 'Fantasy' },
  { name: 'Caesar Dressing', file: 'CaesarDressing-Regular.ttf', group: 'Fantasy' },
  { name: 'Risque', file: 'Risque-Regular.ttf', group: 'Fantasy' },
  { name: 'Uncial Antiqua', file: 'UncialAntiqua-Regular.ttf', group: 'Medieval' },
  { name: 'Unifraktur Cook', file: 'UnifrakturCook-Bold.ttf', group: 'Blackletter' },
  { name: 'New Rocker', file: 'NewRocker-Regular.ttf', group: 'Blackletter' },
  { name: 'Germania One', file: 'GermaniaOne-Regular.ttf', group: 'Blackletter' },
  { name: 'Rye', file: 'Rye-Regular.ttf', group: 'Western' },
  { name: 'Sancreek', file: 'Sancreek-Regular.ttf', group: 'Western' },
  { name: 'Creepster', file: 'Creepster-Regular.ttf', group: 'Horror' },
  { name: 'Eater', file: 'Eater-Regular.ttf', group: 'Horror' },
  { name: 'Nosifer', file: 'Nosifer-Regular.ttf', group: 'Horror' },
  { name: 'Audiowide', file: 'Audiowide-Regular.ttf', group: 'Retro and sci-fi' },
  { name: 'Bungee', file: 'Bungee-Regular.ttf', group: 'Retro and sci-fi' },
  { name: 'Berkshire Swash', file: 'BerkshireSwash-Regular.ttf', group: 'Retro and sci-fi' },
  { name: 'Fascinate', file: 'Fascinate-Regular.ttf', group: 'Retro and sci-fi' },
]
