// gereedschap/bron-formulier.js
//
// Het invulformulier "Bron toevoegen" (een GitHub-issue-formulier) en het inlezen van wat daarin is
// ingevuld. De lijsten in het formulier (gemeenten en onderwerpen) worden GEMAAKT uit gemeenten.json
// en rubrieken.json, zodat ze nooit uit de pas lopen: de workflow "Formulier bijwerken" draait dit
// script (--schrijf) zodra een van die bestanden verandert. De labels staan hier op één plek en worden
// zowel voor het maken als voor het inlezen gebruikt.
//
// Gebruik:
//   node bron-formulier.js --schrijf      schrijft .github/ISSUE_TEMPLATE/bron-toevoegen.yml
//   node bron-formulier.js --controleer   exit 1 als dat bestand niet meer klopt met de lijsten

"use strict";

const fs = require("fs");
const path = require("path");

const REPO = path.join(__dirname, "..", "..");
const FORMULIER_PAD = path.join(REPO, ".github", "ISSUE_TEMPLATE", "bron-toevoegen.yml");

const LABELS = {
  bronnen: "Urls (één per regel)",
  gemeenten: "Gemeente(n) die de bron dekt",
  soort: "Soort",
  onderwerp: "Onderwerp",
  herkomst: "Herkomst",
  opties: "Opties",
};

const ALLE_GEMEENTEN = "Hele regio (alle gemeenten)";
const GEEN_ONDERWERP = "Nog niet gekozen (zet het onderwerp per regel: url | | WON)";
const OPTIE_TWIJFEL = "Ook een twijfelgeval toevoegen (alleen nadat ik de voorbeelden heb gezien)";
const OPTIE_VERVANG = "Een bestaande bron met dezelfde url of hetzelfde id vervangen";

const SOORT_OPTIES = ["Automatisch herkennen (auto)", "Nieuws (nieuws)", "Agenda of kalender (agenda)"];
const HERKOMST_OPTIES = [
  "Nog niet bepaald: alleen kop en link (behouden)",
  "Andere redactie of aggregator: alleen kop en link (signaal)",
  "Officiële bron: de AI mag een korte tekst maken (officieel)",
  "Organisatie met eigen nieuws, bijvoorbeeld een persbericht (organisatie)",
];

const q = (tekst) => JSON.stringify(tekst); // een geldige YAML-tekst tussen aanhalingstekens

function maakFormulierTekst({ menu, rubrieken }) {
  const gemeenteOpties = [ALLE_GEMEENTEN, ...menu.map((g) => g.naam)];
  const onderwerpOpties = [GEEN_ONDERWERP, ...rubrieken.map((r) => `${r.naam} (${r.code})`)];
  const lijst = (opties) => opties.map((o) => `        - ${q(o)}`).join("\n");
  return `# Dit bestand wordt GEMAAKT door kern/gereedschap/bron-formulier.js (workflow "Formulier bijwerken"),
# uit gemeenten.json en gemeenten/zaanstad/rubrieken.json. Wijzig de lijsten daar, niet hier.
name: Bron toevoegen
description: ${q("Voeg een of meer bronnen (nieuws of agenda) toe. Een bron wordt pas toegevoegd als is bewezen dat hij werkt.")}
title: "Bron toevoegen: "
body:
  - type: markdown
    attributes:
      value: |
        Plak de urls, één per regel. Alleen jij (of een medewerker van de repo) kan dit laten uitvoeren.
        De uitkomst per bron komt als reactie onder dit issue.
  - type: textarea
    id: bronnen
    attributes:
      label: ${q(LABELS.bronnen)}
      description: ${q("Per regel mag je afwijken van de keuzes hieronder: url | gemeenten | onderwerp | herkomst | soort")}
      placeholder: ${q("https://www.voorbeeld.nl/nieuws\nhttps://www.voorbeeld.nl/agenda.xml | purmerend | WON | officieel | agenda")}
    validations:
      required: true
  - type: dropdown
    id: gemeenten
    attributes:
      label: ${q(LABELS.gemeenten)}
      description: ${q("Laat leeg als ZANP zelf een gemeente mag voorstellen (op basis van de domeinnaam en de berichten).")}
      multiple: true
      options:
${lijst(gemeenteOpties)}
  - type: dropdown
    id: soort
    attributes:
      label: ${q(LABELS.soort)}
      options:
${lijst(SOORT_OPTIES)}
      default: 0
  - type: dropdown
    id: onderwerp
    attributes:
      label: ${q(LABELS.onderwerp)}
      description: ${q("Het onderwerp (de rubriek) van de berichten. Per regel kun je een eigen onderwerp opgeven.")}
      options:
${lijst(onderwerpOpties)}
      default: 0
  - type: dropdown
    id: herkomst
    attributes:
      label: ${q(LABELS.herkomst)}
      description: ${q("Bepaalt of de AI een korte tekst mag maken. Bij twijfel: alleen kop en link.")}
      options:
${lijst(HERKOMST_OPTIES)}
      default: 0
  - type: checkboxes
    id: opties
    attributes:
      label: ${q(LABELS.opties)}
      options:
        - label: ${q(OPTIE_TWIJFEL)}
        - label: ${q(OPTIE_VERVANG)}
`;
}

// De secties van een ingevuld issue: { label: tekst }. GitHub zet elke vraag onder "### Label".
function leesSecties(body) {
  const secties = {};
  const delen = String(body || "").replace(/\r\n/g, "\n").split(/^### +(.+?)\s*$/m);
  for (let i = 1; i < delen.length; i += 2) secties[delen[i].trim()] = (delen[i + 1] || "").trim();
  return secties;
}

const isLeeg = (tekst) => !tekst || /^(_no response_|none|geen)$/i.test(tekst.trim());

function laatsteHaakje(tekst, toegestaan) {
  const m = String(tekst || "").match(/\(([^()]+)\)\s*$/);
  return m && (!toegestaan || toegestaan.includes(m[1])) ? m[1] : null;
}

// Leest een ingevuld issue. Geeft { tekst, standaard: { gemeenten, rubriek, herkomst, soort }, vervang,
// accepteerTwijfel, fouten }. standaard geldt voor regels die zelf niets opgeven.
function leesIssue(body, { menu = [] } = {}) {
  const sec = leesSecties(body);
  const fouten = [];

  let gemeenten = null;
  if (!isLeeg(sec[LABELS.gemeenten])) {
    const lijst = [];
    for (const naam of sec[LABELS.gemeenten].split(",").map((x) => x.trim()).filter(Boolean)) {
      if (naam === ALLE_GEMEENTEN) {
        lijst.length = 0;
        lijst.push("*");
        break;
      }
      const g = menu.find((m) => m.naam.toLowerCase() === naam.toLowerCase());
      if (g) lijst.push(g.id);
      else fouten.push(`gemeente "${naam}" staat niet (meer) in het gemeentemenu`);
    }
    gemeenten = lijst.length ? lijst : null;
  }

  const onderwerp = isLeeg(sec[LABELS.onderwerp]) || sec[LABELS.onderwerp] === GEEN_ONDERWERP ? null : laatsteHaakje(sec[LABELS.onderwerp]);
  const herkomst = laatsteHaakje(sec[LABELS.herkomst], ["behouden", "signaal", "officieel", "organisatie"]);
  const soort = laatsteHaakje(sec[LABELS.soort], ["auto", "nieuws", "agenda"]);
  const opties = sec[LABELS.opties] || "";
  const aangevinkt = (label) => new RegExp(`^- \\[[xX]\\] ${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "m").test(opties);

  return {
    tekst: isLeeg(sec[LABELS.bronnen]) ? "" : sec[LABELS.bronnen],
    standaard: { gemeenten, rubriek: onderwerp, herkomst, soort },
    accepteerTwijfel: aangevinkt(OPTIE_TWIJFEL),
    vervang: aangevinkt(OPTIE_VERVANG),
    fouten,
  };
}

function main() {
  const gemeenten = require("../basis/gemeenten");
  const rubrieken = require("../basis/rubrieken");
  const tekst = maakFormulierTekst({ menu: gemeenten.gemeentenMenu(), rubrieken: rubrieken.RUBRIEKEN });
  const modus = process.argv[2];
  if (modus === "--schrijf") {
    const huidig = fs.existsSync(FORMULIER_PAD) ? fs.readFileSync(FORMULIER_PAD, "utf-8") : null;
    if (huidig === tekst) return console.log("Het formulier klopt al met de lijsten; niets veranderd.");
    fs.mkdirSync(path.dirname(FORMULIER_PAD), { recursive: true });
    fs.writeFileSync(FORMULIER_PAD, tekst, "utf-8");
    return console.log(`Formulier geschreven: ${path.relative(REPO, FORMULIER_PAD)}`);
  }
  if (modus === "--controleer") {
    const huidig = fs.existsSync(FORMULIER_PAD) ? fs.readFileSync(FORMULIER_PAD, "utf-8") : null;
    if (huidig === tekst) return console.log("✓ Het formulier klopt met gemeenten.json en rubrieken.json.");
    console.error("✗ .github/ISSUE_TEMPLATE/bron-toevoegen.yml klopt niet meer met gemeenten.json en rubrieken.json. Start de workflow \"Formulier bijwerken\".");
    process.exit(1);
  }
  console.error("Gebruik: node bron-formulier.js --schrijf | --controleer");
  process.exit(1);
}

if (require.main === module) main();

module.exports = {
  LABELS,
  ALLE_GEMEENTEN,
  GEEN_ONDERWERP,
  OPTIE_TWIJFEL,
  OPTIE_VERVANG,
  SOORT_OPTIES,
  HERKOMST_OPTIES,
  FORMULIER_PAD,
  maakFormulierTekst,
  leesSecties,
  leesIssue,
};
