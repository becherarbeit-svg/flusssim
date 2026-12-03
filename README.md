# FlussSim 1.0 – Prozesssimulation im Browser

FlussSim simuliert Abläufe mit Eingängen, Warteschlangen, Arbeitsplätzen und Ausgängen. Der Schwerpunkt ist die Frage, ob es sich lohnt, einen Arbeitsschritt statt mit einem Menschen mit einem Bot oder einer KI zu besetzen.

**App öffnen:** https://becherarbeit-svg.github.io/flusssim/

FlussSim ist eine eigenständige App mit eigenem Repository; die frühere Adresse unter `notizen/simulator/` leitet hierher weiter.

Auf dem iPhone die Seite in Safari öffnen, dann „Teilen“ und „Zum Home-Bildschirm“ wählen. Danach startet FlussSim wie eine App und funktioniert auch offline.

## Bedienung in Kürze

| Ich möchte … | So geht's |
|---|---|
| den Ablauf sehen | ▶ Start. Aktenstapel über den Körben zeigen Staus. |
| sofort Zahlen | ⏩ Ergebnis, oder 🎲 Versuche für Mittelwerte mit Konfidenzintervall |
| Mensch gegen Bot tauschen | „⇄ Bot“ oder „⇄ Mensch“ am Arbeitsplatz antippen |
| wissen, ob sich ein Bot lohnt | Arbeitsplatz antippen und „⚖ Mensch vs. Bot vergleichen“ (Zeit und Kosten) |
| alle Arbeitsplätze prüfen | 🔍 Bot-Potenzial |
| Stände vergleichen | 🗂 Varianten: Stand speichern, umbauen, erneut speichern, dann „⚖ vergleichen“ |
| das Optimum finden | 🧪 Experiment: Objekt, Wert und Bereich wählen, optional ein Ziel für die Durchlaufzeit |
| Kosten hinterlegen | Arbeitsplatz antippen und den Abschnitt „Kosten“ ausfüllen (€ je Stunde, € je Monat für Bots, € je Fall) |
| Kästchen gestalten | Objekt antippen und „🎨 Darstellung & Texte“ öffnen. Dort gibt es Symbol, Emoji, Farbe, Untertitel und Notiz. |
| Pfeile beschriften | Pfeil antippen und „Beschriftung“ eintragen |
| eigene Begriffe | Hintergrund antippen und unter „Begriffe“ z. B. „Fälle heißen: Vorgänge“ eintragen |
| Dienstzeiten und Aufkommen einstellen | „Kalender & Dienstzeiten“ in der Übersicht, das Aufkommensprofil am Eingang |
| Fehler von Bots abbilden | Bot antippen und die Fehlerquote einstellen. Die Klärfälle gehen ins Clearing. |
| Modell sichern oder teilen | Datei, dann Exportieren oder Importieren (JSON, inklusive Varianten) |

## Technik

Alle Dateien liegen im Hauptverzeichnis, GitHub Pages veröffentlicht den Zweig `main` direkt. `npm test` führt alle Tests aus.

- **Dateien:**
  - `engine.js` enthält die Simulations-Engine: ereignisdiskret, mit Kalender, Kosten und Statistik.
  - `scenarios.js` enthält die Szenarien Behörde, Fertigung und Allgemein mit ihren Beispielen.
  - `index.html` enthält die Oberfläche. Die App kommt ohne Abhängigkeiten aus und läuft offline als PWA (`sw.js`, `manifest.json`).
- **Tests:**
  - `node --test tests/engine.test.js` prüft die Engine, unter anderem gegen die Warteschlangentheorie (M/M/1 und Erlang-C).
  - `node tests/ui.test.js` testet die Oberfläche im Browser mit Playwright. Die Läufe decken Desktop, iPhone und den Dunkelmodus ab.
  - `node tests/sw.test.js` prüft, dass Updates trotz Browser-Cache sofort ankommen und die App offline startet.

Der Vergleich mit etablierten Anbietern und die Begründung, welche Funktionen eingebaut wurden, stehen in [ANBIETERVERGLEICH.md](ANBIETERVERGLEICH.md).
