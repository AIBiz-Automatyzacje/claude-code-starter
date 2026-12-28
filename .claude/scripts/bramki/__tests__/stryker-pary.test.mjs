// Test w osobnym katalogu (Exam Platform: tests/unit/…) znajduje swoj kod po nazwie pliku i podobienstwie sciezki.

import test from 'node:test'
import assert from 'node:assert/strict'

import { paryTestu, zakresyStrykera, zmianyPlikow } from '../stryker.mjs'

test('paryTestu: osobny katalog testow, __tests__ obok kodu i pakiety monorepo; plik obok wygrywa', () => {
  const pliki = ['src/app/exam/page.tsx', 'src/app/courses/page.tsx', 'src/lib/mail.ts', 'apps/api/src/services/mail.ts', 'apps/web/src/services/mail.ts', 'src/hooks/use-save.ts']
  assert.deepEqual(paryTestu('tests/unit/app/courses/page.test.tsx', pliki), ['src/app/courses/page.tsx'])
  assert.deepEqual(paryTestu('tests/unit/lib/mail.test.ts', pliki), ['src/lib/mail.ts'])
  assert.deepEqual(paryTestu('src/lib/__tests__/mail.test.ts', pliki), ['src/lib/mail.ts'])
  assert.deepEqual(paryTestu('apps/api/tests/services/mail.test.ts', pliki), ['apps/api/src/services/mail.ts'])
  assert.deepEqual(paryTestu('tests/use-save.test.tsx', pliki), ['src/hooks/use-save.ts'])
  assert.deepEqual(paryTestu('src/lib/mail.test.ts', pliki), ['src/lib/mail.ts'])
})

test('paryTestu: ta sama nazwa bez katalogu testow, inna nazwa i zwykly plik nie daja pary', () => {
  assert.deepEqual(paryTestu('src/a/mail.test.ts', ['src/b/mail.ts']), [])
  assert.deepEqual(paryTestu('tests/unit/poczta.test.ts', ['src/lib/mail.ts']), [])
  assert.deepEqual(paryTestu('tests/pomoc.ts', ['src/pomoc.ts']), [])
})

test('paryTestu: testy przez cala aplikacje i test z innego katalogu nie wskazuja przypadkowego pliku', () => {
  assert.deepEqual(paryTestu('tests/e2e/login.spec.ts', ['src/lib/login.ts']), [])
  assert.deepEqual(paryTestu('tests/akceptacja/login.test.ts', ['src/lib/login.ts']), [])
  assert.deepEqual(paryTestu('tests/unit/billing/index.test.ts', ['src/auth/index.ts']), [])
  assert.deepEqual(paryTestu('tests/unit/app/obraz.test.tsx', ['src/app/[slug]/obraz.tsx']), ['src/app/[slug]/obraz.tsx'])
})

test('zakresy i tryb buildera: linie kodu z src/ przy tescie z tests/, a lista z samym kodem dobiera test', () => {
  const zmiany = { pliki: ['src/lib/mail.ts', 'src/lib/sms.ts', 'tests/unit/lib/mail.test.ts'], dodaneLinie: { 'src/lib/mail.ts': [4, 5], 'src/lib/sms.ts': [1], 'tests/unit/lib/mail.test.ts': [1] }, diffU0: '' }
  assert.deepEqual(zakresyStrykera(zmiany), ['src/lib/mail.ts:4-5'])
  assert.deepEqual(zmianyPlikow(zmiany, ['src/lib/mail.ts']).pliki, ['src/lib/mail.ts', 'tests/unit/lib/mail.test.ts'])
  assert.deepEqual(zmianyPlikow(zmiany, ['tests/unit/lib/mail.test.ts']).pliki, ['src/lib/mail.ts', 'tests/unit/lib/mail.test.ts'])
})
