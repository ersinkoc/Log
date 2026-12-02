import { cpSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'tsup';

// Shared @oxog code is bundled, so the published package has no runtime
// dependencies: the JavaScript inlines @oxog/plugin (the kernel), @oxog/emitter,
// @oxog/pigment and @oxog/types, and the declarations inline the types Log's
// API uses from them.
const OXOG = /^@oxog\//;

// Declarations: tsup's `dts.resolve` cannot inline a package whose own
// declarations are split into chunks (@oxog/pigment's index.d.ts imports
// './index-<hash>.js'): TypeScript treats a relative import inside node_modules
// as an external library import, so the chunk import would be left in our
// output. Copying the @oxog declarations out of node_modules and mapping the
// package names to the copies with `paths` lets rollup-plugin-dts inline them,
// chunks included. `.oxog-dts/` is generated here and ignored by git.
const DTS_COPY = '.oxog-dts';
const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as {
  devDependencies: Record<string, string>;
};
const oxogPackages = Object.keys(manifest.devDependencies).filter((name) => OXOG.test(name));
rmSync(DTS_COPY, { recursive: true, force: true });
const paths: Record<string, string[]> = {};
for (const name of oxogPackages) {
  const pkgDir = join('node_modules', name);
  const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as { types?: string };
  const copyDir = join(DTS_COPY, name);
  cpSync(pkgDir, copyDir, {
    recursive: true,
    // Directories, package.json and declaration files only
    filter: (source) =>
      !source.includes(`${pkgDir}/node_modules`) &&
      (!/\.\w+$/.test(source) || source.endsWith('package.json') || /\.d\.[cm]?ts$/.test(source)),
  });
  paths[name] = [`./${join(copyDir, pkg.types ?? 'index.d.ts')}`];
}

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'plugins/index': 'src/plugins/index.ts',
    'transports/index': 'src/transports/index.ts',
  },
  format: ['esm', 'cjs'],
  dts: { resolve: [OXOG], compilerOptions: { paths } },
  noExternal: [OXOG],
  // Share one copy of plugin state and error classes across entry points.
  splitting: true,
  sourcemap: true,
  clean: true,
});
