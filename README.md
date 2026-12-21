# E-Rechnungsmanager Lokal · VFS Edition

[Projektseite und Downloads bei RaymundMedia](https://apps.raymundmedia.de/e-rechnungsmanager-lokal/)

## Reproduzierbares XPI

Im entpackten Quellcode mit Python 3 ausführen. Der Build benötigt keine Netzwerkverbindung und kopiert die Laufzeitdateien bytegenau in das XPI. Die Ausgabe muss neu sein.

```sh
python3 build.py E-Rechnungsmanager_Lokal_1.1.2.xpi
```

Für die automatisierten Prüfungen werden Node.js 22 oder neuer und Python 3 benötigt. Die künstlichen Testdaten sind vollständig enthalten. Thunderbird wird bei diesem automatisierten Lauf simuliert.

```sh
node tests/test-vfs.mjs
```

Die Migrationslogik in `addon/vfs-migration.mjs` und `addon/vfs-bridge.mjs` erhält die bisherigen Datensätze im Add-on-Speicher. Ihre Dateiverweise werden anhand eines gespeicherten Zuordnungsschlüssels aufgelöst. Die bisherige eigene Experiment-Schnittstelle ist im Paket nicht enthalten.

Die Dateien `Bedienungsanleitung.md`, `Aenderungsprotokoll.md`, `Lizenzinformationen.md`, `Datenschutzinformationen.md`, `Testbericht.md`, `Einschraenkungen.md` und `ATN_Review_Notes.md` gehören zur Quellcodedokumentation. Die veröffentlichte Datenschutzfassung ist als separate Seite beim Anbieter zu hinterlegen.
