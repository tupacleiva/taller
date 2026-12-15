# Taller · Gestión

App web para el celular del mecánico: presupuestos, órdenes de trabajo, historial por patente, cobros y recordatorios de mantención. Los datos quedan en una Google Sheet del taller.

Sin conectar a Sheets ya funciona en **modo local** (datos en el celular). Al conectarla, ofrece subir lo que ya esté cargado.

## 1. Planilla + Apps Script (una vez, con la cuenta Google del mecánico)

1. Crear una Google Sheet nueva, por ejemplo "Taller - Datos".
2. **Extensiones → Apps Script**. Borrar lo que haya y pegar `Code.gs`.
3. Cambiar `const PIN = 'CAMBIA-ESTE-PIN';` por un PIN propio.
4. Elegir la función `setup` arriba y presionar **Ejecutar** (pide autorizar: *Configuración avanzada → Ir a … (no seguro) → Permitir*). Crea las pestañas Clientes, Vehiculos, Ordenes, Pagos, Fotos y Config, y la carpeta **Taller - Fotos** en Drive.
5. **Implementar → Nueva implementación → tipo Aplicación web**
   - Ejecutar como: **Yo**
   - Quién tiene acceso: **Cualquier usuario**
6. Copiar la URL que termina en `/exec`.

> Si después modificas `Code.gs`: **Implementar → Administrar implementaciones → ✏️ → Versión: Nueva versión**. Así se mantiene la misma URL.

## 2. GitHub Pages

La versión web se publica sola desde la rama `main` en `https://tupacleiva.github.io/taller/`. Para subir cambios:

```bash
git add -A && git commit -m "Describe el cambio" && git push
```

Tarda 1–2 minutos en verse. El instructivo para el mecánico es `Instructivo-Taller.pdf` (se genera desde `docs/instructivo.html`, imprimiéndolo a PDF en Chrome).

## 3. En el celular

1. Abrir el link → **Ajustes** → pegar URL `/exec` y PIN → **Conectar**.
2. Completar los datos del taller: nombre, teléfono, margen de repuestos y valor hora.
3. En Chrome: menú ⋮ → **Instalar app**. Queda con ícono propio y abre aunque no haya señal.

## 4. App Android (APK)

El APK (`Taller-1.1.apk`, en [Releases](https://github.com/tupacleiva/taller/releases/latest)) es la misma app empaquetada: no necesita GitHub Pages y abre sin señal.

**Instalar:** enviar el APK al celular (WhatsApp, Drive o cable), abrirlo y aceptar *Instalar apps desconocidas*. Luego **Ajustes** → pegar URL `/exec` y PIN → **Conectar**.

**Volver a generarlo** después de cambiar `index.html` (requiere JDK 17+ y Android SDK):

```bash
cd android
# subir versionCode / versionName en app/build.gradle
./gradlew assembleRelease
# → app/build/outputs/apk/release/app-release.apk
```

- `android/taller.keystore` + `android/keystore.properties` son la firma de la app. **Guardar una copia**: sin esa misma firma el celular no acepta actualizaciones y habría que desinstalar. No subirlos a un repositorio público.
- La app instalada y la versión web guardan sus datos por separado en el celular; con Google Sheets conectado ambas ven lo mismo.

## Si se pierde o cambia el celular

Los datos están en la Google Sheet (Drive del mecánico), no en el teléfono. En el celular nuevo: instalar la app → **Ajustes** → pegar la misma URL `/exec` y PIN → **Conectar**. Vuelve todo.

Para eso hay que tener guardados fuera del teléfono la **URL `/exec` y el PIN** (por ejemplo en un correo a sí mismo). En modo local, sin Sheets, lo único que salva los datos es **Ajustes → Descargar respaldo**.

## Fotos

Cada orden guardada tiene una sección **Fotos** (cámara o galería, varias a la vez). La app las reduce a 1600 px de lado mayor, JPEG 80 % (≈300–500 KB), y `Code.gs` las guarda en Drive: `Taller - Fotos / PATENTE / PATENTE_ordenN_fecha.jpg`. La pestaña **Fotos** de la planilla tiene una fila por foto con el enlace al archivo; la columna `mini` es la miniatura que muestra la app.

- Sin señal o en modo local quedan en el celular (marca ⏳) y suben solas al haber conexión con Google.
- Al eliminar una foto o una orden, los archivos van a la papelera de Drive (recuperables por 30 días).
- El respaldo descargable (`.json`) no incluye las fotos.
- `Code.gs` usa `DriveApp`, por lo que Google pide permiso de acceso a Drive al ejecutar `setup`. Si la planilla tenía el `Code.gs` anterior: pegar el nuevo conservando el PIN, ejecutar `setup` otra vez y publicar una **nueva versión**.

## Notas

- El PIN es la única protección: el link de GitHub es público, pero sin URL + PIN no se leen los datos.
- Sin señal: los cambios quedan "pendientes" y se suben solos al volver la conexión.
- La planilla se puede abrir y filtrar normalmente. No cambiar el orden de las columnas ni la columna `id`.
