import { dziennik } from './dziennik.ts'

const LIMIT_CZASU_MS = 10_000

/** Mail po zakupie wyróżnienia, wołany z kolejki zadań. */
export async function wyslijPotwierdzenie(zakupId: string, adres: string, klucz: string, pobierz: typeof fetch = fetch): Promise<void> {
  await pobierz('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${klucz}`, 'content-type': 'application/json', 'idempotency-key': `potwierdzenie-${zakupId}` },
    body: JSON.stringify({
      from: 'Katalog <katalog@example.com>',
      to: [adres],
      subject: 'Wyróżnienie jest aktywne',
      text: 'Dziękujemy za zakup. Projekt będzie wyróżniony przez 30 dni.',
    }),
    signal: AbortSignal.timeout(LIMIT_CZASU_MS),
  })
  dziennik.info('potwierdzenie-wyslane', { zakupId })
}
