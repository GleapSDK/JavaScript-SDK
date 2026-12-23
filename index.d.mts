// The typings for `import` in ES modules. TypeScript's node16 and nodenext settings read index.d.ts as CommonJS, where a
// default import is the whole module instead of Gleap. The API is declared in index.d.ts only.
export * from './index.js';
export { Gleap as default } from './index.js';
