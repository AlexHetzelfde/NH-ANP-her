# gemeenten/

Hier staat per gemeente WAT er opgehaald wordt. De code staat in `kern/` en is voor alle
gemeenten hetzelfde. Alleen `kern/basis/gemeenten.js` weet hoe deze map is ingedeeld.

```
gemeenten/
  _regio/               bronnen die voor meerdere gemeenten gelden
    nieuws.json
    rubrieken.json
  zaanstad/
    gemeente.json       naam, plaatsen, iBabs-adres, bronvolgorde
    nieuws.json         nieuwsbronnen
    agenda.json         kalenderbronnen
    signalering.json    Orkaan (scrapers) en Rodi, Zaanstad.nieuws (bewijs)
    rubrieken.json      instellingen per bron + de lijst met rubrieken (tags)
    GESCHIEDENIS.md     welke bronnen er zijn gekomen en gegaan
```

Een map die met een underscore begint telt niet als gemeente. Een run neemt de bronnen van de
gemeente en van `_regio` mee. Velden die met een underscore beginnen (`_uitleg`, `_opmerking`) zijn
toelichting voor mensen en worden bij het inlezen weggelaten. Ze mogen overal staan.

## Welk bestand waarvoor

- **Nieuws van een site toevoegen?** `nieuws.json`, via "Bron toevoegen" (zie hieronder) of met de hand.
  Staat de bron voor meerdere gemeenten (provincie, veiligheidsregio, ...), zet hem dan in
  `_regio/nieuws.json`.
- **Agenda?** `agenda.json`, bronnen met `soort: "agenda"`: die leveren agendapunten.
- **Een medium dat alleen bewijs van aandacht levert?** `signalering.json`. Onder `bewijs` (Rodi,
  Zaanstad.nieuws) wordt het alleen door `signalering/bewijs.js` bekeken en wordt het geen bericht.
  Onder `scrapers` (De Orkaan) wordt het als gewone bron opgehaald; met `alleenAgenda: true` komen de
  artikelen nooit als nieuwsbericht in de nieuwsdienst, alleen als agendapunten en termijnen.
- **Een bron weghalen?** Zie "Een bron verwijderen" hieronder; met de hand kan ook, maar dan moet je de
  bron, zijn regel in `rubrieken.json`, zijn koppeling in `gemeenten.json` en zijn plek in `bronvolgorde`
  alle vier schonen.
- **Een bron met een eigen scraper** (moties, camera, stroomstoringen, ...) staat gewoon in
  `nieuws.json`; het `type` verwijst naar een bestand in `kern/scrapers/`. "Bron herstellen" en de
  bronvalidatie laten zulke bronnen met rust (`EIGEN_SCRAPER_TYPES` in `kern/basis/gemeenten.js`).
- **Elke bron heeft ook een regel in `rubrieken.json`** (tag, herkomst, prioriteit), in dezelfde map
  als de bron. `node gereedschap/valideer-rubrieken.js` (in `kern/`) meldt het als die ontbreekt.

## Bronnen toevoegen (een of meer tegelijk)

Gebruik de knop **+** bovenin de website (of open een issue met het formulier "Bron toevoegen" op
GitHub). Je plakt een of meer urls, kiest eventueel gemeente(n), onderwerp, herkomst en soort, en tikt
op GitHub op "Submit new issue". De workflow `bron-toevoegen.yml` bewijst per bron dat hij werkt en
voegt hem dan toe, een voor een. De uitkomst per bron komt als reactie onder het issue. Voor een enkele
url kan het ook handmatig vanuit de Actions-tab.

Waar de bron terechtkomt (`kern/gereedschap/voeg-bron-toe.js`):

| Keuze | Bestand | Koppeling in `gemeenten.json` |
|---|---|---|
| Precies één gemeente, en die heeft een eigen map | `gemeenten/<id>/nieuws.json` of `agenda.json` | die gemeente |
| Meerdere gemeenten of "hele regio" | `gemeenten/_regio/nieuws.json` of `agenda.json` | die gemeenten, of `"*"` |
| Eén gemeente zonder eigen map (nu alles behalve Zaanstad) | `gemeenten/_regio/...` | die gemeente |
| Niets gekozen en ZANP herkent geen gemeente | `gemeenten/_regio/...` | geen (de berichten staan bij "Alles") |

- Zonder gekozen gemeente stelt ZANP er zelf een voor: eerst op de domeinnaam (purmerend.nl), dan op de
  plaatsnamen in de berichten waarmee de bron is bewezen (`kern/gereedschap/dekking.js`).
- Waarom `_regio` voor een gemeente zonder eigen map? Een run haalt `_regio` altijd mee. Een bron in een
  map waar nog geen run voor draait, zou stil nooit worden opgehaald.
- De instellingen van de bron (onderwerp, herkomst, prioriteit) komen in `rubrieken.json` van dezelfde
  map; de koppeling aan de gemeente(n) in `gemeenten.json` onder `bronnen`.
- De lijsten in het formulier (gemeenten, onderwerpen) worden gemaakt uit `gemeenten.json` en
  `rubrieken.json` door de workflow "Formulier bijwerken". Wijzig die lijsten dus daar, niet in
  `.github/ISSUE_TEMPLATE/bron-toevoegen.yml`.
- De AI bij het toevoegen is Flash-Lite (`GEMINI_MODELLEN` in de workflow), niet Flash.

### Voorbeeldartikel: de tekst van de berichten

De url van een lijstpagina geeft de koppen en links. Wil je dat ook de tekst van elk bericht of
kalenderitem wordt opgehaald (voor de samenvatting en de agendapunten), geef dan bij de bron één los
artikel of kalenderitem van dezelfde site op als voorbeeld:

```
https://www.voorbeeld.nl/nieuws | | WON | | | | https://www.voorbeeld.nl/nieuws/een-artikel
```

Dat is het zevende veld van een regel (in de popup: "Voorbeeldartikel"; in de handmatige workflow: `voorbeeld`).
ZANP leest daaruit af waar de tekst staat (`detailSelector`, geen AI-verzoek) en controleert dat op andere
berichten van de bron. Werkt dat niet, dan wordt er niets toegevoegd en staat in de uitkomst waarom; kies
dan een ander voorbeeld of laat het weg (dan geldt de algemene tekstherkenning). Bij een feed hoeft het niet.
Staat de bron er al en werkt hij, dan wordt alleen de `detailSelector` bijgewerkt (uitkomst "bijgewerkt").

## Een bron verwijderen

Open het formulier "Bron verwijderen" op GitHub (of gebruik de link onderaan de popup), kies de bron(nen) en
bevestig. Er wordt **niets direct verwijderd**: de workflow `bron-verwijderen.yml` maakt een pull request
(branch `verwijder/...`). Pas na "Merge" is de bron weg; sluit je de pull request, dan is er niets gebeurd.
Voor één bron kan het ook handmatig vanuit de Actions-tab met het bron-id.

Wat er verdwijnt: de bron uit `nieuws.json` of `agenda.json`, zijn regel in `rubrieken.json`, zijn koppeling
in `gemeenten.json` en zijn plek in `bronvolgorde`. De oude berichten in `data/` blijven staan; berichten
van een bron die er niet meer is krijgen de standaardinstellingen (zonder tag, alleen kop en link).

Wat niet kan (de uitkomst zegt waarom): bronnen met een eigen scraper, bronnen uit `signalering.json` en
bronnen die de code zelf bij naam noemt (bijvoorbeeld `bekendmakingen`). Die staan ook niet in de lijst
van het formulier.

Eenmalig nodig voor de pull requests: Settings > Actions > General > "Allow GitHub Actions to create and
approve pull requests". Staat dat uit, dan staat de wijziging klaar op de branch en wijst de reactie onder
het issue naar de link om de pull request zelf te openen.

## De volgorde van de bronnen

`bronvolgorde` in `gemeente.json` bepaalt de volgorde waarin de bronnen in een run staan. Dat
doet ertoe: staat hetzelfde bericht (dezelfde url) in twee bronnen, dan wint de bron die eerder in
de lijst staat. Bronnen die er niet in staan komen daarna, in de volgorde van de bestanden. Een
bron die je toevoegt hoeft dus niet in `bronvolgorde`, tenzij hij boven een andere moet winnen.

## Een gemeente toevoegen

Maak `gemeenten/<id>/` met `gemeente.json` (naam, plaatsen, iBabs-adres, bronvolgorde), `nieuws.json`
en `rubrieken.json`. Zie "Wat nog NIET per gemeente is" in `docs/ARCHITECTUUR.md` voor wat daarna nog
nagelopen moet worden. De tests (`kern/tests/gemeenten.test.js`) laten zien dat een tweede gemeente
wordt opgepikt samen met `_regio`, zonder dat Zaanstad verandert.

Zodra een gemeente een eigen map heeft, komen nieuwe bronnen voor alleen die gemeente daar terecht
("Bron toevoegen" ziet dat vanzelf aan `gemeente.json`). Bronnen die er al in `_regio` stonden blijven
daar; verplaatsen kan met de hand (bron en rubrieken-regel mee, de koppeling in `gemeenten.json`
blijft gelijk).
