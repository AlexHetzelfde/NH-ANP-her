// gereedschap/bronnen-schrijver.js
//
// Schrijft een bron naar de bronbestanden van een gemeente: voegt 'm toe, of vervangt een
// bestaande bron met hetzelfde id (op dezelfde plek). Wordt gebruikt door voeg-bron-toe.js
// (nieuwe bron) en herstel-bronnen.js (een kapotte bron vervangen door een werkende).
//
// Een nieuwe bron komt in agenda.json als soort "agenda" is, anders in nieuws.json van de
// doelmap: standaard de gemeente, of met opties.doelMap een andere gemeente of _regio (bronnen
// die voor meerdere gemeenten gelden). Een bestaande bron wordt vervangen in het bestand waar hij al
// staat, in welke gemeente of in _regio ook. Bronnen met een eigen scraper (moties, camera, ...)
// worden nooit overschreven.
//
// detailSelector staat in de VOLGORDE tussen rustig en selectors, zodat het veld netjes
// wordt weggeschreven als een bron opnieuw wordt uitgezocht.

const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const gemeenten = require("../basis/gemeenten");

const VOLGORDE = ["id", "naam", "categorie", "type", "url", "soort", "rustig", "detailSelector", "selectors", "paginering", "json"];

function ordenSleutels(bron) {
  const sleutels = [...VOLGORDE.filter((k) => bron[k] !== undefined), ...Object.keys(bron).filter((k) => !VOLGORDE.includes(k) && bron[k] !== undefined)];
  const uit = {};
  for (const k of sleutels) uit[k] = bron[k];
  return uit;
}

function isIdentifier(sleutel) {
  return /^[A-Za-z_$][\w$]*$/.test(sleutel);
}

function naarLiteral(waarde, inspringing) {
  if (waarde === null || typeof waarde !== "object") return JSON.stringify(waarde);
  const binnen = `${inspringing}  `;
  const regels = Object.entries(waarde)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${binnen}${isIdentifier(k) ? k : JSON.stringify(k)}: ${naarLiteral(v, binnen)},`);
  return `{\n${regels.join("\n")}\n${inspringing}}`;
}

function bronNaarTekst(bron) {
  const sleutels = [...VOLGORDE.filter((k) => bron[k] !== undefined), ...Object.keys(bron).filter((k) => !VOLGORDE.includes(k) && bron[k] !== undefined)];
  const regels = sleutels.map((k) => `    ${k}: ${naarLiteral(bron[k], "    ")},`);
  return `  {\n${regels.join("\n")}\n  },`;
}

// Zoekt het bestand waar een bron al in staat, in alle gemeenten en in _regio; de gemeente die je
// opgeeft komt als eerste aan bod. Geeft null als hij nergens staat.
function vindBron(id, gemeenteId) {
  const mappen = [gemeenteId, ...gemeenten.alleMappen().filter((m) => m !== gemeenteId)];
  for (const map of mappen) {
    for (const [bestand, sleutel] of [["nieuws.json", "bronnen"], ["agenda.json", "bronnen"], ["signalering.json", "scrapers"]]) {
      const p = gemeenten.pad(map, bestand);
      if (!fs.existsSync(p)) continue;
      const doc = JSON.parse(fs.readFileSync(p, "utf-8"));
      const index = Array.isArray(doc[sleutel]) ? doc[sleutel].findIndex((x) => x.id === id) : -1;
      if (index !== -1) return { map, bestand, sleutel, pad: p, doc, index };
    }
  }
  return null;
}

async function schrijfBron(bron, gemeenteId = gemeenten.STANDAARD_GEMEENTE, opties = {}) {
  const bestaand = vindBron(bron.id, gemeenteId);
  if (bestaand && gemeenten.EIGEN_SCRAPER_TYPES.has(bestaand.doc[bestaand.sleutel][bestaand.index].type)) {
    throw new Error(`De bron "${bron.id}" heeft een eigen scraper en kan hier niet worden vervangen.`);
  }
  const doelMap = opties.doelMap || gemeenteId;

  let pad, doc, sleutel, actie, map;
  if (bestaand) {
    ({ pad, doc, sleutel, map } = bestaand);
    actie = "vervangen";
  } else {
    sleutel = "bronnen";
    map = doelMap;
    pad = gemeenten.pad(doelMap, bron.soort === "agenda" ? "agenda.json" : "nieuws.json");
    doc = fs.existsSync(pad) ? JSON.parse(fs.readFileSync(pad, "utf-8")) : { bronnen: [] };
    if (!Array.isArray(doc.bronnen)) doc.bronnen = [];
    actie = "toegevoegd";
  }

  const origineel = fs.existsSync(pad) ? await fsp.readFile(pad, "utf-8") : null;
  const schoon = ordenSleutels(bron);
  if (bestaand) doc[sleutel][bestaand.index] = schoon;
  else doc[sleutel].push(schoon);
  await fsp.mkdir(path.dirname(pad), { recursive: true });
  await fsp.writeFile(pad, `${JSON.stringify(doc, null, 2)}\n`, "utf-8");

  const bestandNaam = `gemeenten/${path.relative(gemeenten.GEMEENTEN_MAP, pad).split(path.sep).join("/")}`; // pad vanaf de hoofdmap van de repo
  // De controle draait voor een gemeente die bronnen kan laden: _regio heeft geen gemeente.json, dus dan
  // de opgegeven gemeente (die haalt _regio altijd mee).
  const controleGemeente = map.startsWith("_") ? gemeenteId : map;
  try {
    const { valideerBronnen } = require("./valideer-bronnen");
    const fouten = valideerBronnen(gemeenten.gewoneBronnen(controleGemeente));
    if (!gemeenten.bronnenVoor(controleGemeente).some((b) => b.id === bron.id)) fouten.push(`de bron "${bron.id}" staat na het schrijven niet in ${bestandNaam}`);
    if (fouten.length) throw new Error(`${bestandNaam} is na het schrijven ongeldig: ${fouten.join("; ")}`);
  } catch (fout) {
    if (origineel === null) await fsp.rm(pad, { force: true });
    else await fsp.writeFile(pad, origineel, "utf-8");
    throw new Error(`${fout.message} (${bestandNaam} is teruggezet naar de vorige staat)`);
  }
  return { actie, bestand: bestandNaam, map };
}

// Zet alleen detailSelector bij een bron die al in de bestanden staat; al het andere van die bron
// (ook toelichting met een underscore) blijft zoals het is. Bronnen met een eigen scraper kunnen
// dit niet krijgen. Geeft { bestand, map } terug.
async function zetDetailSelector(id, selector, gemeenteId = gemeenten.STANDAARD_GEMEENTE) {
  const bestaand = vindBron(id, gemeenteId);
  if (!bestaand) throw new Error(`De bron "${id}" staat in geen enkel bronbestand.`);
  const bron = bestaand.doc[bestaand.sleutel][bestaand.index];
  if (gemeenten.EIGEN_SCRAPER_TYPES.has(bron.type)) throw new Error(`De bron "${id}" heeft een eigen scraper en kan hier niet worden aangepast.`);
  if (typeof selector !== "string" || !selector.trim()) throw new Error("detailSelector is leeg.");

  const origineel = await fsp.readFile(bestaand.pad, "utf-8");
  bestaand.doc[bestaand.sleutel][bestaand.index] = ordenSleutels({ ...bron, detailSelector: selector.trim() });
  await fsp.writeFile(bestaand.pad, `${JSON.stringify(bestaand.doc, null, 2)}\n`, "utf-8");
  const bestandNaam = `gemeenten/${path.relative(gemeenten.GEMEENTEN_MAP, bestaand.pad).split(path.sep).join("/")}`;
  try {
    const { valideerBronnen } = require("./valideer-bronnen");
    const controleGemeente = bestaand.map.startsWith("_") ? gemeenteId : bestaand.map;
    const fouten = valideerBronnen(gemeenten.gewoneBronnen(controleGemeente));
    if (fouten.length) throw new Error(`${bestandNaam} is na het schrijven ongeldig: ${fouten.join("; ")}`);
  } catch (fout) {
    await fsp.writeFile(bestaand.pad, origineel, "utf-8");
    throw new Error(`${fout.message} (${bestandNaam} is teruggezet naar de vorige staat)`);
  }
  return { bestand: bestandNaam, map: bestaand.map };
}

module.exports = { schrijfBron, zetDetailSelector, bronNaarTekst, vindBron };
