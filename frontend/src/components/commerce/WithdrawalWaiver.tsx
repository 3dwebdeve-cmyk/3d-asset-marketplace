import { Link } from 'react-router-dom'

import { downloadTermsText } from '../../lib/downloadTerms'
import { REFUND_POLICY_PATH } from '../../lib/legalDocuments'
import '../../styles/withdrawal-waiver.css'

/** The notice's wording before the Refund Policy link, for the button named `action`. */
export function withdrawalWaiverText(action: string): string {
  return `By clicking ${action}, you ask for instant access to your files and give up your 14-day right to cancel once they are available. See our`
}

/**
 * The lines every Buy / Checkout button shows just above it: how long the downloads last, then
 * the waiver. EU and UK buyers keep a 14-day
 * right to cancel a digital purchase unless they agree, before paying, to get the files at once
 * and give that right up. Clicking the named button is that agreement: the checkout request
 * then sends `withdrawal_waiver: true`, which the API requires and records on the order.
 */
export function WithdrawalWaiverNotice({ action }: { action: string }) {
  return (
    <>
      <p className="withdrawal-waiver">{downloadTermsText()}</p>
      <p className="withdrawal-waiver">
        {withdrawalWaiverText(action)}{' '}
        <Link className="auth-link" to={REFUND_POLICY_PATH} target="_blank" rel="noreferrer">
          Refund Policy
        </Link>
        .
      </p>
    </>
  )
}
