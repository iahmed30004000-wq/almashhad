import '@fontsource/ibm-plex-sans-arabic/arabic-400.css';
import '@fontsource/ibm-plex-sans-arabic/latin-400.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-600.css';
import '@fontsource/ibm-plex-sans-arabic/latin-600.css';
import '@fontsource-variable/changa/wght.css';
import './styles/base.css';
import './styles/ui.css';
import { App, showFallback } from './app';
import { buildWorld } from './data/model';
import { AudioEngine, audioConfigFrom } from './audio/engine';

const root = document.getElementById('app') as HTMLElement;
const canvas = document.getElementById('scene') as HTMLCanvasElement;
const capture = new URLSearchParams(location.search).has('capture');

function hasWebgl(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!c.getContext('webgl2');
  } catch {
    return false;
  }
}

const fallback = () => showFallback(root, buildWorld().products.map((p) => ({ name: p.name, count: p.count })));

if (!hasWebgl()) {
  fallback();
} else {
  try {
    const app = new App(root, canvas, { capture });
    (window as unknown as { __app: App }).__app = app;
    if (!capture) app.start();
    // للتصوير الآلي: تركيب الصوت خارج الوقت الحقيقي (OfflineAudioContext)
    else (window as unknown as { __audioKit: unknown }).__audioKit = { AudioEngine, audioConfigFrom };
  } catch (err) {
    console.error(err);
    root.replaceChildren();
    fallback();
  }
}
