# Clases Carlos Martínez — Plataforma Web y Aula de Alumnos

Sitio web y plataforma docente del físico **Carlos Alberto Martínez Sibaja**, desplegada en **Cloudflare Pages** con base de datos **Cloudflare D1** y almacenamiento de archivos **Cloudflare KV** (+ conector opcional con **Google Drive**).

## Secciones del sitio
- **Inicio (`/`)**: Presentación directa, pizarra física interactiva, explorador rápido de guías por materia, acceso al Aula de Alumnos, Mundos Literarios y contacto con EmailJS / WhatsApp.
- **Guías de estudio (`/guias-estudio/`)**: Más de 130 guías y apuntes paso a paso de Matemáticas, Física, Química, Biología, Bioquímica y Métodos Numéricos.
- **Mundos literarios (`/mundos-literarios-excusive/`)**: Lecturas científicas sobre *Cien años de soledad (Macondo)*, *El Principito*, *La Odisea*, *Sherlock Holmes*, *Frankenstein*, *Viaje al centro de la Tierra* y *Jurassic Park*.
- **Aula de Alumnos y Panel Docente (`/zona-de-alumnos/`)**:
  - **Profesor (`admin`)**: Subir notas de clase (PDF/imagen o enlace de Google Drive) para uno o varios alumnos, publicar enlaces de clases grabadas (YouTube / Google Drive), revisar archivos subidos por los estudiantes con retroalimentación escrita y gestionar alumnos, carpetas de Drive y tareas.
  - **Estudiantes**: Ver notas de clase en Drive, ver grabaciones de clase, marcar tareas completadas y subir sus propios talleres/archivos para revisión del profesor.
- **Simuladores (`/juegos-beta/`)** y **Noticias de ciencia (`/noticias/`)**.

## Backend en Cloudflare Pages
- `functions/api/portal.js`: API autenticada conectada a `PORTAL_DB` (D1) y `PORTAL_FILES` (KV).
- `functions/api/files/[key].js`: Descarga y visualización directa de PDFs, imágenes y entregas.
- `scripts/google-drive-bridge.gs`: Script opcional de Google Apps Script para respaldar automáticamente cada archivo subido en carpetas por estudiante dentro de Google Drive.
