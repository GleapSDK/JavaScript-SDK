// index.d.ts as a TypeScript project compiles against it, with the options of `npm run typecheck`.
import { fileURLToPath } from 'node:url';

import { expect, test } from '@playwright/test';
import ts from 'typescript';

const FIXTURE = fileURLToPath(new URL('typings.fixture.ts', import.meta.url));

// An unused @ts-expect-error is itself an error, so no errors means every marked call was rejected.
test('index.d.ts accepts the calls in typings.fixture.ts and rejects the ones marked @ts-expect-error', () => {
  const program = ts.createProgram([FIXTURE], { strict: true, noEmit: true, types: ['node'] });
  const errors = ts.getPreEmitDiagnostics(program).map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, ' '));
  expect(errors).toEqual([]);
});

const { ESNext, Node16, NodeNext } = ts.ModuleKind;
const { Bundler, Node16: Node16Resolution, NodeNext: NodeNextResolution } = ts.ModuleResolutionKind;
const PROJECTS = [
  ['an ES module with nodenext', 'mts', NodeNext, NodeNextResolution],
  ['an ES module with node16', 'mts', Node16, Node16Resolution],
  ['an ES module with a bundler', 'mts', ESNext, Bundler],
  ['a CommonJS module with nodenext', 'cts', NodeNext, NodeNextResolution],
  ['a CommonJS module with node16', 'cts', Node16, Node16Resolution],
];

// The package resolves its own name through the exports in package.json, as in a project that installed it.
for (const [project, extension, module, moduleResolution] of PROJECTS) {
  test(`import Gleap from 'gleap' has the SDK's types in ${project}`, () => {
    const fixture = fileURLToPath(new URL(`packageImport.fixture.${extension}`, import.meta.url));
    const program = ts.createProgram([fixture], { strict: true, noEmit: true, target: ts.ScriptTarget.ES2022, types: [], module, moduleResolution });
    const errors = ts.getPreEmitDiagnostics(program).map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, ' '));
    expect(errors).toEqual([]);
  });
}
