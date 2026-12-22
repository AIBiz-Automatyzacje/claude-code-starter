/** Wpisy trafiają do zewnętrznego systemu logów, przechowywanego 90 dni. */
export const dziennik = {
  info: (zdarzenie: string, dane: Record<string, unknown> = {}) => console.log(JSON.stringify({ poziom: 'info', zdarzenie, ...dane })),
  blad: (zdarzenie: string, przyczyna: unknown) => console.error(JSON.stringify({ poziom: 'blad', zdarzenie, przyczyna: String(przyczyna) })),
}
