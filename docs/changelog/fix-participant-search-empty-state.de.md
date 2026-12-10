# Teilnehmersuche

**Funktionsbranch:** fix-participant-search-empty-state

## Suche bei verfügbaren Teilnehmern anzeigen

Die Suchschaltfläche erscheint nur, wenn Teilnehmer zur Auswahl stehen. Eigenständige Besprechungen bleiben bei leerer Liste möglich. Die Suche berücksichtigt alle auswählbaren Teilnehmer und bleibt verfügbar, wenn die Vorschau ausgeschöpft ist. Die Vorbereitungsanleitung zeigt die Suche nur bei sichtbarer Schaltfläche.

## Freigegebene Meetings öffnen

Gäste sehen offene Anforderungen vor der Abfrage des Linkpassworts. Nach der Freigabe werden das Raumpasswort und der Chatschlüssel für den autorisierten Raum automatisch geladen.

## Geladene Profilressourcen des Meetings verwenden

Das Gastprofil nutzt den bereits für das autorisierte Meeting geladenen Avatar-Namensraum und fragt die UI-Ressourcen des Meetings nicht erneut ab.

## Live-Sitzungen für Gäste

Der Anbieter prüft die aktuelle Anwesenheit und meldet das Ende der freigegebenen Sitzung, wenn nur noch Gäste anwesend sind. Cognis Share zeigt die Anmelde- und Registrierungsoptionen an.

## Gastnamen im Chat anzeigen

Der Besprechungschat verwendet den generierten Namen der Gastsitzung. Neue Nachrichten behalten den Namen nach Ablauf des temporären Profils.

## Konferenzavatare angleichen

Wenn ein Teilnehmer kein Profilbild hat, erhält die Jitsi-Einbettung ein PNG mit den Initialen und der Farbe des Cognis-Profilrenderers. Als Grundlage für die Farbe dient bei Konten der Benutzername und bei Gästen der generierte Anzeigename. Jitsi erhält für generierte Avatare ein PNG mit 384 × 384 Pixeln. Bei einem Gastnamen wie `Guest #854000` überspringen die Initialen das Nummernzeichen und lauten `G8`. In der Besprechung bleibt der vollständige Name sichtbar.

## Direktchats für Teilnehmer mit Konto anbieten

Der Meeting-Chat bietet Direktgespräche mit sichtbaren Teilnehmern aus dem Kontoverzeichnis an. Gäste mit Freigabelink können den Raumchat nutzen und erscheinen weder als Direktchat-Kandidaten noch sehen sie solche Kandidaten.

## Ersatznamen für Teilnehmer übersetzen

Generierte Konferenzavatare verwenden übersetzte Namen, wenn das Profil keinen Namen enthält.

## Initialisierung des Gastavatars

Die Einbettung initialisiert den Gastavatar vor dem Beitritt aus dem aktuellen Freigabeprofil. So erhalten die anderen Teilnehmenden das Bild zum aktiven Anzeigenamen.

## Commits

- [652f993](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/652f993b0a4028c55ebf7a38710bcf48dfb84dc4)
- [7ecbd10](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/7ecbd1051ae9ce5813f8801b7133ab62f3aed7b0)
- [5ba4d46](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/5ba4d46314d2a51892e6cd89925bb0c999af2c7a)
- [ce3c659](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/ce3c6592a8a805e03e02d80841fa33d3ad407ec6)
- [002f88b](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/002f88bbd0a9fe89b473e5614d6ee5d8687ba9c4)
- [0a2e133](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/0a2e133f5d700389ab19bf00a3bf8f82a37d9f70)
- [1ee3eb0](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/1ee3eb0e680ac40af6b4cee8beeb11921db50002)
- [849bff5](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/849bff5e51a201d5ac984e8f1f6f5091b0866dfd)
- [bf8a8aa](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/bf8a8aad10203c1d0c884ce17f3ea234823dff0c)
- [6db1633](https://github.com/Cognis-Labs-HQ/cognis-module-jitsi-meet/commit/6db163364c9ebe3b16b6eb52ff9a250fcb43c981)
