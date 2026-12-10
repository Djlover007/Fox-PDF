// Wird vom GitHub-Workflow nach "npx cap add android" ausgefuehrt.
// Kopiert die Java-Dateien ins Android-Projekt, traegt Oeffnen-mit/Teilen, Dateifreigabe,
// festen Signierschluessel, Version und Fuchs-Icon ein.
const fs = require('fs');
const path = require('path');

function findFile(dir, name) {
  if (!fs.existsSync(dir)) return null;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { const r = findFile(p, name); if (r) return r; }
    else if (e.name === name) return p;
  }
  return null;
}
function fail(m) { console.error('FEHLER: ' + m); process.exit(1); }

const javaRoot = path.join('android', 'app', 'src', 'main', 'java');
const generated = findFile(javaRoot, 'MainActivity.java');
if (!generated) fail('MainActivity.java im Android-Projekt nicht gefunden');
const dir = path.dirname(generated);
const pkg = (fs.readFileSync(generated, 'utf8').match(/^\s*package\s+([\w.]+)\s*;/m) || [])[1];
if (!pkg) fail('Paketname nicht lesbar');
console.log('Android-Paket: ' + pkg);

for (const f of ['MainActivity.java', 'PdfPlugin.java', 'UpdatePlugin.java', 'FoxReminder.java']) {
  const src = fs.readFileSync(f, 'utf8').replace(/^\s*package\s+[\w.]+\s*;/m, 'package ' + pkg + ';');
  fs.writeFileSync(path.join(dir, f), src);
  console.log('kopiert: ' + f);
}

// ---- Manifest ----
const manifest = path.join('android', 'app', 'src', 'main', 'AndroidManifest.xml');
let xml = fs.readFileSync(manifest, 'utf8');
const perms = [
  '<uses-permission android:name="android.permission.INTERNET" />',
  '<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />',
  '<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" />',
  '<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
  '<uses-permission android:name="android.permission.CAMERA" />',
  '<uses-feature android:name="android.hardware.camera" android:required="false" />',
  '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
  '<uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />'
];
const missing = perms.filter(p => !xml.includes(p.match(/android:name="([^"]+)"/)[1]));
if (missing.length) xml = xml.replace('</manifest>', missing.map(p => '    ' + p + '\n').join('') + '</manifest>');
if (!xml.includes('<queries>')) {
  xml = xml.replace('</manifest>',
    '    <queries>\n' +
    '        <intent><action android:name="android.intent.action.VIEW" /><data android:mimeType="application/pdf" /></intent>\n' +
    '        <intent><action android:name="android.intent.action.SEND" /><data android:mimeType="*/*" /></intent>\n' +
    '        <intent><action android:name="android.intent.action.VIEW" /><data android:scheme="https" /></intent>\n' +
    '        <intent><action android:name="android.media.action.IMAGE_CAPTURE" /></intent>\n' +
    '        <package android:name="de.foxlohn.app" />\n' +
    '    </queries>\n</manifest>');
}
// Nur einmal offen: geoeffnete/geteilte PDFs kommen in dieselbe App
xml = xml.replace(/(<activity[^>]*?android:name="\.MainActivity"[^>]*?)android:launchMode="[^"]*"/, '$1android:launchMode="singleTask"');
if (!/android:launchMode="singleTask"/.test(xml)) xml = xml.replace(/(<activity[^>]*?android:name="\.MainActivity")/, '$1\n            android:launchMode="singleTask"');
// Eigene Markierung pruefen – das <queries>-Feld oben enthaelt auch "SEND"
if (!xml.includes('android.intent.action.SEND_MULTIPLE')) {
  const xml2 = xml.replace(/(<activity[^>]*?android:name="\.MainActivity"[\s\S]*?)(<\/activity>)/,
    '$1    <intent-filter>\n' +
    '                <action android:name="android.intent.action.VIEW" />\n' +
    '                <action android:name="android.intent.action.EDIT" />\n' +
    '                <category android:name="android.intent.category.DEFAULT" />\n' +
    '                <category android:name="android.intent.category.BROWSABLE" />\n' +
    '                <data android:scheme="content" />\n' +
    '                <data android:scheme="file" />\n' +
    '                <data android:mimeType="application/pdf" />\n' +
    '            </intent-filter>\n' +
    '            <intent-filter>\n' +
    '                <action android:name="android.intent.action.SEND" />\n' +
    '                <action android:name="android.intent.action.SEND_MULTIPLE" />\n' +
    '                <category android:name="android.intent.category.DEFAULT" />\n' +
    '                <data android:mimeType="application/pdf" />\n' +
    '                <data android:mimeType="image/*" />\n' +
    '            </intent-filter>\n        $2');
  if (xml2 === xml) fail('MainActivity im Manifest nicht gefunden');
  xml = xml2;
  console.log('Oeffnen mit / Teilen eingetragen');
}
if (!/<intent-filter>[\s\S]*?android\.intent\.action\.VIEW[\s\S]*?application\/pdf[\s\S]*?<\/intent-filter>/.test(xml) || !xml.includes('android.intent.action.SEND_MULTIPLE')) {
  fail('Oeffnen mit / Teilen fehlt im Manifest');
}
if (!xml.includes('foxupdate')) {
  xml = xml.replace('</application>',
    '    <provider android:name="androidx.core.content.FileProvider" android:authorities="${applicationId}.foxupdate" android:exported="false" android:grantUriPermissions="true">\n' +
    '        <meta-data android:name="android.support.FILE_PROVIDER_PATHS" android:resource="@xml/fox_paths" />\n' +
    '    </provider>\n    </application>');
  console.log('Dateifreigabe eingetragen');
}
// Monatliche Belege-Erinnerung
if (!xml.includes('.FoxReminder')) {
  xml = xml.replace('</application>', '    <receiver android:name=".FoxReminder" android:exported="true">\n' +
    '            <intent-filter>\n                <action android:name="android.intent.action.BOOT_COMPLETED" />\n                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />\n            </intent-filter>\n        </receiver>\n    </application>');
  if (!xml.includes('.FoxReminder')) fail('Erinnerung nicht eingetragen');
}
// Schnellstart: lange auf das App-Symbol druecken
if (!xml.includes('android.app.shortcuts')) {
  const xml3 = xml.replace(/(<activity[^>]*?android:name="\.MainActivity"[\s\S]*?)(<\/activity>)/,
    '$1    <meta-data android:name="android.app.shortcuts" android:resource="@xml/fox_shortcuts" />\n        $2');
  if (xml3 === xml) fail('Schnellstart: MainActivity nicht gefunden');
  xml = xml3;
  console.log('Schnellstart eingetragen');
}
if (!xml.includes('requestLegacyExternalStorage')) xml = xml.replace('<application', '<application\n        android:requestLegacyExternalStorage="true"');
fs.writeFileSync(manifest, xml);

const res = path.join('android', 'app', 'src', 'main', 'res');
fs.mkdirSync(path.join(res, 'xml'), { recursive: true });
fs.writeFileSync(path.join(res, 'xml', 'fox_paths.xml'),
  '<?xml version="1.0" encoding="utf-8"?>\n<paths>\n    <cache-path name="cache" path="." />\n</paths>\n');

// ---- Schnellstart-Eintraege mit Symbolen ----
const appId = JSON.parse(fs.readFileSync('capacitor.config.json', 'utf8')).appId;
const SC = [
  ['scan', 'Scannen', 'Dokument scannen', 'M4 8h3l1.5-2.5h7L17 8h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z M8.5 13.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0'],
  ['open', 'PDF öffnen', 'PDF öffnen', 'M4 19V6.5A1.5 1.5 0 0 1 5.5 5H9l2 2.5h7A1.5 1.5 0 0 1 19.5 9v1.5 M4 19l2.6-7.4A1.5 1.5 0 0 1 8 10.5h12.5a1 1 0 0 1 1 1.3L19.4 19H4z'],
  ['last', 'Letzte PDF', 'Zuletzt geöffnete PDF', 'M4 12a8 8 0 1 0 16 0a8 8 0 1 0-16 0 M12 8v4l3 2'],
  ['beleg', 'Beleg', 'Beleg fotografieren', 'M6 3h12v18l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4L6 21z M9 8h6 M9 11.5h6 M9 15h3.5']
];
fs.mkdirSync(path.join(res, 'drawable'), { recursive: true });
fs.mkdirSync(path.join(res, 'values'), { recursive: true });
let strings = '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n';
let sc = '<?xml version="1.0" encoding="utf-8"?>\n<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">\n';
for (const [id, short, long, d] of SC) {
  fs.writeFileSync(path.join(res, 'drawable', 'fox_sc_' + id + '.xml'),
    '<?xml version="1.0" encoding="utf-8"?>\n<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="48dp" android:height="48dp" android:viewportWidth="48" android:viewportHeight="48">\n' +
    '  <path android:fillColor="#FFE8640C" android:pathData="M24 0a24 24 0 1 0 0.01 0z" />\n' +
    '  <group android:translateX="12" android:translateY="12">\n' +
    '    <path android:fillColor="#00000000" android:strokeColor="#FFFFFFFF" android:strokeWidth="1.9" android:strokeLineCap="round" android:strokeLineJoin="round" android:pathData="' + d + '" />\n' +
    '  </group>\n</vector>\n');
  strings += '  <string name="fox_sc_' + id + '">' + short + '</string>\n  <string name="fox_sc_' + id + '_l">' + long + '</string>\n';
  sc += '  <shortcut android:shortcutId="' + id + '" android:enabled="true" android:icon="@drawable/fox_sc_' + id + '" android:shortcutShortLabel="@string/fox_sc_' + id + '" android:shortcutLongLabel="@string/fox_sc_' + id + '_l">\n' +
    '    <intent android:action="de.foxpdf.SHORTCUT" android:targetPackage="' + appId + '" android:targetClass="' + appId + '.MainActivity" android:data="foxpdf://' + id + '" />\n' +
    '  </shortcut>\n';
}
fs.writeFileSync(path.join(res, 'values', 'fox_shortcuts.xml'), strings + '</resources>\n');
// kleines Symbol fuer die Benachrichtigung (nur Umriss, Android faerbt es selbst)
fs.writeFileSync(path.join(res, 'drawable', 'fox_notify.xml'),
  '<?xml version="1.0" encoding="utf-8"?>\n<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">\n' +
  '  <path android:fillColor="#00000000" android:strokeColor="#FFFFFFFF" android:strokeWidth="2" android:strokeLineCap="round" android:strokeLineJoin="round" android:pathData="M6 3h12v18l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4L6 21z M9 8h6 M9 11.5h6 M9 15h3.5" />\n</vector>\n');
fs.writeFileSync(path.join(res, 'xml', 'fox_shortcuts.xml'), sc + '</shortcuts>\n');

// ---- Fester Signierschluessel (sonst lehnt Android jedes Update ab) ----
const gradle = path.join('android', 'app', 'build.gradle');
let g = fs.readFileSync(gradle, 'utf8');
fs.writeFileSync(path.join('android', 'app', 'fox-debug.keystore'),
  Buffer.from(fs.readFileSync('fox-debug.keystore.b64', 'utf8').replace(/\s+/g, ''), 'base64'));
if (!g.includes('fox-debug.keystore')) {
  const block =
    'android {\n' +
    '    signingConfigs {\n' +
    '        debug {\n' +
    "            storeFile file('fox-debug.keystore')\n" +
    "            storePassword 'android'\n" +
    "            keyAlias 'androiddebugkey'\n" +
    "            keyPassword 'android'\n" +
    '        }\n' +
    '    }\n';
  const g2 = g.replace(/^android\s*\{\s*\n/m, block);
  if (g2 === g) fail('android { } in build.gradle nicht gefunden');
  g = g2;
  console.log('Signierschluessel fest eingetragen');
}
if (!g.includes('text-recognition')) {
  const g2 = g.replace(/^dependencies\s*\{\s*\n/m,
    'dependencies {\n' +
    "    implementation 'com.google.mlkit:text-recognition:16.0.1'\n" +
    "    implementation 'com.tom-roush:pdfbox-android:2.0.27.0'\n" +
    "    implementation 'androidx.biometric:biometric:1.1.0'\n" +
    "    implementation 'com.google.mlkit:barcode-scanning:17.3.0'\n" +
    "    implementation 'com.google.mlkit:translate:17.0.3'\n" +
    "    implementation 'com.google.mlkit:language-id:17.0.6'\n");
  if (g2 === g) fail('dependencies { } in build.gradle nicht gefunden');
  g = g2;
  console.log('Texterkennung und Passwortschutz eingetragen');
}
const bn = process.env.BUILD_NUMBER;
if (bn) {
  const g2 = g.replace(/versionCode\s+\d+/, 'versionCode ' + bn).replace(/versionName\s+"[^"]*"/, 'versionName "1.' + bn + '"');
  if (g2 === g) fail('versionCode in build.gradle nicht gefunden');
  g = g2;
  console.log('Version: ' + bn);
}
fs.writeFileSync(gradle, g);

// ---- Fuchs-Icon ----
if (!fs.existsSync('icons')) fail('Ordner "icons" fehlt (make-icons.py)');
for (const d of fs.readdirSync('icons', { withFileTypes: true })) {
  if (!d.isDirectory()) continue;
  const to = path.join(res, d.name);
  fs.mkdirSync(to, { recursive: true });
  for (const f of fs.readdirSync(path.join('icons', d.name))) fs.copyFileSync(path.join('icons', d.name, f), path.join(to, f));
}
fs.mkdirSync(path.join(res, 'values'), { recursive: true });
fs.writeFileSync(path.join(res, 'values', 'fox_colors.xml'),
  '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="fox_icon_bg">#111114</color>\n</resources>\n');
const adaptive =
  '<?xml version="1.0" encoding="utf-8"?>\n' +
  '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n' +
  '    <background android:drawable="@color/fox_icon_bg"/>\n' +
  '    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n' +
  '</adaptive-icon>\n';
fs.mkdirSync(path.join(res, 'mipmap-anydpi-v26'), { recursive: true });
fs.writeFileSync(path.join(res, 'mipmap-anydpi-v26', 'ic_launcher.xml'), adaptive);
fs.writeFileSync(path.join(res, 'mipmap-anydpi-v26', 'ic_launcher_round.xml'), adaptive);
console.log('OK: Fox PDF eingerichtet');
