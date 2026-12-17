/** The files of a bundle that tell the answer: closed while the key is hidden (RG-014). The scenario says what was planted. */
const OF_THE_KEY: ReadonlySet<string> = new Set(['ground-truth.json', 'scenario.yaml']);

export const tellsTheAnswer = (name: string): boolean => OF_THE_KEY.has(name);
