import { apiClient } from '../api/client'

/** Bootstrap defaults used by isolated component tests; live app loads the server versions. */
export const LEGAL_DOCUMENT_VERSIONS = {
  terms: '2026-09-18',
  privacy: '2026-11-30',
}

export async function loadLegalDocumentVersions(): Promise<void> {
  const { data } = await apiClient.get<{ versions: Record<string, string> }>(
    '/api/v1/auth/legal-documents/',
  )
  if (!data.versions?.terms || !data.versions?.privacy) {
    throw new Error('Current legal documents are unavailable.')
  }
  LEGAL_DOCUMENT_VERSIONS.terms = data.versions.terms
  LEGAL_DOCUMENT_VERSIONS.privacy = data.versions.privacy
}

/** Payload for register / checkout / quotation pay `accepted_legal`. */
export function currentAcceptedLegalPayload(): Record<string, string> {
  return { ...LEGAL_DOCUMENT_VERSIONS }
}

export const TERMS_PATH = '/terms'
export const PRIVACY_PATH = '/privacy'
export const REFUND_POLICY_PATH = '/refunds'
export const LICENSE_PATH = '/license'
export const FAQ_PATH = '/faq'

/** Shown on the Refund Policy page. Buyers agree to it by clicking Buy now / Checkout under the
 * immediate-access notice; the server records its own REFUND_POLICY_VERSION on each order, so
 * keep the two in step. */
export const REFUND_POLICY_VERSION = '2026-11-30'
export const COOKIE_POLICY_PATH = '/cookies'

/** Shown on the Cookie Policy page only. Users are not asked to accept it, so it stays out of
 * LEGAL_DOCUMENT_VERSIONS (that map is sent as `accepted_legal` at register and checkout). */
export const COOKIE_POLICY_VERSION = '2026-11-30'
