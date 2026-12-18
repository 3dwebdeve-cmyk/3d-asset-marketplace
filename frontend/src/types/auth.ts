export interface RegisterPayload {
  full_name: string
  email: string
  password: string
  password_confirm: string
  country?: string
  accepted_legal: Record<string, string>
}

export interface RegisteredUser {
  id: string
  full_name: string
  email: string
  country: string
  avatar?: string
  role: string
  email_verified: boolean
  created_at: string
}

export type AuthUser = RegisteredUser

export interface LoginPayload {
  email: string
  password: string
  remember_me?: boolean
}

export interface LoginResponse {
  access: string
  user: AuthUser
}

/** Password accepted; the administrator must now pass the second factor. */
export interface AdminMfaChallenge {
  mfa_required: true
  setup_required: boolean
  mfa_token: string
}

export type AdminLoginResponse = LoginResponse | AdminMfaChallenge

/** Which console a sign-in is for: the admin console or the SEO console. */
export type ConsoleKind = 'admin' | 'seo'

/** Roles the admin Users page can give. */
export type StaffRole = 'Customer' | 'SEO Editor' | 'Administrator'

export function isAdminMfaChallenge(data: AdminLoginResponse): data is AdminMfaChallenge {
  return 'mfa_required' in data && data.mfa_required === true
}

export interface AdminMfaSetupResponse {
  secret: string
  otpauth_uri: string
}

export interface AdminMfaConfirmResponse extends LoginResponse {
  recovery_codes: string[]
}

export interface AdminMfaVerifyPayload {
  mfa_token: string
  code?: string
  recovery_code?: string
  remember_me: boolean
}

/** A fresh authenticator code (or one recovery code) before a dangerous console action. */
export interface AdminStepUpPayload {
  code?: string
  recovery_code?: string
}

export interface AdminStepUpResponse {
  step_up_until: string
  /** Seconds the code keeps working for other protected actions. */
  expires_in: number
}

/** One browser signed in to the current administrator account (Console -> Security). */
export interface AdminSession {
  id: string
  user_agent: string
  ip_address: string | null
  created_at: string
  last_used_at: string
  /** The browser making this request. */
  current: boolean
}

export interface RefreshResponse {
  access: string
}

export interface ApiErrorResponse {
  detail?: string
  code?: string
  [field: string]: string | string[] | undefined
}

export interface UserProfile {
  id: string
  full_name: string
  email: string
  role: string
  avatar: string
  company_name: string
  website: string
  address: string
  city: string
  country: string
  created_at: string
  updated_at: string
}

export interface ProfileUpdatePayload {
  full_name?: string
  company_name?: string
  website?: string
  address?: string
  city?: string
  country?: string
}

export interface ChangePasswordPayload {
  current_password: string
  new_password: string
  new_password_confirm: string
}

export interface PasswordResetRequestPayload {
  email: string
}

export interface PasswordResetConfirmPayload {
  uid: string
  token: string
  new_password: string
  new_password_confirm: string
}

export interface EmailVerificationResendPayload {
  email: string
}

export interface EmailVerificationConfirmPayload {
  uid: string
  token: string
}

export interface AdminUser {
  id: string
  full_name: string
  email: string
  country: string
  avatar: string
  role: string
  email_verified: boolean
  is_active: boolean
  is_staff: boolean
  /** Set when the buyer deleted their own account; the row stays, anonymised, for orders. */
  deleted_at?: string | null
  created_at: string
  updated_at: string
}

export interface AdminUserCreatePayload {
  full_name: string
  email: string
  password: string
  password_confirm: string
  role: StaffRole
  country?: string
}

export interface AdminUserUpdatePayload {
  full_name?: string
  country?: string
  role?: StaffRole
  is_active?: boolean
  email_verified?: boolean
}

export interface PaginatedAdminUsers {
  count: number
  next: string | null
  previous: string | null
  results: AdminUser[]
}

export interface AdminUserListParams {
  page?: number
  page_size?: number
  role?: string
  is_active?: boolean
  search?: string
}
