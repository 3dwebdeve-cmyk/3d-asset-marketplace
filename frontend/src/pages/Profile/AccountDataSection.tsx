import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { downloadAccountData, requestAccountDeletion } from '../../api/authApi'
import { Alert } from '../../components/ui/Alert'
import { getApiErrorMessage } from '../../lib/apiError'

/** Download a copy of your data, or ask for the link that deletes your account. */
export function AccountDataSection() {
  const [confirmingDelete, setConfirmingDelete] = useState(false)

  const exportMutation = useMutation({ mutationFn: downloadAccountData })
  const deleteMutation = useMutation({ mutationFn: requestAccountDeletion })

  return (
    <section className="profile-form" aria-labelledby="yourDataSection">
      <h2 className="section-title links-section" id="yourDataSection">
        Your data
      </h2>

      <div className="form-row">
        <p className="form-label">Download my data</p>
        <div className="form-control-wrap">
          <p>Save a copy of your account, orders, licenses, downloads, reviews and wishlist.</p>
          {exportMutation.isError ? (
            <Alert
              variant="error"
              message={getApiErrorMessage(
                exportMutation.error,
                'Could not prepare your data. Please try again.',
              )}
            />
          ) : null}
          <button
            type="button"
            className="btn-cancel"
            disabled={exportMutation.isPending}
            onClick={() => exportMutation.mutate()}
          >
            {exportMutation.isPending ? 'Preparing…' : 'Download my data'}
          </button>
        </div>
      </div>

      <div className="form-row">
        <p className="form-label">Delete my account</p>
        <div className="form-control-wrap">
          {deleteMutation.isSuccess ? (
            <Alert variant="success" message={deleteMutation.data.detail} />
          ) : confirmingDelete ? (
            <>
              <p>
                This removes your name, email, profile, cart, wishlist and sign-ins, and you will
                no longer be able to download your purchases. It cannot be undone. Your orders and
                invoices are kept because tax law requires it, and your reviews stay as
                &ldquo;Former customer&rdquo;.
              </p>
              <p>We will email you a link. Your account is deleted only when you open it.</p>
              {deleteMutation.isError ? (
                <Alert
                  variant="error"
                  message={getApiErrorMessage(
                    deleteMutation.error,
                    'Could not start deleting your account. Please try again.',
                  )}
                />
              ) : null}
              <div className="form-bottom-actions">
                <button
                  type="button"
                  className="btn-save-changes"
                  disabled={deleteMutation.isPending}
                  onClick={() => deleteMutation.mutate()}
                >
                  {deleteMutation.isPending ? 'Please wait…' : 'Email me the link'}
                </button>
                <button
                  type="button"
                  className="btn-cancel"
                  disabled={deleteMutation.isPending}
                  onClick={() => setConfirmingDelete(false)}
                >
                  Cancel
                </button>
              </div>
            </>
          ) : (
            <>
              <p>Permanently delete your account and personal data.</p>
              <button
                type="button"
                className="btn-cancel"
                onClick={() => setConfirmingDelete(true)}
              >
                Delete my account
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  )
}
