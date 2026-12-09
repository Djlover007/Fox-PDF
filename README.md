# Fox PDF

PDFs am Handy bearbeiten, unterschreiben und drucken – im Fox-Stil. Design by Mr.Fox.

## Was die App kann
- **PDF öffnen** – über die App, „Öffnen mit“ oder „Teilen“ aus Mail, WhatsApp, Dateien
- **Text einfügen** und **vorhandenen Text ändern** (alter Text wird abgedeckt und neu geschrieben)
- **Stift, Marker, Formen, Haken/Kreuz, Abdecken, Radierer**
- **Unterschrift** einmal zeichnen, merken und immer wieder einsetzen
- **Bilder/Fotos** einfügen
- **Formulare ausfüllen** (Textfelder, Kästchen, Auswahl)
- **Seiten** drehen, löschen, verschieben, doppeln, herauslösen, leere Seite / PDF / Foto anhängen
- **Stempel** (Bezahlt, Erledigt, Kopie … mit Datum), **Textbausteine** (Name, Adresse, Datum)
- **Notizen** als echte PDF-Kommentare
- **Suchen** im PDF, **Inhaltsverzeichnis**, Kommentar-Liste
- **Texterkennung** (offline, ML Kit) für Scans: durchsuchbar und „Text ändern“ möglich
- **Scanner**: Ränder erkennen/zuschneiden, gerade ziehen, Filter (Verbessert, Grau, Schwarz-Weiß)
- **Seiten per Finger ziehen**, **Nur-Stift-Modus** für Tablets
- **Automatischer Entwurf**: nichts geht verloren, wenn Android die App schließt
- **Passwort** setzen und entfernen (PdfBox)
- **Speichern**: Original überschreiben, Download › Fox PDF, „Speichern unter …“, Teilen
- **Drucken** über den Android-Druckdienst
- Werkzeuge: Zusammenfügen, Foto zu PDF, PDF verkleinern, PDF zu Bildern, Leeres PDF
- App-Update direkt in der App (Einstellungen › App-Update)

## Aufbau
- `index.html`, `app.js` (Start, Dateien, Werkzeuge, Update), `editor.js` (Editor, Seiten, Speichern), `scan.js` (Scanner)
- `pdfjs.js` + `pdfjs.worker.js` (Anzeige, pdf.js 3.11) und `pdflib.js` (Schreiben, pdf-lib)
- `PdfPlugin.java` (Öffnen, Speichern, Überschreiben, Drucken, Teilen), `UpdatePlugin.java`, `MainActivity.java`
- `setup-android.js`, `make-icons.py`, `.github/workflows/build.yml` → APK im Release `build-N`
