import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app';
import { createBrowserEnvironment, prepareApp } from './app/boot-app';
import { createRootErrorHandlers } from './app/root-error-handlers';
import { logError } from './services/log-error';
import './styles/index.css';
const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Failed to find the root element');
}
// Startup (storage read, backup, redirect of an empty hash) finishes before the first render.
const { boot, deps } = prepareApp(createBrowserEnvironment());
createRoot(rootElement, createRootErrorHandlers(logError)).render(
  <StrictMode>
    <App boot={boot} deps={deps} />
  </StrictMode>
);
