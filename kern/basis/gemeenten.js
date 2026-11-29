// kern/basis/gemeenten.js
//
// De ENIGE plek die weet hoe de map gemeenten/ in elkaar zit en waar de data van een
// gemeente staat. Alle andere code vraagt het hier.
//
//   gemeenten/<id>/gemeente.json    naam, plaatsen, iBabs-adres, bronvolgorde
//   gemeenten/<id>/nieuws.json      nieuwsbronnen   { bronnen: [...] }
//   gemeenten/<id>/agenda.json      kalenderbronnen { bronnen: [...] }
//   gemeenten/<id>/signalering.json { scrapers: [...], bewijs: [...] }
//   gemeenten/<id>/rubrieken.json   de ZANP-instellingen per bron
//   gemeenten/_regio/               bronnen die voor meerdere gemeenten gelden; zelfde
//                                   bestanden, zonder gemeente.json
//   data/<id>/                      wat de run voor die gemeente schrijft
//   gemeenten.json (repo-root)      het menu van de website: gemeenten, plaatsen en "bronnen": welke
//                                   bron bij welke gemeente(n) hoort ("*" = alle gemeenten)
//
// Een run draait voor EEN gemeente: de bronnen van die gemeente plus die van _regio.
// Een map die met een underscore begint telt niet als gemeente. Velden die met een
// underscore beginnen (_uitleg, _opmerking) zijn toelichting voor mensen en worden bij
// het inlezen weggelaten.

"use strict";

const fs = require("fs");
const path = require("path");

const REPO = path.join(__dirname, "..", "..");
const GEMEENTEN_MAP = process.env.ZANP_GEMEENTEN_DIR || path.join(REPO, "gemeenten");
const DATA_ROOT = path.join(REPO, "data");
const REGIO = "_regio";

// Het menubestand van de website. ZANP_DEKKING_BESTAND bestaat alleen voor de tests.
const DEKKING_BESTAND = process.env.ZANP_DEKKING_BESTAND || path.join(REPO, "gemeenten.json");

// Voor welke gemeente een run draait en waarop "Bron toevoegen/herstellen" werken.
const STANDAARD_GEMEENTE = process.env.ZANP_GEMEENTE || "zaanstad";

// Bronnen met een eigen scraper of eigen verwerking. "Bron herstellen" en de bronvalidatie
// laten deze met rust: die zijn geen standaard recept dat een AI kan verbeteren.
const EIGEN_SCRAPER_TYPES = new Set(["ibabs-dashboard", "moties", "schriftelijke-vragen", "camera", "stroomstoringen", "ted", "tenderned"]);

function gemeenteIds() {
  if (!fs.existsSync(GEMEENTEN_MAP)) return [];
  return fs
    .readdirSync(GEMEENTEN_MAP, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith("_") && !e.name.startsWith("."))
    .map((e) => e.name)
    .sort();
}

const pad = (id, bestand) => path.join(GEMEENTEN_MAP, id, bestand);

// Leest een JSON-bestand van een gemeente (of van _regio). Bestaat het niet: null.
function leesJson(id, bestand) {
  const p = pad(id, bestand);
  if (!fs.existsSync(p)) return null;
  try {
    return JSON.parse(fs.readFileSync(p, "utf-8"));
  } catch (fout) {
    throw new Error(`gemeenten/${id}/${bestand} is geen geldig JSON: ${fout.message}`);
  }
}

function schoon(bron) {
  const uit = {};
  for (const [k, v] of Object.entries(bron)) if (!k.startsWith("_")) uit[k] = v;
  return uit;
}
const lijst = (doc, sleutel) => (doc && Array.isArray(doc[sleutel]) ? doc[sleutel].map(schoon) : []);

// gemeente.json van een gemeente, zonder de toelichting.
function gemeente(id = STANDAARD_GEMEENTE) {
  const doc = leesJson(id, "gemeente.json");
  if (!doc) throw new Error(`gemeenten/${id}/gemeente.json ontbreekt`);
  return schoon(doc);
}

// De map waar de run van deze gemeente zijn gegevens schrijft. ZANP_DATA_DIR bestaat voor
// de tests en voor proefruns en wijst dan rechtstreeks naar die map.
function dataMap(id = STANDAARD_GEMEENTE) {
  return process.env.ZANP_DATA_DIR || path.join(DATA_ROOT, id);
}

// De mappen waaruit een run van deze gemeente zijn bronnen haalt: de gemeente zelf en _regio.
function bronMappen(id) {
  return [id, REGIO].filter((m, i) => i === 0 || (m !== id && fs.existsSync(path.join(GEMEENTEN_MAP, m))));
}

// Alles wat ZANP voor deze gemeente scrapet: nieuws, agenda en de signaleringsbronnen die als
// gewone bron worden opgehaald, van de gemeente en van _regio. De volgorde komt uit
// bronvolgorde in gemeente.json; bronnen die daar niet staan komen daarna. Bij dezelfde url
// wint namelijk de bron die eerder in de lijst staat.
function bronnenVoor(id = STANDAARD_GEMEENTE) {
  const verzameld = [];
  for (const m of bronMappen(id)) {
    verzameld.push(...lijst(leesJson(m, "nieuws.json"), "bronnen"));
    verzameld.push(...lijst(leesJson(m, "agenda.json"), "bronnen"));
    verzameld.push(...lijst(leesJson(m, "signalering.json"), "scrapers"));
  }
  const volgorde = gemeente(id).bronvolgorde || [];
  const plek = (b) => {
    const i = volgorde.indexOf(b.id);
    return i === -1 ? volgorde.length : i;
  };
  return verzameld.map((b, i) => ({ b, i })).sort((x, y) => plek(x.b) - plek(y.b) || x.i - y.i).map((x) => x.b);
}

// De bronnen waar "Bron herstellen" en de bronvalidatie op werken: alles behalve de bronnen
// met een eigen scraper.
const gewoneBronnen = (id = STANDAARD_GEMEENTE) => bronnenVoor(id).filter((b) => !EIGEN_SCRAPER_TYPES.has(b.type));

// Media die alleen als bewijs van aandacht tellen (signalering/bewijs.js).
function bewijsBronnen(id = STANDAARD_GEMEENTE) {
  return bronMappen(id).flatMap((m) => lijst(leesJson(m, "signalering.json"), "bewijs"));
}

// Bestanden met bronnen die "Bron toevoegen" en "Bron herstellen" mogen schrijven, met de
// sleutel waaronder de lijst staat. Eerst de gemeente, dan _regio.
function schrijfbareBestanden(id = STANDAARD_GEMEENTE) {
  const uit = [];
  for (const m of bronMappen(id)) {
    uit.push({ map: m, bestand: "nieuws.json", sleutel: "bronnen" });
    uit.push({ map: m, bestand: "agenda.json", sleutel: "bronnen" });
    uit.push({ map: m, bestand: "signalering.json", sleutel: "scrapers" });
  }
  return uit;
}

// Heeft deze gemeente een eigen map (met gemeente.json)? Zo niet, dan staan haar bronnen in _regio,
// gekoppeld aan de gemeente: de run voor de standaardgemeente haalt _regio altijd mee.
function heeftEigenMap(id) {
  return typeof id === "string" && !id.startsWith("_") && !id.startsWith(".") && fs.existsSync(path.join(GEMEENTEN_MAP, id, "gemeente.json"));
}

// Alle mappen met bronnen: elke gemeente en _regio.
function alleMappen() {
  const mappen = [...gemeenteIds()];
  if (fs.existsSync(path.join(GEMEENTEN_MAP, REGIO))) mappen.push(REGIO);
  return mappen;
}

// ALLE bronnen van ALLE gemeenten en van _regio, ook die met een eigen scraper, elk met de map en het
// bestand waar hij staat. Dubbelen (zelfde id of url) opsporen kan alleen over alle mappen heen.
function alleBronnen() {
  const uit = [];
  for (const map of alleMappen()) {
    for (const [bestand, sleutel] of [["nieuws.json", "bronnen"], ["agenda.json", "bronnen"], ["signalering.json", "scrapers"]]) {
      for (const bron of lijst(leesJson(map, bestand), sleutel)) uit.push({ bron, map, bestand });
    }
  }
  return uit;
}

// De bronnen die de bronvalidatie moet controleren: alles behalve de bronnen met een eigen scraper.
const gewoneBronnenAlle = () => alleBronnen().map((x) => x.bron).filter((b) => !EIGEN_SCRAPER_TYPES.has(b.type));

// gemeenten.json in de root, of null als het niet bestaat (dan is er geen gemeentemenu).
function leesDekkingDoc() {
  if (!fs.existsSync(DEKKING_BESTAND)) return null;
  try {
    return JSON.parse(fs.readFileSync(DEKKING_BESTAND, "utf-8"));
  } catch (fout) {
    throw new Error(`gemeenten.json is geen geldig JSON: ${fout.message}`);
  }
}

// Het gemeentemenu: [{ id, naam, plaatsen }]. Leeg als gemeenten.json ontbreekt.
function gemeentenMenu() {
  const doc = leesDekkingDoc();
  return doc && Array.isArray(doc.gemeenten) ? doc.gemeenten.map(schoon) : [];
}

// De woorden die ZANP wegstreept voordat het plaatsnamen zoekt (Zaanstreek-Waterland is geen Waterland).
function menuNegeer() {
  const doc = leesDekkingDoc();
  return doc && Array.isArray(doc.negeer) ? doc.negeer.filter((x) => typeof x === "string") : [];
}

// Koppelt een bron aan gemeenten in gemeenten.json (\"bronnen\"): een lijst gemeente-id's of \"*\" voor alle.
// Een bestaande koppeling van dezelfde bron wordt vervangen, op dezelfde plek. Geeft de nieuwe waarde terug
// (een id, een lijst of \"*\"), of null als er niets is geschreven (geen menubestand of geen gemeenten).
function koppelBron(bronId, dekking) {
  const doc = leesDekkingDoc();
  if (!doc) return null;
  let waarde;
  if (dekking === "*") {
    waarde = "*";
  } else {
    const ids = new Set((Array.isArray(doc.gemeenten) ? doc.gemeenten : []).map((g) => g.id));
    const gevraagd = [...new Set(Array.isArray(dekking) ? dekking : [dekking])].filter(Boolean);
    for (const id of gevraagd) if (!ids.has(id)) throw new Error(`gemeente \"${id}\" staat niet in gemeenten.json`);
    if (!gevraagd.length) return null;
    waarde = gevraagd.length === 1 ? gevraagd[0] : gevraagd;
  }
  const bronnen = doc.bronnen && typeof doc.bronnen === "object" && !Array.isArray(doc.bronnen) ? doc.bronnen : {};
  doc.bronnen = { ...bronnen, [bronId]: waarde };
  fs.writeFileSync(DEKKING_BESTAND, `${JSON.stringify(doc, null, 2)}\n`, "utf-8");
  return waarde;
}

module.exports = {
  GEMEENTEN_MAP,
  DEKKING_BESTAND,
  REGIO,
  STANDAARD_GEMEENTE,
  EIGEN_SCRAPER_TYPES,
  gemeenteIds,
  pad,
  leesJson,
  gemeente,
  dataMap,
  bronMappen,
  bronnenVoor,
  gewoneBronnen,
  bewijsBronnen,
  schrijfbareBestanden,
  heeftEigenMap,
  alleMappen,
  alleBronnen,
  gewoneBronnenAlle,
  leesDekkingDoc,
  gemeentenMenu,
  menuNegeer,
  koppelBron,
};
