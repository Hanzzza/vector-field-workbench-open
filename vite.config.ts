import { defineConfig } from 'vitest/config'

export default defineConfig({
  base: './',
  worker: { format: 'es' },
  build: {
    // MathLive distributes one prebundled editor. Enforce separate budgets below.
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/three/')) return 'three'
          if (id.includes('/node_modules/mathlive/')) return 'mathlive'
          if (id.includes('/node_modules/@codemirror/')) return 'codemirror'
        },
      },
    },
  },
  plugins: [
    {
      name: 'enforce-chunk-budgets',
      generateBundle(_, bundle) {
        for (const chunk of Object.values(bundle)) {
          if (chunk.type !== 'chunk') continue
          const limit = chunk.name === 'mathlive' ? 900_000 : chunk.name === 'three' ? 650_000 : 500_000
          if (Buffer.byteLength(chunk.code) > limit)
            this.error(chunk.fileName + ' exceeds ' + limit + ' bytes')
        }
      },
    },
  ],
  test: { include: ['tests/unit/**/*.test.ts'] },
})
