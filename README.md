# OpenDice

A browser-based tool for designing and exporting 3D-printable dice. Customize each face with engraved or embossed text and SVG artwork, preview in real time, then download a print-ready STL.

**Live app:** [gamethelag.github.io/OpenDice](https://gamethelag.github.io/OpenDice/)

---

## Features

- **Ready-made sets** — Standard, Standard + advantage (a second D20), Crystal, Twisted crystal and Stretched, or a Custom mix of any dice and styles; style, save and export a whole set at once
- **All standard dice** — D2 (coin/prism), D4, D6, D8, D10, D%, D12, D20
- **Unusual dice** — D3, D5, D7, D14, D16, D24, D30
- **Alternative shapes** — a 45 mm Chonk D20, true odd-sided D3, D5 and D7 crystals, plus crystal, twisted crystal, faceted crystal, stretched, blunt, rhombic and double-pyramid versions of many dice
- **Rounded edges** — round only the corners, or every edge and corner, by as much as you like
- **Print position** — stand a die on an edge or a face, pick any face, edge or corner to be lowest, or turn it to any angle
- **Point down** — every die starts on a point at its full height, with its highest number as near the top as that allows
- **Resin supports** — offset fins, with an optional perforated edge, automatic columns with cone or ball breakaway tips, and an optional raft. Columns can meet the face square-on, hold the corners of numbers, and be added or removed by clicking
- **Per-face engraving / embossing** — cut text into a face or raise it proud of the surface
- **Decorative borders** — line, double, corners, dashes, gems, vine, laurel, waves, Celtic knot, filigree or runic, following the outline of each face; engraved or raised
- **Font support** — 25 bundled typefaces, each previewed in the font list; upload any `.ttf` or `.otf` file
- **SVG artwork** — drag-and-drop an SVG onto any face, set scale, position, and depth
- **Decorator support** — optional underline or dot marker per text entry
- **Colour control** — hex picker for die body colour and engraving colour
- **Live 3D preview** — Three.js viewport with orbit controls; near-instant Canvas 2D texture feedback with a full JSCAD CSG rebuild running in the background
- **Dice library** — save and open named dice and sets, and back everything up to a file you can restore on another computer
- **Undo and redo** — Ctrl+Z and Ctrl+Y, for changes to dice, supports and the case
- **Whole set on one plate** — a set exports as one STL laid out for your resin printer's build plate, or as separate files
- **Print warnings** — points out lines and gaps under 0.25 mm, and artwork too near the edge of a face
- **Resin and cost** — works out how much resin the dice and their supports take
- **Settings that work** — save support or case settings as your defaults, and note how each print went
- **Z stretch compensation** — an advanced export setting for printers that print slightly too tall (0% by default)
- **Dice case** — a case for the whole set, to print on an FDM printer without supports, with a fitted pocket and finger room for each die. Its lid prints in place, hinge and clip included, or can be left off, and closed cases stack, with a ridge that presses into the lid and fits a groove under the next case; a small test piece helps find the hinge gap and ridge fit that suit your printer. It can have a name and a logo on the lid, each sized and placed as you like, and labels in the pockets
- **Whole set view** — see every die of a set side by side at the same scale, and watch them change as you style them
- **Matching cases** — set the outside size of a case, so that new ones match and stack with those you have, even if the dice differ slightly
- **Case for dice you already have** — choose the dice, enter their measurements and print a case that fits, without designing a set
- **Matching blanks** — export a smaller, plain die to cast inside the finished one, set in by the engraving depth plus an extra 0.5 mm (adjustable)
- **STL export** — binary STL download at the size you specify

---

## Getting Started

### Prerequisites

- Node.js 18 or later
- npm 9 or later

### Install and run

```bash
git clone https://github.com/gamethelag/OpenDice.git
cd OpenDice
npm install
npm run dev
```

Open [http://localhost:5173/OpenDice/](http://localhost:5173/OpenDice/) in your browser.

### Build for production

```bash
npm run build
# Output goes to ./dist
```

---

## Usage

The app opens on a single die. Choose **Make a set** to design several together instead. The left panel has four steps:

1. **Die** — choose the shape, size, edge rounding and print position. A D6 can be sized by its edge, face diagonal or point to point. For a single die, less common types are under **More dice**.
2. **Faces** — click a face on the die or in the grid, then change its text, font and finish, or add SVG artwork.
3. **Supports** — turn on resin supports if you need them.
4. **Export** — download one die or the whole set as STL files, or save to **My dice**. A set is saved as one entry under a name you choose, and opens with every die as you left it.
5. **Case** (sets only) — see the set in its case, open or closed, and export the case for FDM printing. It is laid out for a 256 × 256 mm bed. Print it without supports, and try the fit test piece first.

When making a set, switch between its dice with the row under the steps, and use **Add** at the end of the row to put in another. When making a single die, **Add to set** puts it in your set as it is, or starts a new one.

### Font formats

Only `.ttf` and `.otf` files are supported. WOFF/WOFF2 files (the default download from the Google Fonts website API) will be rejected with an error message. Free TTF/OTF fonts are available from [Google Fonts](https://fonts.google.com) — use the **Download family** button to get the desktop (TTF) version.

### Printing tips

- The D20's default 28 mm is its point-to-point diameter (circumradius × 2). The Chonk D20 is 45 mm.
- A cut depth of 0.4–0.6 mm works well at that scale.
- For printing dice in filament, slice with supports off.
- For resin printing, turn on supports in the **Supports** step before exporting. It adds offset fins, automatic columns and an optional raft to the STL, so leave your slicer's own supports off.

---

## Tech Stack

| Layer | Library |
|---|---|
| UI framework | React 19 + Vite 8 |
| 3D preview | Three.js |
| CSG / STL export | @jscad/modeling + @jscad/stl-serializer |
| Font parsing | opentype.js |
| State management | Zustand |
| Deployment | GitHub Pages via GitHub Actions |

---

## Project Structure

```
src/
├── components/       # React UI components
├── export/           # STL export logic
├── geometry/         # Dice vertex/face tables and SVG path parser
├── hooks/            # React hooks (viewport, solid rebuild, face textures)
├── modeling/         # JSCAD solid builders and text/SVG embossers
├── state/            # Zustand store
├── styles/           # CSS
└── viewport/         # Imperative Three.js scene, mesh builder, face picker
public/
└── fonts/            # Bundled TTF/OTF typefaces
```

---

## Deployment

The app is hosted on GitHub Pages. Any push to the `main` branch automatically triggers a build and deploy via `.github/workflows/deploy.yml`.

To deploy manually from your local machine:

```bash
npm run deploy
```

---

## License

MIT

The fonts in the app's font list are under the SIL Open Font License. Their licences are in `public/fonts/licenses`.
