import { useMemo } from 'react'
import { useDiceStore } from '../state/useDiceStore.js'
import { getMoldDice, suggestSetName } from '../state/setDice.js'
import { dieName } from '../geometry/dieInfo.js'
import { RangeRow, CommitNumberInput } from '../components/RangeRow.jsx'
import { Segmented } from '../components/Segmented.jsx'
import { Switch } from '../components/Switch.jsx'
import { FineTune } from '../components/FineTune.jsx'
import { OwnSizes } from '../components/OwnSizes.jsx'
import { LEAST_SILICONE, useMoldStore, silicone } from './moldStore.js'
import { STAMP, planStamp, stampFits } from './labelStamp.js'
import { CLIP_SIZES, finPair, clipsEach, LEAST_HALF, KEY_REACH, THINNEST, planMolds } from './moldPlan.js'

// How to place the dice with outlines on the base, and without
const OUTLINED = 'lay the base with its colored outlines facing up and set the ring on it, tape side down. The outlines show through the tape, with the kind of die in each. Stick each die down inside its own'
const PLAIN = 'set the ring on the base, tape side down. Stick each die to the tape where the picture shows it'

const STEPS = {
  body: [
    'Stretch clear packing tape across the flat side of the key ring and trim it to the edge.',
    `Working on something flat, ${OUTLINED}, lowest number down, and press it flat so that its face is level with the silicone.`,
    'Wipe a little petroleum jelly along the tongues and grooves of the two halves to help seal the joins. Close the halves round the base and ring, then ^.',
    'Fill it to the line that runs all the way round inside, about @ mm over the tallest die, and let it cure.',
  ],
  cap: [
    '~, open the halves and lift the silicone out. Peel off the tape and ease the key ring out, which grips a little, but leave the dice in the silicone.',
    'Turn the base and key ring over, so that the keys point down and stand on the table. Turn the silicone over too, and stand it on the base with the dice on top.',
    'Close the same halves round it and ^ again.',
    'Brush mold release over the silicone, or the two halves will bond for good. Fill the mold to the brim and let it cure.#',
    'When you use the silicone, match the one wide key to the wide notch, and press the cap down all the way round until its edge hooks in. The keys are wider at their tips to hold the two halves together.',
  ],
}

const STAMPING = ' For the label, brush a little silicone round the letters of the stamp first so that they don\u2019t trap air. Then lay it across the brim, letters down, as soon as the mold is full, and leave it there until the silicone cures. A little tape on the ends keeps it still.'

// What to look for in the fit test piece
const FIT_TESTS = {
  round: 'the same thread. The ring should turn by hand and get tight before it reaches the foot. If not, change the gap in the thread and print it again.',
  clips: 'fins that a clip or a clamp fits over. The clips should go on without straining and leave no gap in the seam.',
  clamps: 'shorter clamps on the same slope. They should slide on easily, then get tight before they reach the table.',
}

// The words for holding the halves together, put in place of ^ and ~
const HOLDING = {
  clamps: ['slide a clamp down over the fins at each join, with the wider end of its slot at the bottom, and push or tap both down a little at a time until they are tight', 'Knock the clamps upwards until they come off, as they don\u2019t pull off sideways'],
  clips: ['push the bulldog clips over the fins at both joins until they are tight all the way down', 'Take off the clips'],
  round: ['screw the big ring down over them until it is tight', 'Unscrew the ring'],
}

/** Laid out again only when something about it changes */
function usePlans(dice, settings, ownSizes) {
  const design = JSON.stringify(dice)
  return useMemo(() => planMolds(JSON.parse(design), settings, ownSizes), [design, settings, ownSizes])
}

/** A two-part cap mold for the dice, shown in the view while this step is open */
export function MoldStep({ onExportMold, onExportClamps, onExportFitTest, onExportStamp, isBuilding, isExporting, exportResult }) {
  const state = useDiceStore()
  const { settings, setSetting, resetSizes, pour, setPour, shown, setShown, exploded, setExploded } = useMoldStore()
  const dice = getMoldDice(state)
  const ownSizes = useDiceStore(s => s.caseSettings.ownSizes)
  const owned = Boolean(state.dieSet?.owned && state.activeMember)
  const plans = usePlans(dice, settings, ownSizes)
  const each = settings.layout === 'each' && dice.length > 1
  const index = Math.min(shown, plans.length - 1)
  const plan = plans[index]
  const name = (state.activeMember ? suggestSetName(state.dieSet, dice, state.loadedFonts) : dieName(dice[0])).replace(/[\\/:*?"<>|]/g, '-')
  const row = (key, label, min, max, step = 1, unit = 'mm') => (
    <RangeRow label={label} unit={unit} min={min} max={max} step={step} value={settings[key]} onChange={v => setSetting(key, +v)} />
  )
  const [hold, release] = HOLDING[plan.isClamped ? 'clamps' : plan.isClipped ? 'clips' : 'round']
  const stamp = planStamp(settings, state.loadedFonts), isStamped = Boolean(stamp && !stamp.problem && stampFits(stamp, plan))
  const isSTL = settings.format === 'stl'
  const raised = plan.dice.filter(d => d.isRaised)

  return (
    <>
      {owned && <OwnSizes dice={dice} naturals={plans.flatMap(p => p.dice.map(d => d.natural))} />}
      <section className={`panel-section${owned ? ' support-group' : ''}`}>
        <h2 className="section-title">Cap mold</h2>
        <p className="quiet">
          A mold for both pours: the bottom half round the dice, then the top half, or cap, which forms one face of each. {plan.isClamped ? 'Printed clamps slide down to hold it together.' : plan.isClipped ? 'Bulldog clips hold it together.' : 'A ring screws down to hold it together.'} The same parts do both, and print on an FDM printer without supports. You also need clear packing tape and mold release.
        </p>
        <Segmented label="Shape" value={plan.isRound ? 'round' : 'rectangle'} onChange={v => setSetting('shape', v)}
          options={[{ value: 'round', label: 'Round' }, { value: 'rectangle', label: 'Rectangular' }]} />
        <Segmented label="Held by" value={plan.isClamped ? 'clamps' : plan.isClipped ? 'clips' : 'printed'} onChange={v => setSetting('hold', v)}
          options={[...(plan.isRound ? [{ value: 'printed', label: 'Ring' }] : []), { value: 'clips', label: 'Bulldog clips' }, { value: 'clamps', label: 'Clamps' }]} />
        {plan.isClamped && <p className="quiet">Two printed clamps slide down over fins at the joins, which get thicker towards the bottom, so they tighten as they go. A lip on the fins stops them pulling off sideways. Print them with 4 walls or more. Bulldog clips fit the same fins.</p>}
        {plan.isClipped && !plan.isClamped && (
          <>
            <Segmented label="Clips" value={String(plan.clipWide)} onChange={v => setSetting('clipWide', +v)}
              options={CLIP_SIZES.map(v => ({ value: String(v), label: `${v} mm` }))} />
            <p className="quiet">You need {2 * clipsEach(plan)} of them, {clipsEach(plan) === 1 ? 'one' : clipsEach(plan)} on each side. They have to open to {Math.ceil(finPair(plan))} mm, so try one of yours over something that thick first. Printed clamps fit the same mold, so you can change to them later.</p>
          </>
        )}
        {dice.length > 1 && (
          <Segmented label="Make" value={settings.layout} onChange={v => setSetting('layout', v)}
            options={[{ value: 'all', label: 'One mold' }, { value: 'each', label: 'One per die' }]} />
        )}
        {each && (
          <div className="field-row">
            <label className="field-label" htmlFor="mold-shown">Show</label>
            <select id="mold-shown" value={index} onChange={e => setShown(+e.target.value)}>
              {dice.map((d, i) => <option key={d.id} value={i}>{dieName(d)}</option>)}
            </select>
          </div>
        )}
        <Segmented label="Pour" value={pour} onChange={setPour}
          options={[{ value: 'body', label: '1. Bottom half' }, { value: 'cap', label: '2. Top half' }]} />
        <Switch label="Exploded view" checked={exploded} onChange={setExploded} />
        {isSTL && (
          <p className="quiet">
            The base is plain because the file type is STL, which has no colors.{' '}
            <button className="btn-link" onClick={() => setSetting('format', '3mf')}>Use 3MF to outline the dice on it</button>
          </p>
        )}
        <ol className="quiet mold-steps">{STEPS[pour].map(s => (isSTL ? s.replace(OUTLINED, PLAIN) : s)).map(s => <li key={s}>{s.replace('#', isStamped ? STAMPING : '').replace('@', Math.round(plan.depth - Math.max(...plan.dice.map(d => d.height)))).replace('^', hold).replace('~', release)}</li>)}</ol>
        {raised.length > 0 && <p className="status-error">{raised.map(d => d.label).join(', ')}: the face with the lowest number has raised artwork, so it won&apos;t sit flat on the tape. Engrave it instead.</p>}
      </section>

      <Amounts plans={plans} plan={plan} each={each} />

      <section className="panel-section support-group">
        <h3 className="group-title">Silicone round the dice</h3>
        {row('side', 'From the dice to the wall', LEAST_SILICONE.side, 25)}
        <p className="quiet">The keys reach in from the wall, so the silicone is {(Math.floor((settings.side - KEY_REACH) * 10) / 10).toFixed(1)} mm thick or more at the notches they leave. It is never less than {THINNEST} mm.</p>
        {dice.length > 1 && !each && row('between', 'Between dice', LEAST_SILICONE.between, 25)}
        {row('beyond', 'Beyond the tallest die', LEAST_SILICONE.beyond, 25)}
        {row('capPercent', 'Top half, compared with the bottom', 50, 100, 5, '%')}
        <p className="quiet">The bottom half is {plan.depth.toFixed(0)} mm thick and the top half {plan.cap.toFixed(0)} mm. Neither is ever less than {LEAST_HALF} mm, so that they don&apos;t bend.</p>
        {dice.length > 4 && !each && <p className="quiet">Silicone flexes least in the middle, so the easiest dice to pull out go there and those that bulge go round the edge.</p>}
        <FineTune label="Fit of the printed parts">
          {row('gap', plan.isClipped ? 'Gap round the base' : 'Gap in the thread', 0.1, 0.6, 0.05)}
          <p className="quiet">
            {plan.isClipped ? 'Use a wider gap if the halves won\u2019t close round the base, or a narrower one if silicone gets past it.' : 'Use a wider gap if the ring is hard to turn, or a narrower one if it is loose. A little petroleum jelly on the thread helps, and keeps silicone out of it.'}
          </p>
          <button className="btn-link" onClick={resetSizes}>Go back to the standard sizes</button>
        </FineTune>
      </section>

      <section className="panel-section support-group">
        <h3 className="group-title">Pressure pot</h3>
        {row('potDiameter', 'Inside diameter, 0 for any', 0, 500)}
        {row('potHeight', 'Usable height, 0 for any', 0, 500)}
        {plan.isClipped && !plan.isClamped && (plan.tooWide || settings.potDiameter > 0) && <p className="quiet">Clips stick out further than the mold, so leave room for them as well.</p>}
        {(plan.tooWide || plan.tooTall) && (
          <p className="status-error" role="status">
            This mold is too {[plan.tooWide && 'wide', plan.tooTall && 'tall'].filter(Boolean).join(' and ')} for the pot{plan.tooWide && !each && dice.length > 1 ? '. Try one mold per die, or less silicone' : ''}.
          </p>
        )}
      </section>

      <section className="panel-section support-group">
        <dl className="summary">
          <dt>Inside</dt><dd>{plan.isRound ? `${(2 * plan.radius).toFixed(0)} mm across` : `${plan.flat.map(v => (2 * (v + plan.radius)).toFixed(0)).join(' × ')} mm`}</dd>
          <dt>Whole mold</dt><dd>{!plan.isClipped ? `${Math.ceil(plan.across)} mm across` : plan.outer.map(v => Math.ceil(v)).join(' × ')}{!plan.isClipped ? ', ' : ' mm, '}{Math.ceil(plan.tall)} mm tall</dd>
        </dl>
        {plan.isSplit && !plan.tooBig && (
          <p className="quiet">The screw ring is too wide to print in one piece, so it comes as two halves and two keys. Put the halves together and push a key down into the slot at each join before you screw it on.</p>
        )}
        {plans.some(p => p.tooBig) && <p className="status-error" role="status">{plan.isClipped ? 'It' : 'The base'} is too wide for a 256 mm bed. Try less silicone round the dice, fewer dice, or one mold per die.</p>}
        <Segmented label="File type" value={isSTL ? 'stl' : '3mf'} onChange={v => setSetting('format', v)}
          options={[{ value: '3mf', label: '3MF, outlined' }, { value: 'stl', label: 'STL, plain' }]} />
        <button className="btn btn-primary btn-large" disabled={isBuilding || isExporting || plans.some(p => p.tooBig)} onClick={() => onExportMold(plans, `${name}, cap mold${each ? 's' : ''}`, settings.format)}>
          {isExporting ? 'Exporting…' : each ? `Export all ${plans.length} molds` : 'Export mold'}
        </button>
        {each && (
          <button className="btn btn-large" disabled={isBuilding || isExporting} onClick={() => onExportMold([plan], `${dieName(dice[index])}, cap mold`, settings.format)}>Export only the {dieName(dice[index])}</button>
        )}
        {plan.isClipped && (
          <button className="btn btn-large" disabled={isBuilding || isExporting || plan.tooBig} onClick={() => onExportClamps(plan, `${each ? dieName(dice[index]) : name}, clamps`, settings.format)}>Export only the clamps</button>
        )}
        <button className="btn btn-large" disabled={isBuilding || isExporting} onClick={() => onExportFitTest(plan, settings.format)}>Export fit test piece</button>
        {!exportResult?.isStamp && <p className={`status${exportResult?.error ? ' status-error' : ''}`} role="status">{exportResult?.message}</p>}
        <p className="quiet">{isSTL ? 'You get a ZIP file with an STL for each part, the right way up to print. The names say how many to print where it is more than one. STL files have no colors, so the base is plain, without the outlines and names of the dice. Place them by the picture.' : 'You get every part laid out for a 256 × 256 mm bed as a 3MF file, with another for each extra bed they need. The outlines and names of the dice are set to filament 2, and only the first few layers of the base use it.'} </p>
        <p className="quiet">The fit test piece is a small round mold, about 40 mm inside, with the same seam and base groove, and {FIT_TESTS[plan.isClamped ? 'clamps' : plan.isClipped ? 'clips' : 'round']} Close it up and fill it with water to see whether it leaks.</p>
      </section>

      <section className="panel-section support-group">
        <h3 className="group-title">Label stamp</h3>
        <p className="quiet">Lies across the brim while the top half cures, and leaves your words in the top of the silicone. They are on its back too, so that you can tell which it is. It isn&apos;t part of the mold: the same stamp goes on round and rectangular molds of different sizes.</p>
        <input className="text-input" aria-label="Words on the stamp" value={settings.label} maxLength={40} placeholder="Type a label" onChange={e => setSetting('label', e.target.value)} />
        {stamp && row('labelHigh', 'Height of the letters', 5, 20)}
        {stamp && row('labelSpan', 'Widest mold it goes across', 60, 240, 5)}
        {stamp?.problem && <p className="status-error" role="status">{stamp.problem}.</p>}
        {stamp && !stamp.problem && (
          <>
            <p className="quiet">Fits molds from {Math.ceil(stamp.least)} mm inside to {Math.floor(stamp.most)} mm outside{isStamped ? ', including this one' : ''}. It stands {STAMP.rise + STAMP.thick} mm above the brim, so allow for that in a pressure pot.</p>
            {!isStamped && <p className="status-error" role="status">This mold is too {2 * (plan.flat[0] + plan.radius) < stamp.least ? 'narrow for it. Try fewer words or smaller letters' : 'wide for it. Make the stamp longer'}.</p>}
            <button className="btn btn-large" disabled={isBuilding || isExporting} onClick={() => onExportStamp(stamp)}>Export stamp</button>
          </>
        )}
        {exportResult?.isStamp && <p className={`status${exportResult.error ? ' status-error' : ''}`} role="status">{exportResult.message}</p>}
      </section>
    </>
  )
}

function Amounts({ plans, plan, each }) {
  const { settings, setSetting } = useMoldStore()
  const { printer, setPrinter } = useDiceStore()
  const amount = ml => { const { ml: mixed, grams } = silicone(ml, settings); return `${Math.ceil(mixed)} ml, ${Math.ceil(grams)} g` }
  const marks = pour => plan.marks.filter(m => m.pour === pour).map(m => m.ml).join(', ')
  const both = p => p.volumes.body + p.volumes.cap
  const all = plans.reduce((sum, p) => sum + both(p), 0)
  const { cost } = silicone(all, settings)
  const field = (key, label, min, max, step) => (
    <div className="field-row">
      <span className="field-label" aria-hidden="true">{label}</span>
      <span className="price">
        {key === 'price' && (
          <select aria-label="Currency" value={printer.currency} onChange={e => setPrinter({ currency: e.target.value })}>
            {['£', '$', '€'].map(c => <option key={c}>{c}</option>)}
          </select>
        )}
        <CommitNumberInput label={label} min={min} max={max} step={step} value={settings[key]} onChange={v => setSetting(key, v)} />
      </span>
    </div>
  )
  return (
    <section className="panel-section support-group">
      <h3 className="group-title">Silicone to mix</h3>
      <dl className="summary">
        <dt>1. Bottom half</dt><dd>{amount(plan.volumes.body)}</dd>
        <dt>2. Top half</dt><dd>{amount(plan.volumes.cap)}</dd>
        <dt>{each ? `All ${plans.length} molds` : 'Total'}</dt><dd>{amount(all)}{cost !== null && `, ${printer.currency}${cost.toFixed(2)}`}</dd>
      </dl>
      {plan.marks.length > 0 && (
        <p className="quiet">
          Short marks inside show roughly how many ml are in, with the number beside each.
          {marks('body') && ` Bottom half: ${marks('body')} ml, then the line all the way round.`}
          {marks('cap') && ` Top half, above that line: ${marks('cap')} ml, then the brim.`}
        </p>
      )}
      {field('density', 'Density, g per ml', 0.8, 2, 0.01)}
      {field('price', 'Price per kg, if you know it', 0, 1000, 1)}
      {field('extra', 'Extra to mix, %', 0, 50, 1)}
      <p className="quiet">Density is on the silicone&apos;s data sheet. Weights are for both parts together, before you split them by its mixing ratio.</p>
    </section>
  )
}
