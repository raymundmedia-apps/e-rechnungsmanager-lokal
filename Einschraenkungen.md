# Einschränkungen · E-Rechnungsmanager Lokal 1.1.0

- Der VFS-Dateidialog benötigt für beliebige Betriebssystempfade einen geeigneten Anbieter. Eine Windows-SMB-Laufwerkszuordnung allein erscheint dort nicht. Die konkrete Anbieter-Reichweite bestimmt, welche vorhandenen Ordner ausgewählt werden können.
- Wenn ein Profilarchiv oder Altdaten nicht erreichbar sind oder ein Prüfsummenabgleich scheitert, kann die Übernahme nicht freigegeben werden. Ein Ordner ohne verzeichnete Belege lässt sich nur anhand seines alten Markers sowie einer Kontrolle durch den Nutzer zuordnen.
- Das Add-on prüft den Originalinhalt und fordert vom Anbieter Schreib- und Verschiebevorgänge ohne Überschreiben an. Bei Fremdzugriffen auf denselben externen Archivordner hängt der Schutz vom Speicheranbieter ab. Bei Verbindungsverlust können temporäre Dateien zurückbleiben.
- macOS und die echte WebDAV-Anbindung wurden für diesen Stand zurückgestellt. Der Nachweis aus Windows-OPFS gilt für den internen Speicher.
- Die Erkennung und Basisprüfung ersetzen keine vollständige Prüfung gegen EN 16931, XRechnung, ZUGFeRD oder PDF/A.

Das Manifest gibt Thunderbird 128 als Mindestversion an. Der praktische Update- und Archivtest für den Veröffentlichungskandidaten lief unter Windows mit Thunderbird 161. Thunderbird 128 wurde nicht praktisch geprüft. Nach dem Wechsel von 1.0.4 waren die neuen Add-on-Einstellungen im Test erst nach einem Thunderbird-Neustart verfügbar.
