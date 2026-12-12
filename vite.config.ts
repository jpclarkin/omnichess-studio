import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    // A few suites are CPU-heavy (2,000 random placements per mate, a legal replay of the whole puzzle bank).
    // They finish in seconds alone but timed out at the 5 s default when the machine was busy. A longer
    // limit only affects a hung test, which is still caught.
    testTimeout: 30_000,
  },
})
