import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { bumpFontEpoch } from './scene/cardTexture';
import './index.css';

async function boot() {
  try {
    await document.fonts.load('700 32px "Noto Sans KR"');
    await document.fonts.ready;
  } catch {
    // System Korean fonts still render if the webfont is unavailable.
  }
  bumpFontEpoch();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void boot();
