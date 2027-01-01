// Wylacznik telemetrii. Skan czyta transkrypty wszystkich projektow z ~/.claude/projects (dzieki temu raport porownuje projekty),
// wiec wylacznik tez jest jeden na komputer: ustawienie w jednym projekcie nie zatrzymaloby skanu z hooka innego projektu.
// Plik lezy poza ~/.claude/telemetry/, zeby usuniecie zebranych danych nie wlaczalo telemetrii z powrotem. Doctor czyta go wprost.

import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const PLIK_WYLACZNIKA = join(homedir(), '.claude', 'telemetria-wylaczona')
export const OPIS_WYLACZONEJ = 'telemetria jest wylaczona na tym komputerze (wlaczenie: node .claude/scripts/telemetria/zbierz.mjs --wlacz)'

/** @returns {boolean} */
export const wylaczona = () => existsSync(PLIK_WYLACZNIKA)

/** @param {boolean} wylacz */
export function przelacz(wylacz) {
  if (!wylacz) return rmSync(PLIK_WYLACZNIKA, { force: true })
  mkdirSync(dirname(PLIK_WYLACZNIKA), { recursive: true })
  writeFileSync(PLIK_WYLACZNIKA, 'Telemetria szablonu Claude Code Starter jest wylaczona. Wlaczenie: node .claude/scripts/telemetria/zbierz.mjs --wlacz\n')
}
