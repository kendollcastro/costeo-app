# Publicar SiwaFood

Guía para dejar la app en línea con hosting estático. No se publican valores reales
en este documento: las claves se configuran en el panel del hosting y nunca se suben
al repo.

## Requisitos

- Node 20 LTS (o superior; el proyecto usa Vite 7, que requiere Node 20.19+ / 22.12+).
  Fijá la versión en Cloudflare Pages con la variable de entorno `NODE_VERSION=20`.
- Repositorio conectado (GitHub) o build local y subir `dist/`.

## Variables de entorno (las dos obligatorias)

`VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` (solo la key pública `anon`). Si falta
alguna, la app muestra "Falta configurar la app" y no arranca. No van en el repo ni
en `docs/`; se cargan en el panel del hosting.

## Cloudflare Pages

1. Crear un proyecto: **Workers & Pages → Create → Pages → Connect to Git**.
2. Elegir el repositorio y la rama de producción.
3. Build settings:
   - **Framework preset:** None (o Vite).
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
   - **Root directory:** la raíz del repo.
4. Environment variables (Production y Preview):
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `NODE_VERSION` = `20`
5. Deploy. La SPA usa `public/_redirects` (`/* /index.html 200`), que Cloudflare Pages
   respeta automáticamente; `public/_headers` aplica los encabezados de seguridad y
   caché.

## Vercel (alternativa)

- Framework preset: **Vite**; **Build command** `npm run build`; **Output** `dist`.
- Variables de entorno `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`.
- `vercel.json` ya define el rewrite a `/index.html` (sin afectar `/assets`) y los
  encabezados de seguridad y caché.

## URLs a agregar en Supabase Auth

En **Authentication → URL Configuration**:

- **Site URL:** la URL de producción (por ejemplo, `https://<tu-dominio>`).
- **Redirect URLs:** agregar
  - `https://<tu-dominio>/nueva-contrasena`
  - `https://<dominio-de-preview>/nueva-contrasena` (si usás previews)
  - `http://localhost:5173/nueva-contrasena` (desarrollo)

El enlace de recuperación usa el `redirectTo` que arma la app con
`window.location.origin` + `/nueva-contrasena`; si la URL no está permitida en
Supabase, el enlace de correo no vuelve a la app.

## Seguridad

- `vercel.json` y `public/_headers` fijan: `X-Frame-Options: DENY`,
  `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin` y
  `X-Robots-Tag: noindex, nofollow` (no queremos indexar la app).
- `index.html` sin caché; `/assets/*` con caché larga e inmutable (los archivos
  llevan hash en el nombre).
- No hay service worker a propósito: si se publica una versión nueva, la app recarga
  una sola vez y, si sigue fallando, muestra "Hay una versión nueva" con Recargar.

## PWA (celular e iPad)

- `public/manifest.webmanifest` (nombre SiwaFood, `display: standalone`, íconos
  192/512), `apple-touch-icon` y `theme-color` están en `index.html`.
- Sin service worker: no hay modo offline; es solo "agregar a inicio".
