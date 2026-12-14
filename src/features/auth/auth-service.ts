import type { SupabaseClient } from '@supabase/supabase-js'
import type { Aal, Assurance } from './auth-step'

export type { Assurance } from './auth-step'

export type TotpEnrollment = {
  factorId: string
  /** Supabase returns the QR code as an SVG data URL (allowed by CSP img-src data:). */
  qrCodeDataUrl: string
  /** Shown so the user can add it to a password manager as the 2nd factor (D4). */
  secret: string
}

/**
 * Port the UI depends on. The Supabase adapter below is the only place that
 * talks to Supabase Auth, so components stay testable with a fake.
 */
export interface AuthService {
  getAssurance(): Promise<Assurance>
  /** Subscribe to auth changes. Returns an unsubscribe function. */
  onChange(callback: () => void): () => void
  signInWithGoogle(): Promise<void>
  startTotpEnrollment(friendlyName?: string): Promise<TotpEnrollment>
  /** Every verified TOTP factor (e.g. the main authenticator and a backup). */
  getVerifiedTotpFactorIds(): Promise<string[]>
  verifyTotp(factorId: string, code: string): Promise<void>
  signOut(): Promise<void>
}

/** Anything other than an exact known level becomes null (fail closed). */
const toAal = (level: string | null): Aal | null => (level === 'aal1' || level === 'aal2' ? level : null)

export function createSupabaseAuthService(client: SupabaseClient): AuthService {
  return {
    async getAssurance() {
      const { data: sessionData } = await client.auth.getSession()
      if (!sessionData.session) return { hasSession: false, currentLevel: null, nextLevel: null }
      const { data, error } = await client.auth.mfa.getAuthenticatorAssuranceLevel()
      if (error) throw error
      return {
        hasSession: true,
        currentLevel: toAal(data.currentLevel),
        nextLevel: toAal(data.nextLevel),
      }
    },

    onChange(callback) {
      const { data } = client.auth.onAuthStateChange(() => {
        // Never call Supabase from inside this callback (it can deadlock the
        // client's auth lock); defer to the next tick instead.
        setTimeout(callback, 0)
      })
      return () => data.subscription.unsubscribe()
    },

    async signInWithGoogle() {
      const { error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin },
      })
      if (error) throw error
    },

    async startTotpEnrollment(friendlyName = 'Authenticator') {
      // Clear abandoned, never-verified factors so a retry doesn't collide.
      const { data: factors, error: listError } = await client.auth.mfa.listFactors()
      if (listError) throw listError
      for (const f of factors.all) {
        if (f.factor_type === 'totp' && f.status === 'unverified') {
          await client.auth.mfa.unenroll({ factorId: f.id })
        }
      }
      const { data, error } = await client.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: `${friendlyName} ${new Date().toISOString().slice(0, 10)}`,
      })
      if (error) throw error
      return { factorId: data.id, qrCodeDataUrl: data.totp.qr_code, secret: data.totp.secret }
    },

    async getVerifiedTotpFactorIds() {
      const { data, error } = await client.auth.mfa.listFactors()
      if (error) throw error
      return data.totp.map((f) => f.id)
    },

    async verifyTotp(factorId, code) {
      const { error } = await client.auth.mfa.challengeAndVerify({ factorId, code })
      if (error) throw error
    },

    async signOut() {
      // 'global' revokes every refresh token for this user, on every device.
      const { error } = await client.auth.signOut({ scope: 'global' })
      if (error) throw error
    },
  }
}
