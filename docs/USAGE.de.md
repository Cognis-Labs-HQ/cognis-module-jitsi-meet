# Anwendung

Nehmen Sie in Cognis an Videokonferenzen teil oder veranstalten Sie eigene.

## Voraussetzungen

Vor der Aktivierung von Jitsi Meet muss der Cognis-Host den Auth-Vertrag für Kontolöschungen und die Funktionen für verifizierten Share-Gastzugang bereitstellen.

Ein Administrator muss einen erreichbaren Jitsi-Server einrichten und Meetings aktivieren. Erlauben Sie bei Bedarf Kamera und Mikrofon. Geteilte Links unterliegen ihren Zugriffs- und Passwortregeln.

## Beispiele

1. Als Administrator die Jitsi-Einstellungen öffnen, die HTTP(S)-Adresse der Instanz eintragen, den Aktivierungstest ausführen und das Modul aktivieren. Das Ändern einer bestehenden Instanz löscht gespeicherte Meetingdaten dieses Moduls; diese Folge vor dem Speichern prüfen.
2. Öffnen Sie Meetings und warten Sie auf die erfolgreiche Verbindungsprüfung. Wählen Sie für ein gespeichertes Meeting Teilnehmer aus und prüfen Sie vor dem Start die Anzahl. Lassen Sie die Auswahl für ein eigenständiges Meeting leer und laden Sie Personen per Link ein.
3. Mit den angeforderten Browserberechtigungen beitreten. Über die Freigabe weitere Personen einladen; Gäste müssen Passwort und Zugriffsbedingungen des Links erfüllen.
4. Falls Whiteboard verfügbar ist, im laufenden Meeting öffnen. Organisatoren öffnen direkt; andere Teilnehmer benötigen gegebenenfalls Zustimmung. Bildschirmfreigabe verhindert das Öffnen. Linkgäste folgen dem Whiteboard-Zustand des Organisators.
5. Abschließend verlassen. Gespeicherte Meetings und ihre Unterhaltung lassen sich erneut öffnen; temporäre Meetings werden beim Beenden bereinigt.

Administratoren prüfen gespeicherte Datensätze unter Administration → Meetings. Der Problemfilter hilft bei widersprüchlichen Verweisen. Aktive Meetings vor dem Löschen ihres Datensatzes beenden.

Installierte Befehle unterstützen Verbindungs- und Meetingprüfung:

```sh
cognisctl modules:jitsi-meet:ping
cognisctl modules:jitsi-meet:meetings
cognisctl modules:jitsi-meet:meetings:upcoming
```

Der Teilnehmerbefehl benötigt außerdem die Meeting-ID; die vollständige Syntax steht in der technischen Referenz.

## Erwartete Ergebnisse

Nach erfolgreicher Vorbereitung öffnet sich die Konferenz. Ein leeres Teilnehmerverzeichnis verhindert bei erfolgreicher Verbindungsprüfung keine eigenständige Konferenz.

## Fehlerbehebung

Prüfen Sie bei fehlgeschlagener Vorbereitung Jitsi-Adresse, Netzwerk und Browserberechtigungen. Bei abgelehnten Links fragen Sie den Eigentümer; die Teilnehmerauswahl behebt keine fehlgeschlagene Serverprüfung.
