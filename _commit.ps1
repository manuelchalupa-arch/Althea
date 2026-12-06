# commit verified work (not owner-WIP). Run from repo root.
$files = @(
  'eslint.config.mjs','firebase.json','index.html','public/manifest.webmanifest','public/favicon.svg','vite.config.ts',
  'public/icons/','public/assets/brand/',
  'src/pages/Rutina.tsx','src/pages/Rutina.a11y.test.tsx',
  'functions/package.json','functions/package-lock.json','functions/tsconfig.json','functions/src/','functions/test/',
  'package.json','package-lock.json','.specify/specs/006-proteccion-datos-modalidades/'
)
$files | ForEach-Object { if (Test-Path $_) { git add -- $_ } }
