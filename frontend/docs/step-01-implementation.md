# Frontend Step 1 — Application Shell

## Implemented

- Reused the existing React 19, React Router 8, HeroUI v3, Tailwind v4, and semantic CSS foundation without reinstalling packages or replacing design tokens.
- Added one dark top bar with a soft shadow and slightly darker sidebar with a near-flat primary-hue gradient.
- Added the three agreed primary routes: Requests, Purchase Orders, and Processing Issues.
- Added placeholder routes for Request Review (immersive, no sidebar), Purchase Order Detail, and unknown routes.
- Added keyboard-accessible navigation, an Escape-dismissable mobile sidebar, a skip link, and reduced-motion handling.
- Added small, honest placeholder states instead of fake business rows, fake Gmail connection status, export buttons, or user profiles.
- Preserved API, i18n, Query, and utility infrastructure.

## Files and conventions

- `src/ui/layout/`: shell, sidebar, topbar, navigation, page layout, and temporary placeholder.
- `src/ui/features/`: route-specific placeholder pages to be replaced by features during later steps.
- `src/ui/styles/components.css`: scoped shell rules; `semantics.css` was not changed.
- `public/locales/en/common.json`: new translation strings; original `home` strings retained.
- `src/ui/app-routes.tsx`: nested standard and immersive layouts; the obsolete starter HomePage was removed.

## Development

From `frontend/` on Windows with Node >=24.21 and <25, and pnpm installed:

```powershell
pnpm install --frozen-lockfile
pnpm dev
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test:run
pnpm build
```

Vite uses `env/` for environment files. The backend URL will be aligned and validated in Step 2. There are **no backend requests or OAuth interactions in Step 1**.

## Important limits

The Requests, Purchase Orders, Processing Issues, Request Review, and Order Detail pages are navigation/layout placeholders. They are **not** backend-integrated feature screens. Gmail status is intentionally not shown until the real connection-state endpoint is connected. The user account avatar from the visual mockups is intentionally omitted because the POC has no login.
