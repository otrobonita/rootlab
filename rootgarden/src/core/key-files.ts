/**
 * The files of a bundle that tell the answer: closed while the key is hidden (RG-014). The scenario says what was planted, and
 * the twin, compared with the traces, shows where (bundle-format.md section 2).
 */
const OF_THE_KEY: ReadonlySet<string> = new Set(['ground-truth.json', 'scenario.yaml']);

export const tellsTheAnswer = (name: string): boolean => OF_THE_KEY.has(name) || /^(?:exports\/)?twin\//.test(name);
