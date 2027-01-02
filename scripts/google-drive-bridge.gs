/**
 * Puente opcional con Google Drive para Clases Carlos Martínez
 * -------------------------------------------------------------
 * Si quieres que cada PDF/imagen que subas tú o tus estudiantes desde el Aula Virtual
 * se guarde automáticamente también dentro de tu Google Drive organizado por carpetas
 * ("Clases Carlos Martínez / <Estudiante> / Notas de Clase" y "... / Entregas del Estudiante"):
 *
 * 1. Abre https://script.google.com/ con tu cuenta de Google y crea un "Nuevo proyecto".
 * 2. Pega este código reemplazando todo el contenido y guarda.
 * 3. Haz clic en "Implementar" -> "Nueva implementación" -> Tipo: "Aplicación web".
 * 4. En "Ejecutar como": "Yo" | En "Quién tiene acceso": "Cualquier persona".
 * 5. Copia la URL de la aplicación web (termina en /exec) y pégala en el Panel del Profesor -> Pestaña "Google Drive".
 */

function getOrCreateFolder(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function doPost(e) {
  try {
    var payload = JSON.parse(e.postData.contents);
    var root = getOrCreateFolder(DriveApp.getRootFolder(), "Clases Carlos Martínez");
    var studentFolder = getOrCreateFolder(root, payload.studentName || "General");
    var targetFolder = getOrCreateFolder(studentFolder, payload.subfolder || "Archivos");

    var bytes = Utilities.base64Decode(payload.base64);
    var blob = Utilities.newBlob(bytes, payload.mimeType || "application/octet-stream", payload.fileName || "archivo");
    var file = targetFolder.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

    return ContentService
      .createTextOutput(JSON.stringify({ ok: true, url: file.getUrl(), id: file.getId() }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}
