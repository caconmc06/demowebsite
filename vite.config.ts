import { cpSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'copy-monaco-editor-assets',
      apply: 'build',
      closeBundle() {
        const destination = resolve(process.cwd(), 'dist/monaco-editor')
        mkdirSync(destination, { recursive: true })
        cpSync(
          resolve(process.cwd(), 'node_modules/monaco-editor/min/vs'),
          resolve(destination, 'vs'),
          { recursive: true },
        )
      },
    },
  ],
  base: './',
})
