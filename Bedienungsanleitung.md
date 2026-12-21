# Installation und Bedienung · E-Rechnungsmanager Lokal 1.1.0

## Update von 1.0.4

1. Pausiere die Verarbeitung in 1.0.4 und lasse einen laufenden Vorgang auslaufen. Sichere das komplette Thunderbird-Profil einschließlich `erechnungsmanager-local` sowie die vorhandenen Archive. Die Einstellungsdatei allein enthält weder Index noch Warteschlange.
2. Installiere das XPI als Update über **Add-ons und Themes → Erweiterungen → Zahnrad → Add-on aus Datei installieren**. Lass 1.0.4 bis zum Update installiert, damit Thunderbird den gespeicherten Zustand übernimmt. Starte Thunderbird nach der Installation neu und öffne anschließend die Einstellungen der Erweiterung.
3. Öffne **Übernahme aus 1.0.4**. Wähle zu jedem bisherigen Pfad das zugehörige VFS-Ziel. Bei einem leeren Index kontrolliere den Ordner anhand deiner Sicherung. Bei einem befüllten Index vergleicht das Add-on den bisherigen Archivmarker und die gespeicherten SHA-256-Prüfsummen der Rechnungen und Originalmails. Der neue VFS-Marker bindet die geprüfte Adresse an das Archiv.
4. Sind offene oder ausgeblendete Aufträge mit lokalen Sicherheitskopien vorhanden, wähle den bisherigen Profilunterordner `erechnungsmanager-local` über einen geeigneten lokalen VFS-Anbieter. Das Add-on kopiert die geprüften Dateien in seinen internen Speicher. Über dieselbe Auswahl lässt sich das frühere lokale Journal übernehmen.
5. Prüfe Postfächer und Quellordner. Klicke **Verarbeitung freigeben**. Prüfe einen kleinen manuellen Zeitraum und den Archivbestand. Monatliche Aufträge für Steuerberater werden erst nach ausdrücklicher Freigabe in den Einstellungen wieder aufgenommen.

Wenn eine Archivprüfung scheitert, bleibt die Verarbeitung pausiert. Prüfe Anbieter, Verbindung und Ordner. Falls sich der Altordner mit dem gewünschten VFS-Anbieter nicht direkt öffnen lässt, verwende eine Kopie mit unveränderter Ordnerstruktur und dem alten Archivmarker. Bewahre die Sicherung bis zum erfolgreichen Funktionstest auf. Ein Downgrade ersetzt eine Wiederherstellung aus dem gesicherten Profil nicht.

## Neues Profil

Füge unter **Postfächer** eine Zuordnung hinzu. Wähle einen leeren Archivordner und die gewünschten Mailordner. Aktiviere die Automatik bei Bedarf und speichere. Ein manueller Lauf lässt sich nach Postfach, Ordnern und Empfangsdatum begrenzen. Unter **Rechnungen** sind Archivstatus und Prüfhinweise sichtbar. Die **Archivintegrität** liest die gespeicherten Dateien erneut und vergleicht ihre Prüfsummen.

Der interne Thunderbird-Speicher (OPFS) eignet sich für einen ersten Lauf. Er gehört zum Add-on-Profil. Für einen unabhängig zugänglichen Archivordner wähle einen geeigneten externen Speicheranbieter. Ein eingebundenes SMB-Laufwerk muss diesem Anbieter ausdrücklich zugänglich sein. Schließe produktive Provider-Konfiguration erst nach einem eigenen Schreib- und Rücklesetest ab.

## Steuerberater

In der Postfachzuordnung werden Thunderbird-Identität, Empfänger und Arbeitsweise hinterlegt. In der Vorschau wählst du die Rechnungen aus und kannst einen Entwurf erstellen. Für die E-Mail-Übermittlung über Thunderbird ist eine gesonderte Auswahl oder die ausdrückliche Freigabe der monatlichen Automatik erforderlich. Prüfe bei unklarem Status zuerst Entwürfe und Gesendet.
