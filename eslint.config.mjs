import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const config = [
  ...nextVitals,
  ...nextTs,
  { ignores: ['.next/**', '.next-e2e/**', '.e2e/**', '.perf/**', 'coverage/**', 'playwright-report/**', 'test-results/**', 'node_modules/**', 'dist/**', 'src/generated/**', 'next-env.d.ts'] },
];

export default config;
