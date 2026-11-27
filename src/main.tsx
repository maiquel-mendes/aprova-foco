import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { installBrowserDevLogs } from './lib/dev-logs.ts';
import './index.css';

installBrowserDevLogs();
createRoot(document.getElementById('root')!).render(<App />);
