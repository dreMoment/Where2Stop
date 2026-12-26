import { useEffect, useEffectEvent, useState, type ReactNode } from 'react'
import { GARMIN_KEEP_DAYS, MAX_GARMIN_ROUTES, parsePairCode } from '../../shared/garmin'
import { BigButton, TopBar } from '../components/BigButton'
import { loadGarminLink, saveGarminLink, type GarminLink } from '../db'
import {
  diffSent,
  garminStatus,
  garminVariants,
  removeFromGarminServer,
  sendToGarmin,
  toSentRoute,
  type RouteChange,
} from '../garmin'
import { formatKm } from '../geo'
import type { Race } from '../types'

const GUIDE_URL = 'https://github.com/dreMoment/Where2Stop#garmin-data-field-edge-540'
const POLL_MS = 6_000
/** About 10 minutes, which is how often the Edge looks for new routes. */
const MAX_POLLS = 100

type Notice = { ok: boolean; text: string }

export function GarminScreen({
  race,
  online,
  onBack,
}: {
  race: Race
  online: boolean
  onBack: () => void
}) {
  const [link, setLink] = useState<GarminLink | null>()
  const [codeText, setCodeText] = useState('')
  const [settingUp, setSettingUp] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)

  useEffect(() => {
    void loadGarminLink().then((saved) => {
      setLink(saved)
      if (saved) setCodeText(showCode(saved.code))
    })
  }, [])

  const variants = garminVariants(race).slice(0, MAX_GARMIN_ROUTES)
  const left = race.stages.flatMap((s) => s.variants).length - variants.length
  const sent = link?.sent
  const loadedAt = sent?.loadedAt

  // Saved, so the answer is also there without signal.
  useLoadedCheck(sent && !loadedAt && online ? link.code : null, sent?.at, (at) => {
    if (!link || !sent) return
    const next = { ...link, sent: { ...sent, loadedAt: at } }
    void saveGarminLink(next)
    setLink(next)
  })

  async function run(action: () => Promise<Notice | null>) {
    setBusy(true)
    setNotice(null)
    try {
      setNotice(await action())
    } catch (cause) {
      setNotice({ ok: false, text: cause instanceof Error ? cause.message : 'That did not work.' })
    } finally {
      setBusy(false)
    }
  }

  const send = (code: string | null) =>
    run(async () => {
      if (!code) return { ok: false, text: 'Enter the 10 letters and digits shown on your Edge.' }
      const status = await sendToGarmin(code, variants)
      const next: GarminLink = {
        code,
        sent: {
          at: Date.now(),
          routes: variants.map(toSentRoute),
          loadedAt: status.loadedAt ?? undefined,
        },
      }
      await saveGarminLink(next)
      setLink(next)
      setCodeText(showCode(code))
      setSettingUp(false)
      return null
    })

  const remove = (code: string) =>
    run(async () => {
      await removeFromGarminServer(code)
      await saveGarminLink({ code })
      setLink({ code })
      return { ok: true, text: 'Removed from the server. Routes already on your Edge stay there.' }
    })

  const footnotes = (
    <>
      {!online && <p className="m-0 text-lg font-bold">You are offline. Sending needs signal.</p>}
      {variants.length === 0 && (
        <p className="m-0 text-lg font-bold">No routes with stops yet. Add one to a stage first.</p>
      )}
      {left > 0 && variants.length > 0 && (
        <p className="m-0 text-base font-semibold text-neutral-700">
          {left} more {left === 1 ? 'route has' : 'routes have'} no stops yet or{' '}
          {left === 1 ? 'does' : 'do'} not fit, and will not be sent.
        </p>
      )}
    </>
  )
  const privacy = (
    <p className="m-0 text-base font-semibold text-neutral-700">
      Your routes go to the Where2Stop server, readable only with your code. They are deleted{' '}
      {GARMIN_KEEP_DAYS} days after you last send them.
    </p>
  )

  if (link === undefined) return <TopBar backLabel="Stages" onBack={onBack} />

  if (!sent || settingUp) {
    return (
      <Page title="Connect your Edge" onBack={onBack}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            void send(parsePairCode(codeText))
          }}
        >
          <ol className="m-0 flex list-none flex-col gap-4 p-0">
            <Step n={1}>
              Put the Where2Stop file on your Edge 540.
              <details className="mt-1">
                <summary className="flex min-h-11 cursor-pointer items-center text-base font-black underline underline-offset-4">
                  Show me how
                </summary>
                <p className="m-0 text-base font-semibold">
                  Connect the Edge to a computer with a USB cable. Copy{' '}
                  <span className="whitespace-nowrap font-mono">Where2Stop.prg</span> into its folder{' '}
                  <span className="whitespace-nowrap font-mono">GARMIN/APPS</span>, then unplug it.{' '}
                  <a href={GUIDE_URL} target="_blank" rel="noreferrer" className="font-black text-black">
                    Where to get the file
                  </a>
                </p>
              </details>
            </Step>
            <Step n={2}>
              On the Edge, add Where2Stop as a full data screen and open it near your phone. It shows
              a code.
            </Step>
            <Step n={3}>
              <label htmlFor="pair-code">Type the code here:</label>
              <input
                id="pair-code"
                value={codeText}
                onChange={(event) => setCodeText(event.target.value)}
                placeholder="ABCDE-12345"
                autoCapitalize="characters"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                className="mt-2 min-h-14 w-full min-w-0 border-4 border-black px-2 text-center font-mono text-2xl font-black uppercase tracking-wide placeholder:text-neutral-400"
              />
            </Step>
          </ol>
          <BigButton
            type="submit"
            tone="dark"
            align="center"
            disabled={busy || !online || variants.length === 0}
          >
            {busy
              ? 'CONNECTING…'
              : `CONNECT AND SEND ${variants.length} ROUTE${variants.length === 1 ? '' : 'S'}`}
          </BigButton>
        </form>
        <NoticeBox notice={notice} />
        {footnotes}
        {sent && (
          <BigButton size="md" align="center" onClick={() => setSettingUp(false)}>
            CANCEL
          </BigButton>
        )}
        {privacy}
      </Page>
    )
  }

  const { routes, changed } = diffSent(variants, sent.routes)
  const count = `${sent.routes.length} route${sent.routes.length === 1 ? '' : 's'}`

  return (
    <Page title="Your Edge" onBack={onBack}>
      {changed ? (
        <Card tone="warn" title="Your routes changed">
          Send them again to update your Edge.
        </Card>
      ) : loadedAt ? (
        <Card
          tone="ok"
          title={`✓ ${count} ${sent.routes.length === 1 ? 'is' : 'are'} on your Edge`}
        >
          Loaded {showTime(loadedAt)}
        </Card>
      ) : (
        <Card tone="plain" title={`${count} sent, not on your Edge yet`}>
          Open Where2Stop on your Edge near your phone. It looks for new routes when it starts and
          every 10 minutes.
        </Card>
      )}

      <ul className="m-0 flex list-none flex-col border-t-2 border-black p-0">
        {routes.map((route) => (
          <li key={route.id} className="flex items-center gap-3 border-b-2 border-black py-3">
            <span
              className={`min-w-0 flex-1 text-lg font-black leading-tight ${route.change === 'removed' ? 'line-through' : ''}`}
            >
              {route.name}
            </span>
            {route.change && <Badge change={route.change} />}
            <span className="shrink-0 text-base font-semibold text-neutral-700">
              {formatKm(route.km)}
            </span>
          </li>
        ))}
      </ul>

      <BigButton
        tone={changed ? 'dark' : 'plain'}
        align="center"
        disabled={busy || !online || variants.length === 0}
        onClick={() => void send(link.code)}
      >
        {busy ? 'WORKING…' : changed ? 'SEND CHANGES' : 'SEND AGAIN'}
      </BigButton>
      <NoticeBox notice={notice} />
      {footnotes}

      <div className="flex flex-wrap justify-between gap-x-4">
        <TextButton
          onClick={() => {
            setCodeText('')
            setNotice(null)
            setSettingUp(true)
          }}
        >
          Use another Edge
        </TextButton>
        <TextButton danger disabled={busy || !online} onClick={() => void remove(link.code)}>
          Remove from server
        </TextButton>
      </div>
      {privacy}
    </Page>
  )
}

/** Asks until the Edge has loaded what was sent at `sentAt`. Does nothing without a code. */
function useLoadedCheck(
  code: string | null | undefined,
  sentAt: number | undefined,
  onLoaded: (at: number) => void,
) {
  const report = useEffectEvent(onLoaded)

  useEffect(() => {
    if (!code) return
    let stopped = false
    let polls = 0
    const ask = async () => {
      if (document.hidden || polls >= MAX_POLLS) return
      polls++
      // A failed check is not worth an error: the next one follows shortly.
      const status = await garminStatus(code).catch(() => null)
      if (!stopped && status?.loadedAt) report(status.loadedAt)
    }
    void ask()
    const timer = setInterval(() => void ask(), POLL_MS)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [code, sentAt])
}

function showCode(code: string): string {
  return `${code.slice(0, 5)}-${code.slice(5)}`
}

function showTime(ms: number): string {
  const date = new Date(ms)
  const time = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  if (date.toDateString() === new Date().toDateString()) return `today at ${time}`
  return `on ${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} at ${time}`
}

function Page({ title, onBack, children }: { title: string; onBack: () => void; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 p-3 pb-10">
      <TopBar backLabel="Stages" onBack={onBack} />
      <h1 tabIndex={-1} className="m-0 text-3xl font-black leading-tight outline-none">
        {title}
      </h1>
      {children}
    </div>
  )
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className="flex h-8 w-8 shrink-0 items-center justify-center bg-black text-lg font-black text-white"
      >
        {n}
      </span>
      <div className="min-w-0 flex-1 pt-0.5 text-lg font-semibold leading-snug">{children}</div>
    </li>
  )
}

const cardTones = {
  ok: 'border-[#166534] bg-[#dcfce7] text-[#14532d]',
  warn: 'border-[#b45309] bg-[#fef3c7] text-[#78350f]',
  plain: 'border-black bg-white text-black',
}

function Card({
  tone,
  title,
  children,
}: {
  tone: keyof typeof cardTones
  title: string
  children: ReactNode
}) {
  return (
    <div role="status" className={`border-4 p-3 ${cardTones[tone]}`}>
      <p className="m-0 text-xl font-black leading-tight">{title}</p>
      <p className="m-0 mt-1 text-lg font-semibold leading-snug">{children}</p>
    </div>
  )
}

function NoticeBox({ notice }: { notice: Notice | null }) {
  if (!notice) return null
  return (
    <p
      role={notice.ok ? 'status' : 'alert'}
      className={`m-0 border-4 p-3 text-lg font-bold ${
        notice.ok ? cardTones.ok : 'border-[#991b1b] bg-[#fee2e2] text-[#7f1d1d]'
      }`}
    >
      {notice.text}
    </p>
  )
}

function Badge({ change }: { change: RouteChange }) {
  return (
    <span className="shrink-0 bg-[#b45309] px-2 py-0.5 text-sm font-black uppercase text-white">
      {change}
    </span>
  )
}

function TextButton({
  danger,
  disabled,
  onClick,
  children,
}: {
  danger?: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`min-h-11 cursor-pointer border-0 bg-transparent p-0 text-base font-black underline underline-offset-4 disabled:cursor-not-allowed disabled:opacity-40 ${danger ? 'text-[#991b1b]' : 'text-black'}`}
    >
      {children}
    </button>
  )
}
