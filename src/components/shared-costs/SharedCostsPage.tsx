import { useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery } from 'convex/react'
import { useMemo, useRef, useState } from 'react'
import { api } from '../../../convex/_generated/api'
import { useI18n } from '../../lib/i18n'
import { linkTo } from '../../lib/links'
import { Breadcrumbs } from '../app/Breadcrumbs'
import { useConfirmAction } from '../app/ConfirmAction'
import { ListLoadingState } from '../app/ListDetailLayout'
import { useRequiredCurrentGroup } from '../app/useCurrentGroup'
import { WashHeader } from '../app/WashHeader'
import { PaymentDialog } from './PaymentDialog'
import { SaveDialog } from './SaveDialog'
import { SplitCalculator } from './SplitCalculator'
import { OutcomeBar, SplitOutcome } from './SplitOutcome'
import {
  EMPTY_DRAFT,
  isBlank,
  namesWith,
  newPayment,
  outcomeOf,
  type Person,
  peopleOf,
  type SplitDraft,
  savePayload,
} from './splitDraft'

/**
 * "Split once" (APP-329, APP-1254): the phone's one-off calculator (ADR-0025)
 * at `/shared-costs/split`.
 *
 * Every figure lives in component state, so leaving the page loses it, on
 * purpose. Saving keeps it as a closed pot (`pots.saveSplit`, APP-328) and
 * opens that pot. Another Group is another household's money, so the draft
 * does not follow the switch.
 */
export function SharedCostsPage() {
  const { slug } = useRequiredCurrentGroup()
  return <SplitOnce key={slug} />
}

function SplitOnce() {
  const { slug: groupSlug } = useRequiredCurrentGroup()
  const { messages } = useI18n()
  const { disclaimer, split: words, pots } = messages.finances
  const moduleLabel = messages.modules.byId['shared-costs'].label
  const navigate = useNavigate()

  const members = useQuery(api.groups.members, { slug: groupSlug })
  const save = useMutation(api.pots.saveSplit)
  const { confirm, dialog } = useConfirmAction()

  const [draft, setDraft] = useState<SplitDraft>(EMPTY_DRAFT)
  const [sheet, setSheet] = useState<'payment' | 'save' | null>(null)
  const whatRef = useRef<HTMLInputElement>(null)

  const roster = useMemo<Person[]>(
    () =>
      (members ?? []).map(({ userId, name }) => ({ id: userId, name, userId })),
    [members],
  )
  const people = useMemo(() => peopleOf(roster, draft), [roster, draft])
  const outcome = useMemo(() => outcomeOf(draft, people), [draft, people])

  /** Starts again, asking first if there are figures to lose. */
  function startAgain() {
    const apply = () => {
      setDraft(EMPTY_DRAFT)
      // After the dialog has given focus back.
      window.setTimeout(() => whatRef.current?.focus(), 0)
    }
    if (isBlank(draft)) apply()
    else
      confirm({
        title: words.web.replaceTitle,
        body: words.web.replaceBody,
        confirmLabel: words.web.replace,
        run: apply,
      })
  }

  const loading = members === undefined
  const hasAnswer = draft.payments.length > 0

  return (
    <div
      className={`mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] gap-4 ${
        hasAnswer ? 'max-md:pb-24' : ''
      }`}
    >
      <Breadcrumbs
        className="-mb-1"
        backInHeader
        trail={[
          { label: moduleLabel, link: linkTo('shared-costs') },
          { label: pots.splitOnce },
        ]}
      />
      <WashHeader
        group="money"
        icon="Calculator"
        title={pots.splitOnce}
        back={{ label: moduleLabel, link: linkTo('shared-costs') }}
        summary={{ count: words.web.summary, scope: words.web.summaryScope }}
        primary={{ label: words.web.newSplit, onClick: startAgain }}
      />

      {loading ? (
        <ListLoadingState label={words.web.loading} />
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
            <p className="m-0 rounded-[16px] bg-[var(--surface)] px-4 py-3 text-subhead text-[var(--muted)]">
              {words.notice}
            </p>
            <SplitCalculator
              draft={draft}
              onChange={setDraft}
              people={people}
              outcome={outcome}
              onAddPayment={() => setSheet('payment')}
              whatRef={whatRef}
            />
          </div>

          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
            <SplitOutcome
              draft={draft}
              outcome={outcome}
              people={people}
              onSave={() => setSheet('save')}
            />
            <p className="mx-1 my-0 text-footnote text-[var(--muted)]">
              {disclaimer}
            </p>
          </div>
        </div>
      )}

      {!loading && hasAnswer ? (
        <OutcomeBar
          draft={draft}
          outcome={outcome}
          onSave={() => setSheet('save')}
        />
      ) : null}

      {sheet === 'payment' ? (
        <PaymentDialog
          people={people}
          onClose={() => setSheet(null)}
          onAdd={(payment) => {
            setDraft((current) => ({
              ...current,
              payments: [...current.payments, newPayment(current, payment)],
              names: namesWith(current, people, [payment.personId]),
            }))
            setSheet(null)
          }}
        />
      ) : null}
      {sheet === 'save' ? (
        <SaveDialog
          suggestedName={draft.what.trim()}
          onClose={() => setSheet(null)}
          onSave={async (name) => {
            const potId = await save(
              savePayload(groupSlug, name, draft, outcome, people),
            )
            await navigate(linkTo('pot', { potId }))
          }}
        />
      ) : null}
      {dialog}
    </div>
  )
}
