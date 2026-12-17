# Flowtomation 1.1 – Prozesssimulation im Browser

Flowtomation simuliert Abläufe mit Eingängen, Warteschlangen, Arbeitsplätzen und Ausgängen. Der Schwerpunkt ist die Frage, ob es sich lohnt, einen Arbeitsschritt statt mit einem Menschen mit einem Bot oder einer KI zu besetzen.

**App öffnen:** https://becherarbeit-svg.github.io/flusssim/

Flowtomation ist eine eigenständige App mit eigenem Repository; die frühere Adresse unter `notizen/simulator/` leitet hierher weiter.

Auf dem iPhone die Seite in Safari öffnen, dann „Teilen“ und „Zum Home-Bildschirm“ wählen. Danach startet Flowtomation wie eine App und funktioniert auch offline.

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

## Prozessmodelle importieren (neu in 1.1)

Über **📥 Import** (oder das Menü „Datei“) lassen sich vorhandene Prozessmodelle übernehmen. Daraus entsteht ein **neues, eigenes Szenario** mit einem änderbaren Entwurf.

Unterstützte Formate:

- **BPMN 2.0** (`.bpmn`, `.xml`), zum Beispiel aus Camunda Modeler, bpmn.io, Signavio, ADONIS oder Bizagi
- **UML-Aktivitätsdiagramme als XMI** (`.xmi`, `.uml`), zum Beispiel aus Enterprise Architect, Papyrus oder MagicDraw
- **PlantUML-Aktivitätsdiagramme** (`.puml` oder als Text eingefügt)

So wird abgebildet:

| Im Modell | In Flowtomation |
|---|---|
| Startereignis / Startknoten | Eingang |
| Benutzer-, manuelle, allgemeine Aufgabe, Teilprozess | Arbeitsplatz Mensch, davor ein Korb |
| Service-, Skript-, Regel-, Sendeaufgabe (PlantUML `<<system>>`) | Arbeitsplatz Bot |
| Empfangsaufgabe, Zwischen- oder Zeitereignis | Wartezeit (Dauer aus z. B. `P14D`) |
| Exklusives / inklusives Gateway, Entscheidung | Verteilung nach Anteilen; „ja (80 %)“ wird übernommen, sonst gleich verteilt |
| Paralleles Gateway, Fork/Join | Zweige werden nacheinander bearbeitet (Hinweis im Entwurf) |
| Angeheftetes Ereignis | Alternativer Weg mit 10 % (Zeitereignis 20 %) |
| Rücksprung (Schleife) | 20 % zurück |
| Lane / Partition | Farbe des Kästchens und Rolle in der Beschreibung |
| Endereignis / Endknoten | Ausgang |

Im Import-Fenster lässt sich jeder Schritt auf Mensch, Bot oder Wartezeit umstellen, die Grafik wählen (Behörde, Allgemein, Fertigung) und das Szenario umbenennen. Alle Vereinfachungen werden als Hinweise aufgelistet. Bearbeitungszeiten und Aufkommen sind Annahmen und sollten danach am Objekt angepasst werden. Eigene Szenarien lassen sich über „Datei“ umbenennen, löschen und mit der JSON-Datei weitergeben.

## Technik

Alle Dateien liegen im Hauptverzeichnis, Bei jedem Push auf `main` kopiert ein Workflow die App in den Zweig `gh-pages`, den GitHub Pages veröffentlicht. `npm test` führt alle Tests aus.

- **Dateien:**
  - `engine.js` enthält die Simulations-Engine: ereignisdiskret, mit Kalender, Kosten und Statistik.
  - `scenarios.js` enthält die Szenarien Behörde, Fertigung und Allgemein mit ihren Beispielen.
  - `importer.js` liest BPMN, XMI und PlantUML ein und erzeugt daraus einen Modellentwurf (läuft in Node und im Browser).
  - `index.html` enthält die Oberfläche. Die App kommt ohne Abhängigkeiten aus und läuft offline als PWA (`sw.js`, `manifest.json`).
- **Tests:**
  - `node --test tests/engine.test.js` prüft die Engine, unter anderem gegen die Warteschlangentheorie (M/M/1 und Erlang-C).
  - `node --test tests/importer.test.js` prüft den Import mit Beispieldateien in `tests/fixtures/`.
  - `node tests/ui.test.js` testet die Oberfläche im Browser mit Playwright. Die Läufe decken Desktop, iPhone und den Dunkelmodus ab.
  - `node tests/sw.test.js` prüft, dass Updates trotz Browser-Cache sofort ankommen und die App offline startet.

Der Vergleich mit etablierten Anbietern und die Begründung, welche Funktionen eingebaut wurden, stehen in [ANBIETERVERGLEICH.md](ANBIETERVERGLEICH.md).
