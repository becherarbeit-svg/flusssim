# Flowtomation 1.4 – Prozesssimulation im Browser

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
| ein eigenes Szenario anlegen | ✨ Neues Szenario: selbst bauen, aus BPMN übernehmen oder aus einer Beschreibung von einer KI erstellen lassen |
| eigene Begriffe, Symbole und Farben | im eigenen Szenario „⚙ Szenario bearbeiten“; in den fertigen Szenarien Hintergrund antippen und unter „Begriffe“ eintragen |
| große Symbole statt Kästchen | Hintergrund antippen, unter „Darstellung“ auf „◯ Symbole“ stellen. Ein Arbeitsplatz zeigt dann einen Menschen oder einen Roboter. |
| eigenes Bild für die Fälle | Hintergrund antippen, „Fälle sehen aus wie“: Emoji wählen oder eigenes Bild hochladen |
| Wege zwischen Schritten (Auto, Förderband …) | Pfeil antippen, unter „Strecke“ Verkehrsmittel, Entfernung, Fahrzeuge und Kosten je km eintragen |
| Karte oder Lageplan hinterlegen | Hintergrund antippen, „Hintergrund und Entfernungen“: Karte (OpenStreetMap) mit Ortssuche oder eigenes Bild mit Bildbreite in Metern |
| Zwischen- und Endprodukte | Hintergrund antippen, „Produkte“ anlegen; am Eingang „Startet als“, am Arbeitsplatz „Ergebnis dieses Schritts“, am Pfeil „＋ Zusatz-Ausgabe“ |
| Dienstzeiten und Aufkommen einstellen | „Kalender & Dienstzeiten“ in der Übersicht, das Aufkommensprofil am Eingang |
| Fehler von Bots abbilden | Bot antippen und die Fehlerquote einstellen. Die Klärfälle gehen ins Clearing. |
| Modell sichern oder teilen | Datei, dann Exportieren oder Importieren (JSON, inklusive Varianten) |

## Szenario „Betrugs-Roundtrip“ (neu in 1.4)

Ein Analyse-Szenario aus Sicht der Behörden. Eine organisierte Gruppe fährt jeden Montag mit einem Bus (40 Personen) von Rumänien nach München, Berlin und Düsseldorf und wieder zurück. Das Modell liegt auf einer OpenStreetMap-Karte, die Busstrecken haben echte Entfernungen.

- **Fälle sind Personen.** In jeder Stadt gehen sie zu Anlaufstellen: Baustelle (Schwarzarbeit, kurze Anstellung), Arbeitsagentur (Arbeitslosmeldung danach), Familienkasse (Kindergeld mit gefälschter Urkunde), Arztpraxis (erschlichene Rezepte für Medikamente und Hilfsmittel) und Geschäfte (Diebstahl).
- **Ergebnis ist Geld.** Jede Anlaufstelle gibt Geld (💶, je etwa 500 €), Rezepte oder Ware aus. Rezepte und Ware werden in „Einlösen & Verkaufen“ zu Geld. Das Geld fährt im Bus mit und landet in der „Kasse der Bande“ in Rumänien.
- **Aufdeckung:** An jeder Anlaufstelle fällt ein Teil der Personen auf und geht in die Ermittlung der Stadt. Wer früh auffällt, fährt nicht weiter und richtet in den nächsten Städten keinen Schaden mehr an.
- **Mensch gegen Bot:** Die Variante „Bot-Datenabgleich“ (unter 🗂 Varianten) besetzt Familienkasse und Arbeitsagentur mit einem Bot, der Daten abgleicht, und nimmt höhere Aufdeckungsquoten an. Der Vergleich zeigt Zeit, Kosten und die Menge an Geld und Verfahren je Variante.

Alle Zahlen sind Annahmen zum Ausprobieren und lassen sich an jedem Objekt ändern. Das Modell bleibt auf der Ebene der Abläufe und beschreibt keine Vorgehensweisen.

## Darstellung, Strecken und Produkte (seit 1.3)

- **Symbole statt Kästchen:** Jedes Objekt wird als großes Symbol mit dem Namen darunter gezeigt. Wird ein Arbeitsplatz mit „⇄“ getauscht, wechselt das Bild vom Menschen zum Roboter. Im eigenen Szenario lässt sich der Stil fest einstellen, und für jeden Baustein und für die Fälle kann ein eigenes Bild hochgeladen werden.
- **Strecken:** Jede Verbindung kann ein Weg sein (zu Fuß, Fahrrad, Auto, LKW, Bus, Gabelstapler, Förderband, Post/Kurier, Datenleitung). Aus Entfernung und Geschwindigkeit ergibt sich die Fahrzeit. Mit begrenzten Fahrzeugen und Rückfahrt wird der Transport selbst zum möglichen Engpass. Kosten je km gehen in die Kosten ein. In der Animation fahren die Fahrzeuge über die Pfeile.
- **Karte und Lageplan:** Als Hintergrund dient eine OpenStreetMap-Karte (mit Ortssuche) oder ein eigenes Bild, z. B. ein Hallenplan. Ist bei einer Strecke „Entfernung aus der Karte“ angekreuzt, misst Flowtomation die Entfernung aus der Lage der Objekte (Luftlinie mal Umwegfaktor).
- **Produkte:** Zwischen- und Endprodukte (physisch, Daten, Dokument, Bescheid, Person, Geld …) mit eigenem Symbol. Ein Eingang startet mit einem Produkt, ein Arbeitsplatz macht ein anderes daraus, und eine „Zusatz-Ausgabe“ erzeugt bei jedem Abschluss weitere Objekte, z. B. einen Datensatz fürs Register. Die Auswertung zählt jedes Produkt mit Durchlaufzeit. Die Fälle zeigen in Stapeln und Animation das Symbol ihres Produkts.

## Eigene Szenarien (seit 1.2)

Neben Behörde, Fertigung und Allgemein lassen sich beliebig viele eigene Szenarien anlegen, über **✨ Neues Szenario** oder in der Szenario-Auswahl über „＋ Neues Szenario …“. Ein eigenes Szenario hat:

- **eigene Begriffe:** wie ein Fall heißt (Einzahl und Mehrzahl), wie Eingang, Warteschlange, Arbeitsplatz und Ausgang heißen und wie Mensch, Bot und Wartezeit heißen
- **eigene Symbole und Farben** für jeden Baustein (Eingang, Warteschlange, Mensch, Bot, Wartezeit, Clearing, Ausgang), aus den Grafiken oder als Emoji
- **einen Grafik-Stil** (Behörde mit Akten und Körben, Fertigung oder Allgemein)
- **Kosten-Vorgaben** für neue Arbeitsplätze
- **ein eigenes Beispielmodell**, das sich jederzeit wieder laden lässt

Es gibt drei Wege:

1. **Selbst bauen.** Name, Grafik-Stil und Startpunkt wählen (kleiner Startablauf, leere Fläche, Kopie des aktuellen Modells oder eine der Vorlagen). Danach Begriffe und Symbole im Szenario-Editor festlegen und den Ablauf mit den ＋-Knöpfen bauen.
2. **Aus einem BPMN-Modell.** Siehe nächster Abschnitt.
3. **Aus einer Beschreibung.** Den Ablauf in eigenen Worten beschreiben. Flowtomation baut daraus einen Prompt. Diesen kopierst du in eine KI (oder öffnest ihn direkt in Claude). Die Antwort der KI (ein JSON im Format `flowtomation-szenario`) fügst du wieder ein. Flowtomation ergänzt Körbe vor den Arbeitsplätzen, ein Clearing für Bot-Fehler, Dienstzeiten und das Layout und zeigt Hinweise, wo es Angaben ergänzen musste. Die Antwort kann auch als `.json`-Datei über „Datei → Importieren (JSON)“ eingelesen werden.

Warum ein Prompt zum Kopieren und keine eingebaute KI: Flowtomation hat keinen Server. Eine eingebaute KI bräuchte einen API-Schlüssel, der dann im Browser gespeichert wäre und mit dem jede Nutzung Geld kostet. Mit der Kopiervorlage funktioniert es mit jeder KI und jedem Abo, ohne Schlüssel und ohne Kosten in der App. Die Beschreibung verlässt das Gerät nur, wenn man sie selbst einfügt.

Eigene Szenarien werden im Browser gespeichert. Über „⚙ Szenario bearbeiten → Szenario exportieren“ entsteht eine JSON-Datei mit Szenario, Modell und Varianten, die sich auf einem anderen Gerät wieder einlesen lässt.

## Prozessmodelle importieren (seit 1.1)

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
  - `baukasten.js` enthält den Szenario-Baukasten: eigene Szenarien prüfen, Prompt-Vorlage und Umwandlung der KI-Antwort in ein Modell.
  - `scenarios.js` enthält die Szenarien Behörde, Fertigung, Allgemein und Betrugs-Roundtrip mit ihren Beispielen.
  - `importer.js` liest BPMN, XMI und PlantUML ein und erzeugt daraus einen Modellentwurf (läuft in Node und im Browser).
  - `index.html` enthält die Oberfläche. Die App kommt ohne Abhängigkeiten aus und läuft offline als PWA (`sw.js`, `manifest.json`).
- **Tests:**
  - `node --test tests/engine.test.js` prüft die Engine, unter anderem gegen die Warteschlangentheorie (M/M/1 und Erlang-C).
  - `node --test tests/importer.test.js` prüft den Import mit Beispieldateien in `tests/fixtures/`.
  - `node --test tests/strecken.test.js` prüft Strecken (Fahrzeit, Fahrzeuge, Rückfahrt, Kosten) sowie Produkte und Zusatz-Ausgaben.
  - `node --test tests/baukasten.test.js` prüft den Szenario-Baukasten: Bereinigung, Prompt, KI-Antworten mit Lücken und Fehlern.
  - `node tests/ui.test.js` testet die Oberfläche im Browser mit Playwright. Die Läufe decken Desktop, iPhone und den Dunkelmodus ab.
  - `node tests/sw.test.js` prüft, dass Updates trotz Browser-Cache sofort ankommen und die App offline startet.

Der Vergleich mit etablierten Anbietern und die Begründung, welche Funktionen eingebaut wurden, stehen in [ANBIETERVERGLEICH.md](ANBIETERVERGLEICH.md).
