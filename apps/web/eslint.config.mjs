import appStructure from '@my-startup-template/eslint-config/app-structure';
import config from '@my-startup-template/eslint-config/next';

export default [
  ...config,
  ...appStructure(import.meta.dirname),
  {
    ignores: ['.next/**', 'next-env.d.ts'],
  },
];
