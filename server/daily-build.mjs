// Produce a single source file for the Supabase dashboard, separate from the Pages package.
import { build } from 'vite'
import pkg from '../package.json' with { type: 'json' }

await build({
  configFile: false,
  publicDir: false,
  build: {
    target: 'esnext',
    outDir: '.cache/daily',
    minify: false,
    lib: { entry: 'server/daily.ts', formats: ['es'], fileName: () => 'index.ts' },
    rolldownOptions: {
      external: ['pg'],
      output: { paths: { pg: 'npm:pg@' + pkg.dependencies.pg } },
    },
  },
})
