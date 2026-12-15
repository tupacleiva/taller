package cl.taller.gestion;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Contenedor de la app web (assets/www/index.html).
 *
 * La página se sirve desde un origen https fijo para que localStorage y fetch()
 * se comporten igual que en el navegador. Lo que un WebView no hace solo
 * (imprimir/PDF, guardar archivos, abrir WhatsApp o el teléfono) pasa por el
 * objeto JavaScript "TallerNative".
 */
public class MainActivity extends Activity {

    private static final String HOST = "appassets.androidplatform.net";
    private static final String START = "https://" + HOST + "/index.html";
    private static final int REQ_ELEGIR = 1;
    private static final int REQ_GUARDAR = 2;
    private static final int REQ_CAMARA = 3;

    private WebView web;
    private ValueCallback<Uri[]> archivoCb;
    private String porGuardar;
    private Uri fotoCamara;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);

        web.addJavascriptInterface(new Puente(), "TallerNative");
        web.setWebViewClient(new Cliente());
        web.setWebChromeClient(new Chrome());
        web.loadUrl(START);
        limpiarFotosTemporales();
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }

    /** Las fotos de cámara ya procesadas por la página no se necesitan más. */
    private void limpiarFotosTemporales() {
        File[] viejas = new File(getCacheDir(), "fotos").listFiles();
        if (viejas != null) for (File f : viejas) f.delete();
    }

    private void abrirFuera(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "No hay una app para abrir esto", Toast.LENGTH_SHORT).show();
        }
    }

    /* ---------- Archivos locales y enlaces externos ---------- */

    private class Cliente extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            if (!HOST.equals(u.getHost())) return null;   // Google Sheets: por la red
            String path = u.getPath() == null ? "" : u.getPath().replaceFirst("^/+", "");
            if (path.isEmpty()) path = "index.html";
            try {
                return new WebResourceResponse(mime(path), texto(path) ? "utf-8" : null, getAssets().open("www/" + path));
            } catch (IOException e) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null,
                        new ByteArrayInputStream(new byte[0]));
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            if (HOST.equals(req.getUrl().getHost())) return false;
            abrirFuera(req.getUrl());   // wa.me, tel:, etc.
            return true;
        }
    }

    private static boolean texto(String p) {
        return p.endsWith(".html") || p.endsWith(".js") || p.endsWith(".css") || p.endsWith(".json") || p.endsWith(".svg");
    }

    private static String mime(String p) {
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "text/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        return "application/octet-stream";
    }

    /* ---------- Diálogos y selector de archivos ---------- */

    private class Chrome extends WebChromeClient {
        @Override
        public boolean onJsConfirm(WebView view, String url, String message, final JsResult result) {
            new AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setPositiveButton("Aceptar", (d, w) -> result.confirm())
                    .setNegativeButton("Cancelar", (d, w) -> result.cancel())
                    .setOnCancelListener(d -> result.cancel())
                    .show();
            return true;
        }

        @Override
        public boolean onJsAlert(WebView view, String url, String message, final JsResult result) {
            new AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setPositiveButton("Aceptar", (d, w) -> result.confirm())
                    .setOnCancelListener(d -> result.confirm())
                    .show();
            return true;
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
            if (archivoCb != null) archivoCb.onReceiveValue(null);
            archivoCb = cb;
            boolean imagen = false;
            for (String t : params.getAcceptTypes()) if (t != null && t.startsWith("image/")) imagen = true;
            try {
                if (imagen && params.isCaptureEnabled()) {
                    // Botón "Cámara": la app de cámara deja la foto en un archivo temporal nuestro
                    File dir = new File(getCacheDir(), "fotos");
                    dir.mkdirs();
                    File f = new File(dir, "foto-" + System.currentTimeMillis() + ".jpg");
                    fotoCamara = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", f);
                    Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, fotoCamara);
                    i.setClipData(ClipData.newRawUri("foto", fotoCamara));
                    i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivityForResult(i, REQ_CAMARA);
                } else {
                    // Galería (varias fotos) o archivo de respaldo.
                    // */* para el respaldo: muchos gestores de archivos no reconocen .json como application/json
                    Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE)
                            .setType(imagen ? "image/*" : "*/*");
                    if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    startActivityForResult(i, REQ_ELEGIR);
                }
            } catch (ActivityNotFoundException e) {
                archivoCb = null;
                Toast.makeText(MainActivity.this, imagen ? "No se encontró una app de cámara o galería" : "No hay un gestor de archivos disponible", Toast.LENGTH_LONG).show();
                return false;
            }
            return true;
        }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_ELEGIR) {
            Uri[] uris = null;
            if (res == RESULT_OK && data != null) {
                ClipData clip = data.getClipData();
                if (clip != null && clip.getItemCount() > 0) {
                    uris = new Uri[clip.getItemCount()];
                    for (int i = 0; i < uris.length; i++) uris[i] = clip.getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    uris = new Uri[]{data.getData()};
                }
            }
            if (archivoCb != null) archivoCb.onReceiveValue(uris);
            archivoCb = null;
        } else if (req == REQ_CAMARA) {
            if (archivoCb != null) archivoCb.onReceiveValue(res == RESULT_OK && fotoCamara != null ? new Uri[]{fotoCamara} : null);
            archivoCb = null;
            fotoCamara = null;
        } else if (req == REQ_GUARDAR) {
            String contenido = porGuardar;
            porGuardar = null;
            if (res != RESULT_OK || data == null || data.getData() == null || contenido == null) return;
            try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                out.write(contenido.getBytes(StandardCharsets.UTF_8));
                Toast.makeText(this, "Respaldo guardado", Toast.LENGTH_SHORT).show();
            } catch (Exception e) {
                Toast.makeText(this, "No se pudo guardar el archivo", Toast.LENGTH_LONG).show();
            }
        }
    }

    /* ---------- Puente JavaScript: window.TallerNative ---------- */

    private class Puente {
        /** Abre el diálogo de impresión de Android (permite "Guardar como PDF"). */
        @JavascriptInterface
        public void print(final String titulo) {
            runOnUiThread(() -> {
                String t = titulo == null || titulo.isEmpty() ? "Taller" : titulo;
                PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                pm.print(t, web.createPrintDocumentAdapter(t), new PrintAttributes.Builder().build());
            });
        }

        /** Guarda un archivo de texto donde elija el usuario (Descargas, Drive…). */
        @JavascriptInterface
        public void save(final String nombre, final String contenido) {
            runOnUiThread(() -> {
                porGuardar = contenido;
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("application/json")
                        .putExtra(Intent.EXTRA_TITLE, nombre);
                try {
                    startActivityForResult(i, REQ_GUARDAR);
                } catch (ActivityNotFoundException e) {
                    porGuardar = null;
                    Toast.makeText(MainActivity.this, "No hay un gestor de archivos disponible", Toast.LENGTH_LONG).show();
                }
            });
        }

        /** Abre un enlace fuera de la app (WhatsApp, navegador, teléfono). */
        @JavascriptInterface
        public void open(final String url) {
            runOnUiThread(() -> abrirFuera(Uri.parse(url)));
        }
    }
}
