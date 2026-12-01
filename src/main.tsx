import { createRoot } from 'react-dom/client';
import App from './App';
import AtlasApp from './AtlasApp';
import './styles.css';

// The world atlas (3400 BCE–2026 CE) is the default; `?view=pilot` opens the reviewed
// North America pilot with its curated snapshots.
const pilot = new URLSearchParams(window.location.search).get('view') === 'pilot';
createRoot(document.getElementById('root')!).render(pilot ? <App /> : <AtlasApp />);
