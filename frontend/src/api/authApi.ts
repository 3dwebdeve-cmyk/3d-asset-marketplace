import { apiClient, refreshSessionAccessToken } from './client'
import type {
  AdminLoginResponse,
  AdminMfaConfirmResponse,
  AdminMfaSetupResponse,
  AdminMfaVerifyPayload,
  AdminSession,
  AdminStepUpPayload,
  AdminStepUpResponse,
  AdminUser,
  AdminUserCreatePayload,
  AdminUserListParams,
  AdminUserUpdatePayload,
  AuthUser,
  ConsoleKind,
  ChangePasswordPayload,
  LoginPayload,
  LoginResponse,
  PaginatedAdminUsers,
  PasswordResetConfirmPayload,
  PasswordResetRequestPayload,
  EmailVerificationConfirmPayload,
  EmailVerificationResendPayload,
  ProfileUpdatePayload,
  RefreshResponse,
  RegisterPayload,
  RegisteredUser,
  UserProfile,
} from '../types/auth'

export async function registerUser(payload: RegisterPayload): Promise<RegisteredUser> {
  const response = await apiClient.post<RegisteredUser>('/api/v1/auth/register/', payload)
  return response.data
}

export async function loginUser(payload: LoginPayload): Promise<LoginResponse> {
  const response = await apiClient.post<LoginResponse>('/api/v1/auth/login/', payload)
  return response.data
}

export async function loginWithGoogle(
  idToken: string,
  rememberMe = true,
): Promise<LoginResponse> {
  const response = await apiClient.post<LoginResponse>('/api/v1/auth/google/', {
    id_token: idToken,
    remember_me: rememberMe,
  })
  return response.data
}

/** Sign-in endpoints of each console: /api/v1/auth/admin/ or /api/v1/auth/seo/. */
function consoleAuthBase(kind: ConsoleKind): string {
  return kind === 'seo' ? '/api/v1/auth/seo' : '/api/v1/auth/admin'
}

export async function adminLoginUser(
  payload: LoginPayload,
  kind: ConsoleKind = 'admin',
): Promise<AdminLoginResponse> {
  const response = await apiClient.post<AdminLoginResponse>(`${consoleAuthBase(kind)}/login/`, {
    ...payload,
    // Console sessions are never remembered (the server enforces this too).
    remember_me: false,
  })
  return response.data
}

export async function adminMfaSetup(
  mfaToken: string,
  enrollmentCode: string,
  kind: ConsoleKind = 'admin',
): Promise<AdminMfaSetupResponse> {
  const response = await apiClient.post<AdminMfaSetupResponse>(
    `${consoleAuthBase(kind)}/mfa/setup/`,
    {
      mfa_token: mfaToken,
      enrollment_code: enrollmentCode,
    },
  )
  return response.data
}

export async function adminMfaConfirm(
  mfaToken: string,
  code: string,
  rememberMe: boolean,
  kind: ConsoleKind = 'admin',
): Promise<AdminMfaConfirmResponse> {
  const response = await apiClient.post<AdminMfaConfirmResponse>(
    `${consoleAuthBase(kind)}/mfa/confirm/`,
    { mfa_token: mfaToken, code, remember_me: rememberMe },
  )
  return response.data
}

export async function adminMfaVerify(
  payload: AdminMfaVerifyPayload,
  kind: ConsoleKind = 'admin',
): Promise<LoginResponse> {
  const response = await apiClient.post<LoginResponse>(
    `${consoleAuthBase(kind)}/mfa/verify/`,
    payload,
  )
  return response.data
}

export async function refreshAccessToken(): Promise<RefreshResponse> {
  const access = await refreshSessionAccessToken()
  return { access }
}

export async function getCurrentUser(): Promise<AuthUser> {
  const response = await apiClient.get<AuthUser>('/api/v1/auth/me/')
  return response.data
}

export async function getAdminCurrentUser(): Promise<AuthUser> {
  const response = await apiClient.get<AuthUser>('/api/v1/auth/admin/me/')
  return response.data
}

/** Session probe for the SEO console (SEO Editors and Administrators). */
export async function getSeoCurrentUser(): Promise<AuthUser> {
  const response = await apiClient.get<AuthUser>('/api/v1/seo/me/')
  return response.data
}

/**
 * Ends this sign-in on the server. The caller clears the browser first and passes the access
 * token it had, since the store no longer holds it. `keepalive` lets the request finish even
 * when the tab closes or reloads straight after the click. It bypasses apiClient on purpose:
 * a 401 here must never start a token refresh, which could sign this browser back in.
 */
export async function logoutUser(accessToken: string | null): Promise<void> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`
  const response = await fetch(`${apiClient.defaults.baseURL ?? ''}/api/v1/auth/logout/`, {
    method: 'POST',
    headers,
    body: '{}',
    credentials: 'include',
    keepalive: true,
  })
  if (!response.ok) {
    throw new Error(`Sign-out was not confirmed (HTTP ${response.status}).`)
  }
}

export async function getProfile(): Promise<UserProfile> {
  const response = await apiClient.get<UserProfile>('/api/v1/auth/profile/')
  return response.data
}

export async function updateProfile(payload: ProfileUpdatePayload): Promise<UserProfile> {
  const response = await apiClient.patch<UserProfile>('/api/v1/auth/profile/', payload)
  return response.data
}

export async function uploadAvatar(file: File): Promise<UserProfile> {
  const formData = new FormData()
  formData.append('avatar', file)
  const response = await apiClient.post<UserProfile>('/api/v1/auth/profile/avatar/', formData)
  return response.data
}

export async function deleteAvatar(): Promise<UserProfile> {
  const response = await apiClient.delete<UserProfile>('/api/v1/auth/profile/avatar/')
  return response.data
}

export async function changePassword(payload: ChangePasswordPayload): Promise<void> {
  await apiClient.post('/api/v1/auth/change-password/', payload)
}

/** Emails the signed-in buyer a link that confirms deleting their account. */
export async function requestAccountDeletion(): Promise<{ detail: string }> {
  const response = await apiClient.post<{ detail: string }>('/api/v1/auth/me/delete-request/', {})
  return response.data
}

/** Deletes the account named by the emailed link's token. Works without being signed in. */
export async function confirmAccountDeletion(token: string): Promise<{ detail: string }> {
  const response = await apiClient.post<{ detail: string }>('/api/v1/auth/me/delete-confirm/', {
    token,
  })
  return response.data
}

/** Saves a JSON copy of everything the site holds about the signed-in buyer. */
export async function downloadAccountData(): Promise<void> {
  const { data } = await apiClient.get<Blob>('/api/v1/auth/me/export/', { responseType: 'blob' })
  const objectUrl = URL.createObjectURL(data)
  const anchor = document.createElement('a')
  anchor.href = objectUrl
  anchor.download = `assethive3d-my-data-${new Date().toISOString().slice(0, 10)}.json`
  anchor.click()
  URL.revokeObjectURL(objectUrl)
}

export async function requestPasswordReset(
  payload: PasswordResetRequestPayload,
): Promise<{ detail: string }> {
  const response = await apiClient.post<{ detail: string }>(
    '/api/v1/auth/password-reset/',
    payload,
  )
  return response.data
}

export async function confirmPasswordReset(
  payload: PasswordResetConfirmPayload,
): Promise<{ detail: string }> {
  const response = await apiClient.post<{ detail: string }>(
    '/api/v1/auth/password-reset/confirm/',
    payload,
  )
  return response.data
}

export async function resendEmailVerification(
  payload: EmailVerificationResendPayload,
): Promise<{ detail: string }> {
  const response = await apiClient.post<{ detail: string }>(
    '/api/v1/auth/email-verification/resend/',
    payload,
  )
  return response.data
}

/** ``access`` and ``user`` come only when the link signs this browser in. */
export async function confirmEmailVerification(
  payload: EmailVerificationConfirmPayload,
): Promise<{ detail: string } & Partial<LoginResponse>> {
  const response = await apiClient.post<{ detail: string } & Partial<LoginResponse>>(
    '/api/v1/auth/email-verification/confirm/',
    payload,
  )
  return response.data
}

export async function listAdminUsers(
  params: AdminUserListParams = {},
): Promise<PaginatedAdminUsers> {
  const response = await apiClient.get<PaginatedAdminUsers>('/api/v1/auth/admin/users/', {
    params,
  })
  return response.data
}

export async function getAdminUser(userId: string): Promise<AdminUser> {
  const response = await apiClient.get<AdminUser>(`/api/v1/auth/admin/users/${userId}/`)
  return response.data
}

export async function createAdminUser(payload: AdminUserCreatePayload): Promise<AdminUser> {
  const response = await apiClient.post<AdminUser>('/api/v1/auth/admin/users/', payload)
  return response.data
}

export async function updateAdminUser(
  userId: string,
  payload: AdminUserUpdatePayload,
): Promise<AdminUser> {
  const response = await apiClient.patch<AdminUser>(
    `/api/v1/auth/admin/users/${userId}/`,
    payload,
  )
  return response.data
}

export async function deactivateAdminUser(userId: string): Promise<AdminUser> {
  const response = await apiClient.delete<AdminUser>(`/api/v1/auth/admin/users/${userId}/`)
  return response.data
}

export interface AdminRecoveryCodesStatus {
  enrolled: boolean
  remaining: number
}

export async function getAdminRecoveryCodesStatus(): Promise<AdminRecoveryCodesStatus> {
  const response = await apiClient.get<AdminRecoveryCodesStatus>(
    '/api/v1/auth/admin/mfa/recovery-codes/',
  )
  return response.data
}

export async function getAdminSessions(): Promise<AdminSession[]> {
  const response = await apiClient.get<{ results: AdminSession[] }>('/api/v1/auth/admin/sessions/')
  return response.data.results
}

/** Signs out another browser of this administrator. Asks for an authenticator code first. */
export async function endAdminSession(sessionId: string): Promise<void> {
  await apiClient.delete(`/api/v1/auth/admin/sessions/${sessionId}/`)
}

/** Signs out every other browser of this administrator. Returns how many were signed out. */
export async function signOutOtherAdminSessions(): Promise<number> {
  const response = await apiClient.post<{ signed_out: number }>(
    '/api/v1/auth/admin/sessions/sign-out-others/',
    {},
  )
  return response.data.signed_out
}

/** Opens a short window for dangerous console actions on this session (403 `step_up_required`). */
export async function adminStepUp(payload: AdminStepUpPayload): Promise<AdminStepUpResponse> {
  const response = await apiClient.post<AdminStepUpResponse>('/api/v1/auth/admin/step-up/', payload)
  return response.data
}

export async function replaceAdminRecoveryCodes(code: string): Promise<string[]> {
  const response = await apiClient.post<{ recovery_codes: string[] }>(
    '/api/v1/auth/admin/mfa/recovery-codes/',
    { code },
  )
  return response.data.recovery_codes
}
