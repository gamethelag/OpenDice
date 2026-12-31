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
import { LEAST_HALF, KEY_REACH, THINNEST, planMolds } from './moldPlan.js'

const STEPS = {
  body: [
    'Stretch clear packing tape across the flat side of the key ring and trim it to the edge.',
    'Working on something flat, lay the base with its colored outlines facing up and set the ring on it, tape side down. The outlines show through the tape, with the kind of die in each. Stick each die down inside its own, lowest number down, as in the picture, and press it flat so that its face is level with the silicone.',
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

// The words for holding the halves together, put in place of ^ and ~
const HOLDING = {
  round: ['screw the big ring down over them until it is tight', 'Unscrew the ring'],
  rectangle: ['drop the frame over them onto the ledge, and push a wedge down into each slot, a little at a time, until they are all tight', 'Pull out the wedges, lift off the frame'],
}

/** Laid out again only when something about it changes */
function usePlans(dice, settings, ownSizes) {
  const design = JSON.stringify(dice)
  return useMemo(() => planMolds(JSON.parse(design), settings, ownSizes), [design, settings, ownSizes])
}

/** A two-part cap mold for the dice, shown in the view while this step is open */
export function MoldStep({ onExportMold, onExportStamp, isBuilding, isExporting, exportResult }) {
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
  const [hold, release] = HOLDING[plan.isRound ? 'round' : 'rectangle']
  const stamp = planStamp(settings, state.loadedFonts), isStamped = Boolean(stamp && !stamp.problem && stampFits(stamp, plan))
  const raised = plan.dice.filter(d => d.isRaised)

  return (
    <>
      {owned && <OwnSizes dice={dice} naturals={plans.flatMap(p => p.dice.map(d => d.natural))} />}
      <section className={`panel-section${owned ? ' support-group' : ''}`}>
        <h2 className="section-title">Cap mold</h2>
        <p className="quiet">
          A mold for both pours: the bottom half round the dice, then the top half, or cap, which forms one face of each. {plan.isRound ? 'A ring screws down to hold it together.' : 'A frame and wedges hold it together.'} The same parts do both, and print on an FDM printer without supports. You also need clear packing tape and mold release.
        </p>
        <Segmented label="Shape" value={plan.isRound ? 'round' : 'rectangle'} onChange={v => setSetting('shape', v)}
          options={[{ value: 'round', label: 'Round' }, { value: 'rectangle', label: 'Rectangular' }]} />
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
        <ol className="quiet mold-steps">{STEPS[pour].map(s => <li key={s}>{s.replace('#', isStamped ? STAMPING : '').replace('@', Math.round(plan.depth - Math.max(...plan.dice.map(d => d.height)))).replace('^', hold).replace('~', release)}</li>)}</ol>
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
          {row('gap', plan.isRound ? 'Gap in the thread' : 'Gap round the base', 0.1, 0.6, 0.05)}
          <p className="quiet">
            {plan.isRound ? 'Use a wider gap if the ring is hard to turn, or a narrower one if it is loose. A little petroleum jelly on the thread helps, and keeps silicone out of it.'
              : 'Use a wider gap if the halves won\u2019t close round the base, or a narrower one if silicone gets past it. The wedges take up any looseness in the frame.'}
          </p>
          <button className="btn-link" onClick={resetSizes}>Go back to the standard sizes</button>
        </FineTune>
      </section>

      <section className="panel-section support-group">
        <h3 className="group-title">Pressure pot</h3>
        {row('potDiameter', 'Inside diameter, 0 for any', 0, 500)}
        {row('potHeight', 'Usable height, 0 for any', 0, 500)}
        {(plan.tooWide || plan.tooTall) && (
          <p className="status-error" role="status">
            This mold is too {[plan.tooWide && 'wide', plan.tooTall && 'tall'].filter(Boolean).join(' and ')} for the pot{plan.tooWide && !each && dice.length > 1 ? '. Try one mold per die, or less silicone' : ''}.
          </p>
        )}
      </section>

      <section className="panel-section support-group">
        <dl className="summary">
          <dt>Inside</dt><dd>{plan.isRound ? `${(2 * plan.radius).toFixed(0)} mm across` : `${plan.flat.map(v => (2 * (v + plan.radius)).toFixed(0)).join(' × ')} mm`}</dd>
          <dt>Whole mold</dt><dd>{plan.isRound ? `${Math.ceil(plan.across)} mm across` : plan.outer.map(v => Math.ceil(v)).join(' × ')}{plan.isRound ? ', ' : ' mm, '}{Math.ceil(plan.tall)} mm tall</dd>
        </dl>
        {plan.isSplit && !plan.tooBig && (
          <p className="quiet">The screw ring is too wide to print in one piece, so it comes as two halves and two keys. Put the halves together and push a key down into the slot at each join before you screw it on.</p>
        )}
        {plans.some(p => p.tooBig) && <p className="status-error" role="status">{plan.isRound ? 'The base' : 'The frame'} is too wide for a 256 mm bed. Try less silicone round the dice, fewer dice, or one mold per die.</p>}
        <button className="btn btn-primary btn-large" disabled={isBuilding || isExporting || plans.some(p => p.tooBig)} onClick={() => onExportMold(plans, `${name}, cap mold${each ? 's' : ''}`)}>
          {isExporting ? 'Exporting…' : each ? `Export all ${plans.length} molds` : 'Export mold'}
        </button>
        {each && (
          <button className="btn btn-large" disabled={isBuilding || isExporting} onClick={() => onExportMold([plan], `${dieName(dice[index])}, cap mold`)}>Export only the {dieName(dice[index])}</button>
        )}
        {!exportResult?.isStamp && <p className={`status${exportResult?.error ? ' status-error' : ''}`} role="status">{exportResult?.message}</p>}
        <p className="quiet">You get every part laid out for a 256 × 256 mm bed as a 3MF file, with another for each extra bed they need. The outlines and names of the dice are set to filament 2, and only the first few layers of the base use it. With a single filament they still print, but won&apos;t show. Try a mold for one small die first, to check that it closes up tight on your printer.</p>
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
