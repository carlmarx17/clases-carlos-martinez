# Clases Carlos Martínez — Plataforma Educativa

Sitio web profesional migrado desde Google Sites a arquitectura estática moderna, versionada en Git y lista para desplegar en **Cloudflare Pages**.

## Contenido de la plataforma
- **Portada profesional (`/`)**: Presentación ejecutiva, accesos directos, buscador global `⌘K`, servicios de tutoría, perfil académico y formulario de contacto con EmailJS.
- **Universo de Saberes (`/guias-estudio/`)**: Más de 130 guías interactivas de Matemáticas, Física, Química, Biología, Bioquímica y Métodos Numéricos.
- **Mundos Literarios (`/mundos-literarios-excusive/`)**: Macondo, El Principito, Jurassic Park, La Odisea, Sherlock Holmes, Frankenstein y Viaje al Centro de la Tierra.
- **Cursos Disponibles (`/cursos-disponibles/`)**: FutureLab, Cursos Universitarios, High Impact English for Business y NM Teens.
- **Juegos Beta (`/juegos-beta/`)**: La Ilíada (Tiro Parabólico), Calculus Inferno y Macondo Matemático.
- **Zona de Alumnos (`/zona-de-alumnos/`)** y **Simulacro ICFES (`/simulacro-icfes/`)**.
- **Horizonte Científico (`/noticias/`)**.

## Desarrollo local
```bash
npm run dev
# Abre http://localhost:8788
```

## Despliegue en Cloudflare Pages
```bash
npm run deploy
```

En Cloudflare Pages (conectado a este repositorio de GitHub):
- **Framework preset:** None
- **Build command:** *(vacío)*
- **Build output directory:** `public`
