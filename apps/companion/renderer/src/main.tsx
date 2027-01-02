import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { Providers } from '@attraccess/ui';
import { t, windowLanguage } from './translate';
import { WizardApp } from './WizardApp';

// The static page is English; the window follows the language of the PC.
document.documentElement.lang = windowLanguage();
document.title = t('setup.windowTitle');

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('Missing #root element');

createRoot(rootEl).render(
  <StrictMode>
    <Providers>
      <WizardApp />
    </Providers>
  </StrictMode>,
);
