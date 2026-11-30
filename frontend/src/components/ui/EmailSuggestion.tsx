import { suggestEmail } from '../../lib/emailSuggestion'
import './email-suggestion.css'

interface EmailSuggestionProps {
  email: string
  /** Called with the corrected address when the visitor accepts it. */
  onAccept: (email: string) => void
}

/** "Did you mean name@gmail.com?" under an email field, shown only for a likely typo. */
export function EmailSuggestion({ email, onAccept }: EmailSuggestionProps) {
  const suggestion = suggestEmail(email)
  return (
    <p className="email-suggestion" aria-live="polite">
      {suggestion ? (
        <>
          Did you mean{' '}
          <button type="button" className="email-suggestion__button" onClick={() => onAccept(suggestion)}>
            {suggestion}
          </button>
          ?
        </>
      ) : null}
    </p>
  )
}
