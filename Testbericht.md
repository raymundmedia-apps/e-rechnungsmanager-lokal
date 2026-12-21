# Testbericht · E-Rechnungsmanager Lokal 1.1.0

## Praktischer Update-Test am 10. Dezember 2026

Getestet wurde der Veröffentlichungskandidat 1.1.0rc1 in Thunderbird 161 unter Windows. Ein separates Offline-Profil enthielt nur ein künstliches Testkonto und eine Testmail. Das produktive Profil und produktive Rechnungen waren nicht Teil des Tests.

| Prüfung | Beobachtung |
| --- | --- |
| Direktes Update von 1.0.4 | Thunderbird ersetzte die bestehende Erweiterung ohne Deinstallation und behielt die profilinterne Erweiterungsadresse bei. Nach einem Neustart öffneten sich die neuen Einstellungen. |
| Einstellungen und Kontenzuordnung | Testkonto, ausgewählter Ordner und alter Archivpfad blieben sichtbar. Die Verarbeitung startete pausiert. |
| Archivübernahme | Eine Kopie des alten Archivs wurde mit unveränderter Ordnerstruktur der internen VFS-Ablage (OPFS) zugeordnet. Fünf indexierte Dateien bestanden den Abgleich. Der spätere Integritätslauf meldete null Auffälligkeiten. Alle sieben Dateien des Altarchivs behielten ihre SHA-256-Prüfsummen. |
| Manueller Wiederholungslauf | Die Testmail wurde ohne Fehler erneut geprüft. Es wurde keine zusätzliche Rechnung archiviert. Die Statistik führte die Nachricht als Prüfbeleg, weil sie auch einen unvollständigen Anhang enthielt. Der separate VFS-Schreibtest bestätigte die Erkennung einer identischen Datei und den Schutz einer vorhandenen Datei vor geändertem Inhalt. |

## Automatisierte Prüfung

Elf Testgruppen bestanden. Zwölf klassische JavaScript-Laufzeitdateien wurden zusätzlich auf Syntax geprüft. Die automatisierten Tests verwendeten künstliche Daten und simulierte Thunderbird-Schnittstellen. Sie prüften die Übernahme von Einstellungen, Konten, Index, Dateiprüfsummen und Dublettenschlüsseln, die Wiederaufnahme bei Speicherfehlern, den alten Archivmarker und die Migration von Sicherheitskopien und Journaldateien. Weitere Prüfungen umfassten manuelle und automatische Verarbeitung, Ordnerfilter, XRechnung, ZUGFeRD, gewöhnliche PDFs und die Behandlung unvollständiger Rechnungen.

Für das Steuerberatermodul wurden die Übernahme der Einstellungen, die Vorschau, die Entwurfserstellung mit Anhängen und die Freigabe der monatlichen Automatik geprüft. Es wurde keine E-Mail versendet. Ein echter SMTP-Versand war nicht Teil des Tests.

## Finale Paketprüfung

Zwischen dem getesteten Kandidaten und dem finalen XPI ändert sich ausschließlich der Versionswert in der `manifest.json`. Das Paket enthält die ursprüngliche Erweiterungs-ID und keine Experiment-Schnittstelle. Beide Lizenzdateien und die Herkunftsangaben für das VFS Toolkit sind enthalten. Die Prüfsummen der beiden finalen Archive stehen in `SHA256SUMS.txt`.

Die Praxisprüfung umfasst Windows mit internem VFS-Speicher. macOS, WebDAV und Thunderbird 128 wurden nicht praktisch getestet. Status und Ergebnis der offiziellen Portalprüfung ergeben sich aus dem Entwicklerportal.
