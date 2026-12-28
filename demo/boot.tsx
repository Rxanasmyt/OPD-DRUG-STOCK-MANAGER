import React from 'react';
import ReactDOM from 'react-dom/client';
import App from '../src/App';
import { AppProvider } from '../src/store/AppContext';
import { ErrorBoundary } from '../src/components/ErrorBoundary';
import { Practice } from './Practice';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><ErrorBoundary><AppProvider><App /><Practice /></AppProvider></ErrorBoundary></React.StrictMode>,
);
