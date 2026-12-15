import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// GitHub Pages는 /<저장소>/ 아래에서 서비스하므로 워크플로가 BASE_PATH를 넘긴다. Vercel·로컬은 '/'.
export default defineConfig({ base: process.env.BASE_PATH ?? '/', plugins: [react()] })
