import type { GoTrueClient } from '@supabase/auth-js'

/**
 * Identyfikator nauczyciela dla tras z wynikami i ocenami, null dla każdej innej osoby.
 * `auth` powstaje na jedno żądanie i czyta sesję z jego ciasteczek.
 */
export async function nauczyciel(auth: Pick<GoTrueClient, 'getSession'>): Promise<string | null> {
  const { data, error } = await auth.getSession()
  if (error || !data.session) return null
  const { user } = data.session
  return user.app_metadata.rola === 'nauczyciel' ? user.id : null
}
