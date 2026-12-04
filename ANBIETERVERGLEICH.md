# Flowtomation im Vergleich zu etablierten Simulationswerkzeugen

Stand: Dezember 2026. Verglichen wurde mit verbreiteten Werkzeugen für ereignisdiskrete Prozesssimulation:

- **Allgemeine Simulationssoftware:** SIMUL8, AnyLogic, Arena, FlexSim, Simio und ProModel.
- **Prozessmodellierung mit Simulationsmodul:** Bizagi Modeler, SAP Signavio Process Manager und ARIS.

Grundlage sind die öffentlich beschriebenen Funktionsumfänge dieser Produkte, nicht deren Code oder Gestaltung.

## Funktionsvergleich

| Funktion | Etablierte Anbieter | Flowtomation |
|---|---|---|
| Ereignisdiskrete Simulation mit Warteschlangen, Arbeitsplätzen und Verteilungen | alle | ✅ |
| Animation des Ablaufs | alle | ✅ (mit Aktenstapeln und Stau-Farben) |
| Mehrere Versuche mit Konfidenzintervall | SIMUL8 (Trials), Arena, Simio, AnyLogic | ✅ |
| Aufwärmphase | alle | ✅ |
| Schichtpläne und Kalender | SIMUL8, Bizagi (Level 4), Simio, FlexSim | ✅ Dienstzeiten, Bots rund um die Uhr |
| Zeitabhängiges Aufkommen | AnyLogic, Simio, Arena | ✅ Profile nach Uhrzeit und Wochentag |
| Gepaarter Variantenvergleich (gleiche Zufallszahlen) | Arena PAN, Simio, AnyLogic | ✅ Mensch gegen Bot |
| **Kostenrechnung** (Personal, Ressourcen, je Fall) | SIMUL8, Bizagi (Level 3), Signavio, Arena | ✅ **neu** |
| **Szenario-Manager** (Varianten speichern und gemeinsam vergleichen) | SIMUL8 Scenario Manager, Arena Process Analyzer, Simio Experiments, AnyLogic Compare Runs | ✅ **neu** |
| **Parameter-Experiment und Optimierung** (Wertebereich durchrechnen, Optimum finden) | OptQuest (SIMUL8, Arena, Simio), AnyLogic Parameter Variation und Optimization, FlexSim Experimenter | ✅ **neu** (Rastersuche mit Ziel) |
| Eigene Symbole, Farben und Beschriftungen | alle | ✅ **neu** |
| **Import von BPMN 2.0 und UML-Aktivitätsdiagrammen** | Signavio, Bizagi, ARIS, Camunda Optimize (BPMN); SIMUL8 nur über Zusatzwerkzeuge | ✅ **neu in 1.1** (BPMN, XMI, PlantUML) |
| Fehler- und Nacharbeitsschleifen | alle (über Routing) | ✅ Fehlerquote mit Clearing |
| Geteilte Ressourcenpools (eine Person bedient mehrere Stationen) | SIMUL8 Resources, Arena, AnyLogic | ❌ (Idee für später) |
| Fallarten, Attribute und Prioritäten | alle | ❌ (Idee für später) |
| Verteilungsanpassung aus echten Daten | Arena Input Analyzer, Simio, FlexSim ExpertFit | ❌ |
| Datenimport aus Excel oder Process Mining | Signavio, ARIS, AnyLogic | ❌ (JSON-Import vorhanden) |
| 3D-Darstellung | FlexSim, AnyLogic, Simio | ❌ (für Verwaltungsprozesse nicht nötig) |
| Läuft ohne Installation auf dem iPhone | – | ✅ |

## Warum diese drei Funktionen

Aus den Lücken wurden die drei Funktionen gewählt, die für die Frage „Lohnt sich ein Bot statt eines Menschen?“ den größten Nutzen bringen.

1. **Kostenrechnung.** Die Durchlaufzeit allein entscheidet nicht über einen Bot-Einsatz, die Kosten gehören dazu.
   - Menschen kosten je Stunde ihrer Dienstzeit, auch im Leerlauf. Bots kosten je Monat (Lizenz, Betrieb) und je Fall (z. B. ein KI-Aufruf).
   - Ergebnis sind die Kosten je Bescheid und die Gesamtkosten.
   - Sie erscheinen überall: in der Gesamtübersicht, im Vergleich Mensch gegen Bot, im Bot-Potenzial, bei den Varianten und im Experiment.
2. **Szenario beziehungsweise Varianten-Manager.** Das ist das Kernwerkzeug der Szenarioanalyse bei SIMUL8, Arena und Simio.
   - Beliebig viele Stände des Modells lassen sich speichern, laden, umbenennen und mit denselben Zufallszahlen gemeinsam vergleichen.
   - Das Ergebnis zeigt Balkendiagramm, Konfidenzintervalle, die Differenz zum aktuellen Stand und die schnellste sowie die günstigste Variante.
3. **Parameter-Experiment mit Zielsuche.** Das ist der einfache Kern dessen, was OptQuest oder die Parameter Variation von AnyLogic leisten.
   - Ein Wert wird über einen Bereich variiert, etwa die Anzahl der Plätze, die Bearbeitungszeit, die Effizienz oder Fehlerquote eines Bots, das Aufkommen oder eine Kapazität.
   - Mit einem Ziel für die Durchlaufzeit empfiehlt Flowtomation den günstigsten Wert, der das Ziel erfüllt.
   - Diesen Wert übernimmt ein Klick ins Modell.

## Ideen für spätere Ausbaustufen

- **Geteilte Ressourcenpools:** Eine Sachbearbeiterin arbeitet an mehreren Schritten.
- **Fallarten mit eigenen Bearbeitungszeiten und Prioritäten:** z. B. einfache und komplexe Anträge.
- **Export der Ergebnisse:** als CSV oder Excel.
- **Automatische Optimierung über mehrere Parameter gleichzeitig.**
