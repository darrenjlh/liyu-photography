import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import PdfApp from './pdf2/PdfApp2'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PdfApp />
  </StrictMode>
)
