// Cale workflowy na atrapach agentow — wspolne dla testow uwag agentow budujacych. Plik nie ma testow.
//
// Runtime Workflow wykonuje skrypt z `agent`, `parallel`, `log`, `phase` i `workflow` jako zmiennymi globalnymi; tu dostaje je jako
// argumenty. Test widzi to samo, co run: polecenia agentow, argumenty pod-workflowow, stan zapisany na dysk i wynik.

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const KATALOG = dirname(fileURLToPath(import.meta.url))
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor

/** @typedef {{ schema: any, label: string, agentType?: string, effort?: string }} Opcje */
/** @typedef {{ etykieta: string, prompt: string, opcje: Opcje }} Wywolanie */
/** @typedef {(etykieta: string, prompt: string) => unknown} Odpowiedz */

/**
 * @param {string} nazwa  plik workflowu bez rozszerzenia
 * @param {unknown} args
 * @param {Odpowiedz} odpowiedz  wynik agenta po etykiecie; undefined = null (agent padl)
 * @param {(nazwa: string, args: any) => unknown} [podWorkflow]
 * @returns {Promise<{ wynik: Record<string, any>, wywolania: Wywolanie[], logi: string[] }>}
 */
export async function uruchomWorkflow(nazwa, args, odpowiedz, podWorkflow = () => null) {
  const zrodlo = readFileSync(resolve(KATALOG, `../${nazwa}.js`), 'utf8').replace(/^export const meta = /m, 'const meta = ')
  /** @type {Wywolanie[]} */
  const wywolania = []
  /** @type {string[]} */
  const logi = []
  const agent = async (/** @type {string} */ prompt, /** @type {Opcje} */ opcje) => {
    wywolania.push({ etykieta: opcje.label, prompt, opcje })
    return odpowiedz(opcje.label, prompt) ?? null
  }
  const parallel = (/** @type {(() => Promise<unknown>)[]} */ thunki) => Promise.all(thunki.map((t) => t()))
  const wynik = await new AsyncFunction('args', 'agent', 'parallel', 'log', 'phase', 'workflow', zrodlo)(
    args, agent, parallel, (/** @type {string} */ l) => logi.push(l), () => {}, async (/** @type {string} */ n, /** @type {unknown} */ a) => podWorkflow(n, a))
  return { wynik, wywolania, logi }
}
