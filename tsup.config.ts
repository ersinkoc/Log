import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'plugins/index': 'src/plugins/index.ts',
    'transports/index': 'src/transports/index.ts'
  },
  format: ['esm', 'cjs'],
  dts: true,
  splitting: false,
  noExternal: ['@oxog/plugin'],
  sourcemap: true,
  clean: true
});
