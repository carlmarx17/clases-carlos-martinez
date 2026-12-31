#!/usr/bin/env python3
"""
Migrates all published Google Sites pages from Google Takeout into a clean,
fast, static site ready for Git, GitHub, and Cloudflare Pages.
"""

import html
import json
import os
import re
import shutil
import unicodedata
import urllib.parse
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path

TAKEOUT_PUBLISHED = Path.home() / "Downloads/Takeout/Drive/Sitio web/Profe Carlos Martinez/PUBLISHED"
PROJECT_ROOT = Path("/Users/carlosalbertomartinez/.gemini/antigravity/scratch/clases-carlos-martinez")
OUT_DIR = PROJECT_ROOT / "public"
SITE_ORIGIN = "https://www.clasescarlosmartinez.site"


def slugify(text: str) -> str:
    s = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    s = re.sub(r"[^a-zA-Z0-9]+", "-", s).strip("-").lower()
    return s


class NavParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.in_nav = 0
        self.navs = []
        self.cur_nav = None
        self.in_a = False
        self.a_href = None
        self.a_text = []
        self.li_has_a = []

    def handle_starttag(self, tag, attrs):
        d = dict(attrs)
        if tag == "nav":
            self.in_nav += 1
            if self.in_nav == 1:
                self.cur_nav = []
        if self.in_nav:
            if tag == "li":
                self.li_has_a.append(None)
            elif tag == "a" and "href" in d and self.li_has_a:
                self.in_a = True
                self.a_href = urllib.parse.unquote(d["href"])
                self.a_text = []

    def handle_data(self, data):
        if self.in_a:
            self.a_text.append(data)

    def handle_endtag(self, tag):
        if self.in_nav:
            if tag == "a" and self.in_a:
                self.in_a = False
                label = " ".join("".join(self.a_text).split())
                if self.a_href.endswith(".html") and label:
                    slug = slugify(label)
                    parent_slugs = [x for x in self.li_has_a[:-1] if x]
                    path = "/" + "/".join(parent_slugs + [slug])
                    self.li_has_a[-1] = slug
                    self.cur_nav.append(
                        {
                            "file": self.a_href,
                            "label": label,
                            "path": path,
                            "depth": len(parent_slugs),
                        }
                    )
            elif tag == "li" and self.li_has_a:
                self.li_has_a.pop()
            elif tag == "nav":
                self.in_nav -= 1
                if self.in_nav == 0:
                    self.navs.append(self.cur_nav)
                    self.cur_nav = None


def parse_nav_tree(principal_path: Path):
    txt = principal_path.read_text(encoding="utf-8", errors="replace")
    parser = NavParser()
    parser.feed(txt)
    best = max(parser.navs, key=len)
    file_map = {}
    for item in best:
        fn = item["file"]
        if fn not in file_map:
            file_map[fn] = item
    return file_map


# Map Google Sites nav filenames that differ slightly from Takeout's sanitized disk filenames
FILENAME_ALIASES = {
    "Enlaces Quimicos .html": "Enlaces Quimicos_.html",
    "Ecuacion Diferencial de Bernoulli.html": "Ecuacion Diferencial de Bernoulli(1).html",
    "Vaije al centro de la tierra .html": "Vaije al centro de la tierra_.html",
}

# Explicit routes for valid published pages not listed in the Google Sites top nav
EXTRA_ROUTES = {
    "Cursos disponibles.html": ("/cursos-disponibles", "Cursos Disponibles", "Cursos"),
    "Course English for Business.html": (
        "/cursos-disponibles/course-english-for-business",
        "High Impact English for Business",
        "Cursos",
    ),
    "Methodology.html": (
        "/cursos-disponibles/course-english-for-business/methodology",
        "Metodología — English for Business",
        "Cursos",
    ),
    "Register.html": (
        "/cursos-disponibles/course-english-for-business/register",
        "Registro — English for Business",
        "Cursos",
    ),
    "Schedule.html": (
        "/cursos-disponibles/course-english-for-business/schedule",
        "Horarios y Syllabus — English for Business",
        "Cursos",
    ),
    "Student Dashboard.html": (
        "/cursos-disponibles/course-english-for-business/student-dashboard",
        "Student Dashboard — English for Business",
        "Cursos",
    ),
    "English for Kids.html": (
        "/cursos-disponibles/english-for-kids",
        "NM Teens — English for Kids & Teens",
        "Cursos",
    ),
    "Curso Ciencia para Nios.html": (
        "/cursos-disponibles/curso-ciencia-para-ninos",
        "FutureLab — Bootcamp de Ciencias",
        "Cursos",
    ),
    "Curso para Universitarios.html": (
        "/cursos-disponibles/curso-para-universitarios",
        "Curso Universitario — Diferenciación Numérica",
        "Cursos",
    ),
    "Simulacro ICFES.html": ("/simulacro-icfes", "Simulacro ICFES de Matemáticas", "Zona de Alumnos"),
    "BETA Game.html": (
        "/juegos-beta/la-iliada-tiro-parabolico",
        "La Ilíada: Tiro Parabólico y Geometría Analítica",
        "Juegos Beta",
    ),
    "BETA GAMING 2.html": (
        "/juegos-beta/calculus-inferno",
        "Calculus Inferno — La Divina Comedia",
        "Juegos Beta",
    ),
    "asda.html": (
        "/juegos-beta/macondo-infierno-matematico",
        "100 Años de Soledad: Infierno Matemático",
        "Juegos Beta",
    ),
    "Astronomia Homerica.html": (
        "/mundos-literarios-excusive/odisea/astronomia-homerica",
        "Astronomía Homérica: El Cielo de la Ilíada",
        "Mundos Literarios",
    ),
    "Alicia Arenas.html": ("/zona-de-alumnos/alicia-arenas", "Aula Virtual: Alicia Arenas", "Zona de Alumnos"),
    "Notas Gabriela.html": ("/zona-de-alumnos/notas-gabriela", "Chemical Nomenclature — Master Guide", "Zona de Alumnos"),
    "Tinna.html": ("/zona-de-alumnos/tinna", "Lab Report: Conservation of Mass", "Zona de Alumnos"),
    "Neurociencia del Soma_1.html": (
        "/guias-estudio/fisica-universitaria/mecanica/neurociencia-del-soma",
        "Sistemas de Referencia — Masterclass Física",
        "Guías de Estudio",
    ),
    "Guias de estudio.html": ("/guias-de-estudio", "Universo de Saberes — Biblioteca", "Guías de Estudio"),
}

RELATIVE_HTML_REWRITES = {
    "index.html": "/",
    "guias-estudio.html": "/guias-estudio/",
    "guias-de-estudio.html": "/guias-estudio/",
    "guias.html": "/guias-estudio/",
    "matematicas-secundaria.html": "/guias-estudio/matematicas-segundaria/",
    "fisica.html": "/guias-estudio/fisica-segundaria/",
    "quimica_organica.html": "/guias-estudio/quimica-segundaria/quimca-organica/",
    "cuerpo-humano.html": "/guias-estudio/biologia-segundaria/cuerpo-humano/",
    "celula.html": "/guias-estudio/biologia-segundaria/teoria-celular/",
    "ecologia.html": "/guias-estudio/biologia-segundaria/ecologia/",
    "ecosistemas.html": "/guias-estudio/biologia-segundaria/ecologia/ecosistemas-y-biomas/",
    "genetica.html": "/guias-estudio/biologia-segundaria/genetica/",
    "edo-lineales.html": "/guias-estudio/matematicas-universitarias/ecuaciones-diferenciales/edo-lineales/",
    "edo-primer-orden.html": "/guias-estudio/matematicas-universitarias/ecuaciones-diferenciales/edo-primer-orden/",
    "sistemas-edo.html": "/guias-estudio/matematicas-universitarias/ecuaciones-diferenciales/sistemas-de-edo/",
    "transformada-laplace.html": "/guias-estudio/matematicas-universitarias/ecuaciones-diferenciales/transformada-de-laplace/",
}


def infer_category(route: str) -> str:
    if route in ("/", "/principal"):
        return "Inicio"
    if route.startswith("/mundos-literarios"):
        return "Mundos Literarios"
    if route.startswith("/cursos-disponibles"):
        return "Cursos"
    if route.startswith("/zona-de-alumnos") or route.startswith("/simulacro-icfes"):
        return "Zona de Alumnos"
    if route.startswith("/noticias"):
        return "Noticias"
    if route.startswith("/juegos-beta"):
        return "Juegos Beta"
    if route.startswith("/guias-estudio/fisica"):
        return "Física"
    if route.startswith("/guias-estudio/matematicas"):
        return "Matemáticas"
    if route.startswith("/guias-estudio/quimica"):
        return "Química"
    if route.startswith("/guias-estudio/bioquimica"):
        return "Bioquímica"
    if route.startswith("/guias-estudio/biologia"):
        return "Biología"
    if route.startswith("/guias-estudio/metodos-numericos"):
        return "Métodos Numéricos"
    return "Guías de Estudio"


def clean_html(code: str, route: str, label: str, category: str) -> str:
    # 1. Remove dead/hijacked polyfill.io scripts
    code = re.sub(
        r'<script[^>]*src=["\']https?://(?:cdn\.)?polyfill\.io[^"\']*["\'][^>]*>\s*</script>',
        "",
        code,
        flags=re.IGNORECASE,
    )

    # 2. Rewrite absolute clasescarlosmartinez.site URLs to root-relative paths
    # Keep mailto: untouched (mailto:...@clasescarlosmartinez.site has no https://)
    code = re.sub(
        r'https?://(?:www\.)?clasescarlosmartinez\.site(/[^"\'\s<>`)]*)',
        r"\1",
        code,
    )
    code = re.sub(
        r'(["\'])https?://(?:www\.)?clasescarlosmartinez\.site(["\'])',
        r"\1/\2",
        code,
    )

    # 3. Rewrite legacy sites.google.com/view/carlosmartinezprofesor URLs
    def repl_gsites(m):
        subpath = m.group(1) or "/"
        subpath = subpath.split("?")[0]
        subpath = subpath.replace("/guias-de-estudio/", "/guias-estudio/")
        if subpath == "/guias-de-estudio":
            subpath = "/guias-estudio"
        if not subpath.startswith("/"):
            subpath = "/" + subpath
        return subpath

    code = re.sub(
        r'https?://sites\.google\.com/view/carlosmartinezprofesor(/[^"\'\s<>`)]*)?',
        repl_gsites,
        code,
    )

    # 4. Rewrite known legacy relative .html links in href="..."
    for old_rel, new_path in RELATIVE_HTML_REWRITES.items():
        code = re.sub(
            rf'(href=["\']){re.escape(old_rel)}(["\'])',
            rf"\1{new_path}\2",
            code,
        )

    # 5. Remove ?authuser=0 from internal links
    code = code.replace("?authuser=0", "")

    # 6. Inject favicon + global site shell CSS/JS
    shell_head = (
        '\n  <link rel="icon" type="image/svg+xml" href="/assets/favicon.svg">'
        '\n  <link rel="stylesheet" href="/assets/site-shell.css">'
        f'\n  <meta name="site-route" content="{html.escape(route, quote=True)}">'
        f'\n  <meta name="site-category" content="{html.escape(category, quote=True)}">'
        f'\n  <meta name="site-label" content="{html.escape(label, quote=True)}">\n'
    )
    shell_script = '\n  <script defer src="/assets/site-shell.js"></script>\n'

    if "</head>" in code:
        code = code.replace("</head>", shell_head + "</head>", 1)
    elif "<body" in code:
        code = re.sub(r"(<body[^>]*>)", shell_head + r"\1", code, count=1)
    else:
        code = shell_head + code

    if "</body>" in code:
        code = code.replace("</body>", shell_script + "</body>", 1)
    else:
        code = code + shell_script

    return code


def main():
    if OUT_DIR.exists():
        shutil.rmtree(OUT_DIR)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "assets").mkdir(parents=True, exist_ok=True)

    nav_map = parse_nav_tree(TAKEOUT_PUBLISHED / "Principal.html")

    # Build complete mapping: disk filename -> {route, label, category}
    pages = {}
    for nav_fn, info in nav_map.items():
        disk_fn = FILENAME_ALIASES.get(nav_fn, nav_fn)
        if not (TAKEOUT_PUBLISHED / disk_fn).exists():
            print(f"WARN: nav file missing on disk: {nav_fn} (tried {disk_fn})")
            continue
        route = info["path"]
        pages[disk_fn] = {
            "route": route,
            "label": info["label"],
            "category": infer_category(route),
        }

    for disk_fn, (route, label, category) in EXTRA_ROUTES.items():
        if (TAKEOUT_PUBLISHED / disk_fn).exists() and disk_fn not in pages:
            pages[disk_fn] = {
                "route": route,
                "label": label,
                "category": category,
            }

    search_index = []
    migrated = 0
    skipped_empty = []

    for disk_fn, meta in sorted(pages.items(), key=lambda kv: kv[1]["route"]):
        src = TAKEOUT_PUBLISHED / disk_fn
        raw = src.read_text(encoding="utf-8", errors="replace")
        dcs = re.findall(r'data-code="([^"]+)"', raw)
        if not dcs:
            skipped_empty.append((disk_fn, meta["route"]))
            continue

        code = html.unescape(dcs[0])
        title_m = re.search(r"<title>(.*?)</title>", code, re.S | re.I)
        page_title = re.sub(r"\s+", " ", title_m.group(1)).strip() if title_m else meta["label"]

        route = meta["route"]
        # Principal.html becomes both / (we will upgrade / separately) and /principal/legacy backup
        if route == "/principal":
            # Save original principal as reference, will replace /index.html with upgraded landing page
            out_file = OUT_DIR / "principal" / "index.html"
        else:
            out_file = OUT_DIR / route.lstrip("/") / "index.html"

        out_file.parent.mkdir(parents=True, exist_ok=True)
        cleaned = clean_html(code, route, meta["label"], meta["category"])
        out_file.write_text(cleaned, encoding="utf-8")
        migrated += 1

        # Add to search index (exclude private student pages from public search)
        is_private_student = route.startswith("/zona-de-alumnos/") or route.endswith("/tina")
        if not is_private_student and route != "/principal":
            search_index.append(
                {
                    "title": page_title,
                    "label": meta["label"],
                    "category": meta["category"],
                    "path": route + "/",
                }
            )

    # Add Juegos Beta hub + Home to search index
    search_index.insert(
        0,
        {
            "title": "Carlos Martínez — Tutorías de Ciencias y Mundos Literarios",
            "label": "Inicio",
            "category": "Inicio",
            "path": "/",
        },
    )
    search_index.append(
        {
            "title": "Juegos Beta Interactivos — Física y Cálculo",
            "label": "Juegos Beta",
            "category": "Juegos Beta",
            "path": "/juegos-beta/",
        }
    )

    (OUT_DIR / "assets" / "search-index.json").write_text(
        json.dumps(search_index, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    # Generate sitemap.xml
    now = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    sitemap_urls = [
        f"  <url><loc>{SITE_ORIGIN}{item['path']}</loc><lastmod>{now}</lastmod></url>"
        for item in search_index
    ]
    sitemap = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "\n".join(sitemap_urls)
        + "\n</urlset>\n"
    )
    (OUT_DIR / "sitemap.xml").write_text(sitemap, encoding="utf-8")

    # Generate robots.txt
    robots = f"User-agent: *\nAllow: /\nDisallow: /zona-de-alumnos/\nSitemap: {SITE_ORIGIN}/sitemap.xml\n"
    (OUT_DIR / "robots.txt").write_text(robots, encoding="utf-8")

    # Generate Cloudflare Pages _redirects
    redirects = """# Clean redirects & legacy Google Sites URLs
/principal / 301
/principal/ / 301
/mundos-literarios /mundos-literarios-excusive/ 301
/mundos-literarios/ /mundos-literarios-excusive/ 301
/guias /guias-estudio/ 301
/cursos /cursos-disponibles/ 301
/alumnos /zona-de-alumnos/ 301
/juegos /juegos-beta/ 301
/guias-estudio/fisica-secundaria/* /guias-estudio/fisica-segundaria/:splat 301
/guias-estudio/quimica-secundaria/* /guias-estudio/quimica-segundaria/:splat 301
/guias-estudio/matematicas-secundaria/* /guias-estudio/matematicas-segundaria/:splat 301
/guias-estudio/biologia-secundaria/* /guias-estudio/biologia-segundaria/:splat 301
/guias-estudio/metodos-numericos/metodo-newton-rapson /guias-estudio/metodos-numericos/metodo-de-newton-raphson/ 301
/guias-estudio/quimica-segundaria/ejersicios-resueltos /guias-estudio/quimica-segundaria/soluciones/ejersicios-resueltos/ 301
/guias-estudio/fisica-segundaria/mecanica/ejersiios-resuletos /guias-estudio/fisica-segundaria/mecanica/leyes-de-newton/ejersiios-resuletos/ 301
"""
    (OUT_DIR / "_redirects").write_text(redirects, encoding="utf-8")

    # Generate Cloudflare Pages _headers
    headers = """/*
  X-Frame-Options: SAMEORIGIN
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin

/assets/*
  Cache-Control: public, max-age=86400
"""
    (OUT_DIR / "_headers").write_text(headers, encoding="utf-8")

    print(f"SUCCESS: Migrated {migrated} pages into {OUT_DIR}")
    print(f"Search index entries: {len(search_index)}")
    print(f"Skipped empty pages ({len(skipped_empty)}): {skipped_empty}")


if __name__ == "__main__":
    main()
