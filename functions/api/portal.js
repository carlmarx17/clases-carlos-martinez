// Cloudflare Pages Function: /api/portal
// Full-stack backend for Carlos Martínez's Teacher Panel & Student Classroom
// Bindings: env.PORTAL_DB (D1), env.PORTAL_FILES (KV)

const TOKEN_SALT = "cm-aula-v1-salt-2026";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

async function sha256Hex(str) {
  const buf = new TextEncoder().encode(str);
  const hash = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function makeToken(role, slug, secret) {
  const sig = await sha256Hex(`${TOKEN_SALT}:${role}:${slug}:${secret}`);
  return `${role}:${slug}:${sig}`;
}

async function getSettingsMap(db) {
  const { results } = await db.prepare("SELECT key, value FROM settings").all();
  const map = {
    admin_user: "admin",
    admin_pass: "profe2025",
    drive_master_folder: "https://drive.google.com/drive/my-drive",
    drive_bridge_url: "",
  };
  for (const r of results || []) {
    map[r.key] = r.value;
  }
  return map;
}

async function verifyAuth(request, db) {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) return null;
  const parts = token.split(":");
  if (parts.length !== 3) return null;
  const [role, slug, sig] = parts;

  if (role === "teacher" && slug === "admin") {
    const settings = await getSettingsMap(db);
    const expected = await sha256Hex(`${TOKEN_SALT}:teacher:admin:${settings.admin_pass}`);
    if (sig === expected) return { role: "teacher", slug: "admin", settings };
    return null;
  }

  if (role === "student") {
    const student = await db
      .prepare("SELECT * FROM students WHERE slug = ?")
      .bind(slug)
      .first();
    if (!student) return null;
    const expected = await sha256Hex(`${TOKEN_SALT}:student:${slug}:${student.password}`);
    if (sig === expected) return { role: "student", slug, student };
  }
  return null;
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function handleFileUpload(file, env, settings, studentName, subfolder) {
  if (!file || typeof file === "string" || !file.size) return null;
  const maxBytes = 24 * 1024 * 1024; // 24 MB KV safe limit
  if (file.size > maxBytes) {
    throw new Error("El archivo supera el límite de 24 MB. Para videos o archivos muy pesados, súbelos directo a Drive y pega el enlace.");
  }

  const buffer = await file.arrayBuffer();
  const safeName = (file.name || "archivo").replace(/[^\w.\- ()áéíóúÁÉÍÓÚñÑ]/g, "_");
  const mime = file.type || "application/octet-stream";
  const key = `f_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

  // 1. Always store in Cloudflare KV so the file works immediately at /api/files/<key>
  if (env.PORTAL_FILES) {
    await env.PORTAL_FILES.put(key, buffer, {
      metadata: {
        name: safeName,
        mime,
        size: file.size,
        uploadedAt: new Date().toISOString(),
      },
    });
  }

  let driveUrl = "";
  // 2. If Google Drive Apps Script bridge is configured, mirror directly into Google Drive!
  if (settings.drive_bridge_url && settings.drive_bridge_url.startsWith("https://script.google.com/")) {
    try {
      const b64 = arrayBufferToBase64(buffer);
      const resp = await fetch(settings.drive_bridge_url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentName,
          subfolder,
          fileName: safeName,
          mimeType: mime,
          base64: b64,
        }),
      });
      if (resp.ok) {
        const resJson = await resp.json();
        if (resJson && resJson.url) {
          driveUrl = resJson.url;
        }
      }
    } catch (_) {
      // Fallback gracefully to KV URL if Drive bridge fails
    }
  }

  return {
    fileKey: key,
    fileName: safeName,
    fileMime: mime,
    fileSize: file.size,
    url: driveUrl || `/api/files/${key}`,
    driveMirrored: Boolean(driveUrl),
  };
}

async function loadTeacherPayload(db) {
  const settings = await getSettingsMap(db);
  const { results: students } = await db
    .prepare("SELECT * FROM students ORDER BY name ASC")
    .all();
  const { results: resources } = await db
    .prepare("SELECT * FROM resources ORDER BY id DESC")
    .all();
  const { results: tasks } = await db
    .prepare("SELECT * FROM tasks ORDER BY id DESC")
    .all();

  return {
    students: students || [],
    resources: resources || [],
    tasks: tasks || [],
    settings: {
      drive_master_folder: settings.drive_master_folder,
      drive_bridge_url: settings.drive_bridge_url,
    },
  };
}

async function loadStudentPayload(db, student) {
  const { results: resources } = await db
    .prepare("SELECT * FROM resources WHERE student_slug = ? ORDER BY id DESC")
    .bind(student.slug)
    .all();
  const { results: tasks } = await db
    .prepare("SELECT * FROM tasks WHERE student_slug = ? ORDER BY id DESC")
    .bind(student.slug)
    .all();

  return {
    student: {
      slug: student.slug,
      name: student.name,
      username: student.username,
      meet_link: student.meet_link,
      drive_folder_url: student.drive_folder_url,
      is_intermediary: student.is_intermediary,
    },
    notes: (resources || []).filter((r) => r.kind === "note"),
    recordings: (resources || []).filter((r) => r.kind === "recording"),
    submissions: (resources || []).filter((r) => r.kind === "submission"),
    tasks: tasks || [],
  };
}

function slugifyName(str) {
  return (str || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const db = env.PORTAL_DB;
  if (!db) return json({ ok: false, error: "Base de datos no disponible." }, 500);

  const auth = await verifyAuth(request, db);
  if (!auth) return json({ ok: false, error: "Sesión expirada o no válida." }, 401);

  if (auth.role === "teacher") {
    const payload = await loadTeacherPayload(db);
    return json({ ok: true, role: "teacher", name: "Carlos Martínez", ...payload });
  } else {
    const payload = await loadStudentPayload(db, auth.student);
    return json({ ok: true, role: "student", ...payload });
  }
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const db = env.PORTAL_DB;
  if (!db) return json({ ok: false, error: "Base de datos no disponible." }, 500);

  const contentType = request.headers.get("content-type") || "";
  let body = {};
  let form = null;

  if (contentType.includes("multipart/form-data")) {
    form = await request.formData();
    for (const [k, v] of form.entries()) {
      if (typeof v === "string") body[k] = v;
    }
  } else {
    try {
      body = await request.json();
    } catch {
      return json({ ok: false, error: "Formato de solicitud inválido." }, 400);
    }
  }

  const action = body.action || "";

  // PUBLIC ACTION: LOGIN
  if (action === "login") {
    const username = (body.username || "").trim().toLowerCase();
    const password = (body.password || "").trim();
    if (!username || !password) {
      return json({ ok: false, error: "Ingresa tu usuario y contraseña." }, 400);
    }

    const settings = await getSettingsMap(db);
    if (username === settings.admin_user.toLowerCase() && password === settings.admin_pass) {
      const token = await makeToken("teacher", "admin", settings.admin_pass);
      const payload = await loadTeacherPayload(db);
      return json({ ok: true, role: "teacher", name: "Carlos Martínez", token, ...payload });
    }

    const student = await db
      .prepare("SELECT * FROM students WHERE LOWER(username) = ? AND password = ?")
      .bind(username, password)
      .first();

    if (!student) {
      return json({ ok: false, error: "Usuario o contraseña incorrectos." }, 401);
    }

    const token = await makeToken("student", student.slug, student.password);
    const payload = await loadStudentPayload(db, student);
    return json({ ok: true, role: "student", token, ...payload });
  }

  // AUTHENTICATED ACTIONS
  const auth = await verifyAuth(request, db);
  if (!auth) {
    return json({ ok: false, error: "No autorizado. Vuelve a iniciar sesión." }, 401);
  }

  try {
    // --- STUDENT ACTIONS ---
    if (action === "upload_submission") {
      const student =
        auth.role === "student"
          ? auth.student
          : await db.prepare("SELECT * FROM students WHERE slug = ?").bind(body.student_slug).first();
      if (!student) return json({ ok: false, error: "Estudiante no encontrado." }, 404);

      const title = (body.title || "").trim();
      const description = (body.description || "").trim();
      let linkUrl = (body.url || "").trim();
      const file = form ? form.get("file") : null;

      if (!title) return json({ ok: false, error: "Escribe un título para tu entrega." }, 400);
      if (!linkUrl && (!file || !file.size)) {
        return json({ ok: false, error: "Adjunta un archivo o pega un enlace de Google Drive." }, 400);
      }

      const settings = await getSettingsMap(db);
      let uploaded = null;
      if (file && file.size > 0) {
        uploaded = await handleFileUpload(file, env, settings, student.name, "Entregas del Estudiante");
        linkUrl = uploaded.url;
      }

      const dateLabel = new Date().toLocaleDateString("es-CO", {
        day: "numeric",
        month: "short",
        timeZone: "America/Bogota",
      });

      await db
        .prepare(
          `INSERT INTO resources (student_slug, kind, title, date_label, description, url, file_key, file_name, file_mime, file_size, status)
           VALUES (?, 'submission', ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review')`
        )
        .bind(
          student.slug,
          title,
          dateLabel,
          description,
          linkUrl,
          uploaded?.fileKey || "",
          uploaded?.fileName || "",
          uploaded?.fileMime || "",
          uploaded?.fileSize || 0
        )
        .run();

      const payload =
        auth.role === "student"
          ? await loadStudentPayload(db, student)
          : await loadTeacherPayload(db);
      return json({ ok: true, driveMirrored: uploaded?.driveMirrored || false, ...payload });
    }

    if (action === "student_toggle_task" && auth.role === "student") {
      const taskId = Number(body.task_id);
      const task = await db
        .prepare("SELECT * FROM tasks WHERE id = ? AND student_slug = ?")
        .bind(taskId, auth.slug)
        .first();
      if (!task) return json({ ok: false, error: "Tarea no encontrada." }, 404);
      const next = task.status === "completed" ? "pending" : "completed";
      await db.prepare("UPDATE tasks SET status = ? WHERE id = ?").bind(next, taskId).run();
      return json({ ok: true, ...(await loadStudentPayload(db, auth.student)) });
    }

    if (action === "student_delete_submission" && auth.role === "student") {
      const id = Number(body.id);
      const row = await db
        .prepare("SELECT * FROM resources WHERE id = ? AND student_slug = ? AND kind = 'submission'")
        .bind(id, auth.slug)
        .first();
      if (!row) return json({ ok: false, error: "Entrega no encontrada." }, 404);
      if (row.file_key && env.PORTAL_FILES) {
        await env.PORTAL_FILES.delete(row.file_key);
      }
      await db.prepare("DELETE FROM resources WHERE id = ?").bind(id).run();
      return json({ ok: true, ...(await loadStudentPayload(db, auth.student)) });
    }

    // --- TEACHER ONLY ACTIONS ---
    if (auth.role !== "teacher") {
      return json({ ok: false, error: "Acción reservada para el profesor." }, 403);
    }

    const settings = auth.settings;

    if (action === "publish_resource") {
      const kind = body.kind === "recording" ? "recording" : "note";
      const rawSlugs = body.student_slugs || body.student_slug || "";
      const slugs = Array.isArray(rawSlugs)
        ? rawSlugs
        : String(rawSlugs)
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);

      if (!slugs.length) {
        return json({ ok: false, error: "Selecciona al menos un estudiante." }, 400);
      }

      const title = (body.title || "").trim();
      if (!title) return json({ ok: false, error: "Escribe el título del material." }, 400);

      const dateLabel =
        (body.date_label || "").trim() ||
        new Date().toLocaleDateString("es-CO", { day: "numeric", month: "long", timeZone: "America/Bogota" });
      const monthLabel =
        (body.month_label || "").trim() ||
        new Date().toLocaleDateString("es-CO", { month: "long", timeZone: "America/Bogota" });
      const description = (body.description || "").trim();
      const duration = (body.duration || "").trim() || (kind === "recording" ? "Ver grabación" : "");
      const resourceTag = (body.resource_tag || "Clase").trim();
      let linkUrl = (body.url || "").trim();
      const file = form ? form.get("file") : null;

      if (!linkUrl && (!file || !file.size)) {
        return json({
          ok: false,
          error:
            kind === "note"
              ? "Sube el archivo PDF/imagen de las notas o pega el enlace de Google Drive."
              : "Pega el enlace de la clase grabada (YouTube, Google Drive o Meet).",
        }, 400);
      }

      // Look up first student name for Drive folder naming
      const firstStudent = await db
        .prepare("SELECT name FROM students WHERE slug = ?")
        .bind(slugs[0])
        .first();
      const folderTarget = slugs.length === 1 && firstStudent ? firstStudent.name : "Clases Grupales";

      let uploaded = null;
      if (file && file.size > 0) {
        uploaded = await handleFileUpload(file, env, settings, folderTarget, "Notas de Clase");
        linkUrl = uploaded.url;
      }

      for (const slug of slugs) {
        await db
          .prepare(
            `INSERT INTO resources (student_slug, kind, title, date_label, month_label, description, url, file_key, file_name, file_mime, file_size, duration, resource_tag, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published')`
          )
          .bind(
            slug,
            kind,
            title,
            dateLabel,
            monthLabel,
            description,
            linkUrl,
            uploaded?.fileKey || "",
            uploaded?.fileName || "",
            uploaded?.fileMime || "",
            uploaded?.fileSize || 0,
            duration,
            resourceTag
          )
          .run();
      }

      return json({
        ok: true,
        driveMirrored: uploaded?.driveMirrored || false,
        ...(await loadTeacherPayload(db)),
      });
    }

    if (action === "delete_resource") {
      const id = Number(body.id);
      const row = await db.prepare("SELECT * FROM resources WHERE id = ?").bind(id).first();
      if (row && row.file_key && env.PORTAL_FILES) {
        // Only delete KV blob if no other student shares the same file_key
        const others = await db
          .prepare("SELECT COUNT(*) AS c FROM resources WHERE file_key = ? AND id != ?")
          .bind(row.file_key, id)
          .first();
        if (!others || others.c === 0) {
          await env.PORTAL_FILES.delete(row.file_key);
        }
      }
      await db.prepare("DELETE FROM resources WHERE id = ?").bind(id).run();
      return json({ ok: true, ...(await loadTeacherPayload(db)) });
    }

    if (action === "review_submission") {
      const id = Number(body.id);
      const comment = (body.teacher_comment || "").trim();
      const status = body.status || "reviewed";
      await db
        .prepare("UPDATE resources SET status = ?, teacher_comment = ? WHERE id = ? AND kind = 'submission'")
        .bind(status, comment, id)
        .run();
      return json({ ok: true, ...(await loadTeacherPayload(db)) });
    }

    if (action === "add_task") {
      const slug = (body.student_slug || "").trim();
      const title = (body.title || "").trim();
      const dueDate = (body.due_date || "Próxima clase").trim();
      if (!slug || !title) return json({ ok: false, error: "Indica el estudiante y la tarea." }, 400);
      await db
        .prepare("INSERT INTO tasks (student_slug, title, due_date, status) VALUES (?, ?, ?, 'pending')")
        .bind(slug, title, dueDate)
        .run();
      return json({ ok: true, ...(await loadTeacherPayload(db)) });
    }

    if (action === "toggle_task") {
      const id = Number(body.id);
      const task = await db.prepare("SELECT * FROM tasks WHERE id = ?").bind(id).first();
      if (task) {
        const next = task.status === "completed" ? "pending" : "completed";
        await db.prepare("UPDATE tasks SET status = ? WHERE id = ?").bind(next, id).run();
      }
      return json({ ok: true, ...(await loadTeacherPayload(db)) });
    }

    if (action === "delete_task") {
      await db.prepare("DELETE FROM tasks WHERE id = ?").bind(Number(body.id)).run();
      return json({ ok: true, ...(await loadTeacherPayload(db)) });
    }

    if (action === "save_student") {
      const name = (body.name || "").trim();
      const username = (body.username || "").trim().toLowerCase();
      const password = (body.password || "").trim();
      const meetLink = (body.meet_link || "https://meet.google.com/").trim();
      const driveFolderUrl = (body.drive_folder_url || "").trim();
      const isIntermediary = body.is_intermediary ? 1 : 0;
      const slug = (body.slug || "").trim() || slugifyName(name || username);

      if (!name || !username || !password || !slug) {
        return json({ ok: false, error: "Completa nombre, usuario y contraseña del estudiante." }, 400);
      }

      await db
        .prepare(
          `INSERT INTO students (slug, name, username, password, meet_link, drive_folder_url, is_intermediary)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(slug) DO UPDATE SET
             name = excluded.name,
             username = excluded.username,
             password = excluded.password,
             meet_link = excluded.meet_link,
             drive_folder_url = excluded.drive_folder_url,
             is_intermediary = excluded.is_intermediary`
        )
        .bind(slug, name, username, password, meetLink, driveFolderUrl, isIntermediary)
        .run();

      return json({ ok: true, ...(await loadTeacherPayload(db)) });
    }

    if (action === "delete_student") {
      const slug = (body.slug || "").trim();
      await db.prepare("DELETE FROM students WHERE slug = ?").bind(slug).run();
      await db.prepare("DELETE FROM resources WHERE student_slug = ?").bind(slug).run();
      await db.prepare("DELETE FROM tasks WHERE student_slug = ?").bind(slug).run();
      return json({ ok: true, ...(await loadTeacherPayload(db)) });
    }

    if (action === "save_settings") {
      if (typeof body.drive_master_folder === "string") {
        await db
          .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('drive_master_folder', ?)")
          .bind(body.drive_master_folder.trim())
          .run();
      }
      if (typeof body.drive_bridge_url === "string") {
        await db
          .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('drive_bridge_url', ?)")
          .bind(body.drive_bridge_url.trim())
          .run();
      }
      let newToken = undefined;
      if (body.new_admin_pass && body.new_admin_pass.trim().length >= 6) {
        const np = body.new_admin_pass.trim();
        await db
          .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('admin_pass', ?)")
          .bind(np)
          .run();
        newToken = await makeToken("teacher", "admin", np);
      }
      return json({ ok: true, newToken, ...(await loadTeacherPayload(db)) });
    }

    return json({ ok: false, error: `Acción desconocida: ${action}` }, 400);
  } catch (err) {
    return json({ ok: false, error: err.message || "Error procesando la solicitud." }, 500);
  }
}
