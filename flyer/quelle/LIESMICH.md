# Flyer bauen

Eigenständig neben der App: keine Verbindung zu Datenbank oder Bestellungen. Texte und Preise stehen nur in `inhalt.json` (Gerichte und Preise aus dem alten Flyer, Kopfdaten „Gültig ab 01.01.2027“; `[2,g]` = hochgestellte Kennzeichen).

Gebraucht werden Node mit `playwright` (Chromium), Python mit `pillow numpy pikepdf pymupdf opencv-python-headless zxing-cpp` und das Druckprofil `PSOcoated_v3.icc` (registry.color.org). `bauen.mjs` aus einem Ordner starten, in dem `playwright` installiert ist.

1. `node bauen.mjs <arbeitsordner>` – schnelle Ansicht als PNG
2. `node bauen.mjs <arbeitsordner> druck` – Hintergrund mit 300 dpi und Vektorebene
3. `python druck.py <arbeitsordner> PSOcoated_v3.icc ../pizzeria-italia-flyer-druck.pdf` – CMYK, Beschnitt, Ausgabeprofil
4. `python pruefen.py ../pizzeria-italia-flyer-druck.pdf ../vorschau-aussen.jpg` – vergleicht jedes Gericht und jeden Preis im PDF mit `inhalt.json`, prüft Format, Farben und QR-Code

`../vorschau-*` sind aus dem Druck-PDF gerendert und müssen nach Änderungen neu erzeugt werden. Neue Farben in `flyer.css` brauchen einen Druckwert in `druck.py`. Die Fotos in `fotos/` sind KI-erzeugt.
