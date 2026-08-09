# Shatter

Shatter is a neon top-down space-rock shooter with a central gravity well. The ship flies under inertia while bullets and rocks are pulled around the star at the center of the field.

## Install

```sh
npm ci
```

## Development

```sh
npm run dev
```

Open the local Vite URL in a browser.

## Production Build

```sh
npm run build
```

The static site is written to `dist/` and can be served from any static file server.

## Controls

- Menus: `Up`/`Down` or `W`/`S`, confirm with `Enter` or `Space`, go back with `Esc`
- Fly: rotate with `Left`/`Right` or `A`/`D`, thrust with `Up` or `W`
- Fire: `Space`
- Pause: `Esc` or `P`
- Mute: `M`
- Debug overlay: backtick

The automation API is exposed as `window.__shatter`.
