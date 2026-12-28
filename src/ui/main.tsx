import '@fontsource-variable/sofia-sans/index.css'
import '@fontsource-variable/sofia-sans-condensed/index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app.tsx'
import './styles.css'

const root = document.getElementById('root')
if (root) createRoot(root).render(<StrictMode><App /></StrictMode>)
