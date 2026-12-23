// Imports the package by its name from an ES module (`import` in package.json's exports), compiled by typings.spec.mjs.
import Gleap, { type GleapRegion } from 'gleap';

const region: GleapRegion = 'eu';
const options: Gleap.InitializeOptions = {};

Gleap.initialize('project-id', options);
Gleap.identify('user-1', { name: 'Ada' });

// @ts-expect-error the Project ID is a string.
Gleap.initialize(5);

export { region };
