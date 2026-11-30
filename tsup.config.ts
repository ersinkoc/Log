import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'plugins/index': 'src/plugins/index.ts',
    'transports/index': 'src/transports/index.ts'
  },
  format: ['esm', 'cjs'],
  dts: true,
  // Share one copy of plugin state and error classes across entry points.
  splitting: true,
  sourcemap: true,
  clean: true
});
