// Czesc modulu windows.mjs, ktora da sie sprawdzic bez Windowsa.
//
// Uruchomienie: node --test .claude/scripts/e2e/__tests__/windows.test.mjs

import test from 'node:test'
import assert from 'node:assert/strict'

import { envPowershella } from '../windows.mjs'

test('srodowisko powershell.exe 5.1 bez PSModulePath z PowerShell 7, niezaleznie od wielkosci liter; reszta bez zmian', () => {
  assert.deepEqual(envPowershella({ PSModulePath: 'C:\\PS7', Path: 'C:\\x', E2E_URL: 'u' }), { Path: 'C:\\x', E2E_URL: 'u' })
  assert.deepEqual(envPowershella({ PSMODULEPATH: 'C:\\PS7' }), {})
})
