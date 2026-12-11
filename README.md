# Music Machine // MK-I

Jukebox web estática (lista para **GitHub Pages**) que combina tracks `.mp3` con visualizador Web Audio + FX analógicos y piezas `.html` interactivas animadas en un visor CRT central.

## Autodescubrimiento de música

La máquina descubre canciones automáticamente de **tres formas**:

1. **En local con live-rescan (`npm run dev`)**:
   - Corre `node scripts/dev.mjs` (o `npm run dev`) y abre `http://127.0.0.1:4173`.
   - Suelta archivos `.mp3`, `.wav`, `.ogg`, `.m4a` o `.html` dentro de `tracks/<estilo>/`.
   - Cada vez que cargas o pulsas **↻ Rescan**, `/tracks.json` se regenera al vuelo leyendo subcarpetas como estilos, tags ID3v2 de los MP3 y `<title>` / `<meta name="mm-*">` de los HTML.
   - Si colocas un `.lrc` con el mismo nombre junto al `.mp3`, muestra letras sincronizadas.

2. **Directo en el navegador (botón `📂 Carpeta local` o Drag & Drop)**:
   - Selecciona o arrastra cualquier carpeta de tu ordenador: el navegador autodescubre subcarpetas como estilos y reproduce todo al instante sin subir archivos.

3. **En GitHub Pages (`.github/workflows/pages.yml`)**:
   - Al hacer push a `main`, GitHub Actions ejecuta `node scripts/scan-tracks.mjs` para actualizar `tracks.json` y publicar todo el sitio estático en GitHub Pages.
