import '@fontsource-variable/inter';
import './styles/base.css';
import './styles/layout.css';
import './styles/ui.css';
import './styles/pages.css';
// Must run before the router reads the address.
import './data/invitation-link';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router/dom';
import { registerSW } from 'virtual:pwa-register';

import { router } from './app';
import { applyTheme } from './data/settings';
import { toast } from './ui/toast';

applyTheme();

const update = registerSW({
  onNeedRefresh: () =>
    toast('A new version is ready.', { label: 'Reload', run: () => void update(true) }, true),
});

const root = document.getElementById('root');
if (root === null) throw new Error('The page has no root element');
createRoot(root).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
