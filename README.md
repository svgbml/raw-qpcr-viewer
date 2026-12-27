# qPCR-kijker

Opent `.eds`-bestanden van QuantStudio, ViiA 7, 7500 en StepOne in je browser, zonder de software van het apparaat. Je ziet de plaat, de curves, de smeltcurves en de Cq-waarden, en kunt ze opslaan.

*English: opens .eds files from QuantStudio, ViiA 7, 7500 and StepOne qPCR instruments in your browser, without the instrument software. Use the English button at the top right.*

## Gebruiken

1. Download `Raw-Qpcr-Viewer.html` bij [Releases](../../releases/latest).
2. Dubbelklik op het bestand. Het opent in je browser.
3. Sleep een `.eds`-bestand in het venster.

Installeren is niet nodig. Op het startscherm staat een verzonnen voorbeeld.

## Wat het kan

- De plaat tonen met in elk putje de eigen curve. Kies putjes door te klikken, te slepen of met het toetsenbord.
- Grafieken van ΔRn, Rn, het ruwe signaal per kleurstof en de smeltcurve, lineair of logaritmisch.
- Per putje de Cq die de software van het apparaat heeft opgeslagen, met daarnaast een eigen berekening.
- De Cq berekenen als er geen resultaten in het bestand staan, met een drempel die je kunt aanpassen.
- Gemiddelde en SD van herhalingen, en helling, efficiëntie en R² van de standaardreeks.
- Tabellen opslaan als CSV en de grafiek als SVG of PNG.

## Internet en updates

Je bestanden blijven op je eigen computer. Zodra je een bestand opent, blokkeert de browser elke verbinding. Het kijkt hoogstens één keer per dag bij GitHub of er een nieuwe versie is; uitzetten kan bij *Uitleg*. Met *Bijwerken* vervangt het zichzelf in Chrome en Edge. In andere browsers download je zo het nieuwe bestand.

## Waar je op moet letten

- Bedoeld voor studie en controle, niet gevalideerd voor diagnostiek of zaakonderzoek.
- Relatieve expressie (ΔΔCq) en genotypen berekent het niet.
- Als de drempel uit de opgeslagen Cq-waarden is afgeleid, is "Cq berekend" geen onafhankelijke controle.
- Staan er geen resultaten in het bestand, dan ligt de Cq door de eigen basislijn vaak iets later. In het verzonnen voorbeeld is dat mediaan 0,07 en hoogstens 0,16 cyclus. De regel voor de basislijn is gekozen op dezelfde bestanden als waarmee is getest.

### Getest

Met openbare bestanden van de 7500, StepOne, StepOnePlus, ViiA 7, QuantStudio 3/5 en QuantStudio 7 Pro:

- **Uitlezen:** bij drie runs (ViiA 7, QuantStudio 3/5 en StepOnePlus, samen 338 resultaten) kwamen monster, Cq en "geen Cq" overal overeen met de Excel-export van de software. Gemiddelde, SD en Tm verschilden minder dan 0,00001.
- **Eigen berekening** met de ΔRn uit het bestand, vergeleken met de opgeslagen Cq: mediaan 0,005 tot 0,03 cyclus verschil op de 7500, ViiA 7, QuantStudio 3/5 en 7 Pro. Op de StepOnePlus was dat ongeveer 0,06. In één StepOnePlus-run met ruis hadden 11 putjes maar in één van de twee een Cq en was het grootste verschil 21 cycli.
- **Eigen basislijn** met dezelfde drempel: mediaan 0,02 tot 0,06 cyclus verschil, maar 0,8 tot 1 cyclus bij twee StepOne-runs. Mogelijk was de basislijn daar met de hand ingesteld.

Niet getest: smeltcurves uit Design & Analysis 2, de 12K Flex, OpenArray, Firefox en Safari, en het bijwerken via een echte release.

## Bronnen

- Opbouw van het bestand: [openreadout](https://github.com/openreadout/openreadout), [qslib](https://github.com/cgevans/qslib) en [RDML voor R](https://github.com/PCRuniversum/RDML). De code hier is los daarvan geschreven.
- Testbestanden van Figshare: [21202280](https://doi.org/10.6084/m9.figshare.21202280), [32706510](https://doi.org/10.6084/m9.figshare.32706510), [33281016](https://doi.org/10.6084/m9.figshare.33281016), [30833918](https://doi.org/10.6084/m9.figshare.30833918), [31398882](https://doi.org/10.6084/m9.figshare.31398882), [14977929](https://doi.org/10.6084/m9.figshare.14977929), [29533607](https://doi.org/10.6084/m9.figshare.29533607), [21205928](https://doi.org/10.6084/m9.figshare.21205928), [21205784](https://doi.org/10.6084/m9.figshare.21205784), [30581381](https://doi.org/10.6084/m9.figshare.30581381). Ze staan niet in deze repository.

## Voor ontwikkelaars

Het programma is JavaScript in één HTML-bestand, omdat het zo zonder installatie opent op een schoolcomputer en de browser het internet kan blokkeren zodra er een bestand open is. Er zijn geen dependencies. `eds.js` leest het bestand, `calc.js` bevat het rekenwerk, `figure.js` tekent de grafiek, `app.js` is de interface, `text.js` de teksten en `example.js` het verzonnen voorbeeld. `style.css` bepaalt het uiterlijk. De bestanden die met `kit` beginnen zijn in elke tool uit [tool-starter](https://github.com/svgbml/tool-starter) hetzelfde.

```
node --test       # tests
node build.js     # maakt dist/Raw-Qpcr-Viewer.html
node look.js      # opent het programma in een browser en maakt schermafbeeldingen (heeft Playwright nodig)
```

Nieuwe versie uitbrengen: verhoog `version` in `tool.js` en start bij *Actions* de workflow *Release*. Die maakt de release en zet het programma op de branch `program`, waar de updater kijkt. De updater werkt alleen als de repository openbaar is.
