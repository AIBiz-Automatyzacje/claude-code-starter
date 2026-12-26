import { api } from './api.ts'

/** Krótko ważny token zalogowanej osoby; serwer odnawia go z ciasteczka sesji. */
export async function token(): Promise<string> {
  return (await api<{ token: string }>('/sesja/token')).token
}
