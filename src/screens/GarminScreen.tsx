import { useEffect, useState } from 'react'
import { GARMIN_KEEP_DAYS, MAX_GARMIN_ROUTES, parsePairCode } from '../../shared/garmin'
import { BigButton, TopBar } from '../components/BigButton'
import { loadGarminLink, saveGarminLink, type GarminLink } from '../db'
import { garminSignature, garminVariants, removeFromGarminServer, sendToGarmin } from '../garmin'
import type { Race } from '../types'

type Result = { ok: boolean; text: string }

export function GarminScreen({
  race,
  online,
  onBack,
}: {
  race: Race
  online: boolean
  onBack: () => void
}) {
  const [codeText, setCodeText] = useState('')
  const [sent, setSent] = useState<GarminLink['sent']>()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)

  useEffect(() => {
    void loadGarminLink().then((link) => {
      if (!link) return
      setCodeText(`${link.code.slice(0, 5)}-${link.code.slice(5)}`)
      setSent(link.sent)
    })
  }, [])

  const code = parsePairCode(codeText)
  const variants = garminVariants(race).slice(0, MAX_GARMIN_ROUTES)
  const waiting = race.stages.flatMap((s) => s.variants).length - variants.length
  const changed = sent && sent.signature !== garminSignature(variants)

  async function run(action: (code: string) => Promise<Result>) {
    if (!code) {
      setResult({ ok: false, text: 'Enter the 10 letters and digits shown on your Edge.' })
      return
    }
    setBusy(true)
    setResult(null)
    try {
      setResult(await action(code))
    } catch (cause) {
      setResult({ ok: false, text: cause instanceof Error ? cause.message : 'That did not work.' })
    } finally {
      setBusy(false)
    }
  }

  const send = () =>
    run(async (pairCode) => {
      const { paired } = await sendToGarmin(pairCode, variants)
      const next = { signature: garminSignature(variants), count: variants.length, at: Date.now() }
      await saveGarminLink({ code: pairCode, sent: next })
      setSent(next)
      return paired
        ? { ok: true, text: 'Sent. Open the ride screen on your Edge near your phone to load them.' }
        : {
            ok: false,
            text: 'Sent, but no Edge has used this code yet. Check that it matches the one on your Edge.',
          }
    })

  const remove = () =>
    run(async (pairCode) => {
      await removeFromGarminServer(pairCode)
      await saveGarminLink({ code: pairCode })
      setSent(undefined)
      return { ok: true, text: 'Removed from the server. Routes already on your Edge stay there.' }
    })

  return (
    <div className="flex flex-col gap-4 p-3 pb-10">
      <TopBar backLabel="Stages" onBack={onBack} />
      <h1 tabIndex={-1} className="m-0 text-3xl font-black leading-tight outline-none">
        Send to Garmin
      </h1>
      <p className="m-0 text-lg font-semibold">
        Shows the next water and food stop on your Edge 540. Load the course on the Edge as usual,
        and the Where2Stop field finds the matching route.
      </p>

      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          void send()
        }}
      >
        <div className="flex flex-col gap-2">
          <label htmlFor="pair-code" className="text-lg font-black">
            Code on your Edge
          </label>
          <input
            id="pair-code"
            value={codeText}
            onChange={(event) => setCodeText(event.target.value)}
            placeholder="ABCDE-12345"
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            aria-describedby="pair-code-help"
            className="min-h-14 w-full min-w-0 border-4 border-black px-3 text-center font-mono text-2xl font-black uppercase tracking-wider placeholder:text-neutral-400"
          />
          <p id="pair-code-help" className="m-0 text-base font-semibold text-neutral-700">
            Add the Where2Stop field as a full screen on your Edge. It shows the code until it has
            routes.
          </p>
        </div>
        <BigButton
          type="submit"
          tone="dark"
          align="center"
          disabled={busy || !online || variants.length === 0}
        >
          {busy ? 'WORKING…' : `SEND ${variants.length} ROUTE${variants.length === 1 ? '' : 'S'}`}
        </BigButton>
      </form>

      {result && (
        <p
          role={result.ok ? 'status' : 'alert'}
          className={`m-0 border-4 p-3 text-lg font-bold ${
            result.ok
              ? 'border-[#166534] bg-[#dcfce7] text-[#14532d]'
              : 'border-[#991b1b] bg-[#fee2e2] text-[#7f1d1d]'
          }`}
        >
          {result.text}
        </p>
      )}
      {!online && <p className="m-0 text-lg font-bold">You are offline. Sending needs signal.</p>}
      {variants.length === 0 && (
        <p className="m-0 text-lg font-bold">No routes with stops yet. Add one to a stage first.</p>
      )}
      {waiting > 0 && variants.length > 0 && (
        <p className="m-0 text-base font-semibold text-neutral-700">
          {waiting} more {waiting === 1 ? 'route has' : 'routes have'} no stops yet or{' '}
          {waiting === 1 ? 'does' : 'do'} not fit, and will not be sent.
        </p>
      )}

      {sent && (
        <div className="flex flex-col gap-3 border-t-4 border-black pt-4">
          <p className="m-0 text-lg font-bold">
            {changed ? 'Your routes changed since you last sent them on ' : 'Last sent on '}
            {new Date(sent.at).toLocaleString('en-GB', {
              day: 'numeric',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit',
            })}
            {changed ? '. Send them again.' : '.'}
          </p>
          <BigButton tone="danger" size="md" align="center" disabled={busy || !online} onClick={remove}>
            REMOVE FROM SERVER
          </BigButton>
        </div>
      )}
      <p className="m-0 text-base font-semibold text-neutral-700">
        Sending puts these routes and their stops on the Where2Stop server, readable only with your
        code. They are deleted {GARMIN_KEEP_DAYS} days after you last send them.
      </p>
    </div>
  )
}
