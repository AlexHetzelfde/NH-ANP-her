// gereedschap/verwijder-bron.js
//
// Haalt een of meer bronnen echt uit de repo, als pull request. Wordt gestart door de workflow
// "Bron verwijderen": vanuit het formulier "Bron verwijderen" (een GitHub-issue, ook via de popup op de
// website) of met de hand vanuit de Actions-tab.
//
// Wat er per bron verdwijnt:
//  - de bron zelf uit nieuws.json of agenda.json (in de map waar hij staat);
//  - zijn regel in rubrieken.json (in elke map waar die staat);
//  - zijn koppeling aan gemeenten in gemeenten.json ("bronnen");
//  - zijn plek in "bronvolgorde" van de gemeente.json waar hij in staat.
// Wat er NIET verdwijnt: de oude berichten in data/. Die blijven staan; een bericht van een bron die er niet
// meer is, krijgt gewoon de standaardinstellingen (Zonder tag, herkomst onbekend, alleen kop en link).
// De bronstatus (bronstatus/) hoeft niet apart opgeruimd: bij de eerstvolgende run verdwijnt de bron daar vanzelf,
// en een open issue "Bron kapot: <id>" wordt dan automatisch gesloten (bronstatus/melding.js).
//
// Wat niet kan: bronnen met een eigen scraper, bronnen uit signalering.json en bronnen die de code zelf bij
// naam noemt (zie bron-verwijderbaar.js). Zo'n bron wordt geweigerd met een uitleg; de rest gaat gewoon door.
//
// Veiligheid: er wordt NOOIT rechtstreeks op main gezet. De wijziging komt op een eigen branch
// (verwijder/...) met een pull request; pas na "Merge" is de bron weg. Sluit je de pull request, dan
// is er niets gebeurd. Mag GitHub Actions geen pull requests maken (Settings > Actions > General > "Allow
// GitHub Actions to create and approve pull requests"), dan staat de wijziging klaar op de branch en wijst de
// uitkomst naar de link om de pull request zelf te openen.
//
// Gebruik (de workflow regelt dit via omgevingsvariabelen):
//   ISSUE_BODY         de tekst van het ingevulde formulier (zie bron-formulier.js)
//   VERWIJDER_BRONNEN  bron-id's, gescheiden door komma's, spaties of regels (de handmatige workflow)
//   ISSUE_NUMMER       (optioneel) het issue dat dit startte; komt in de branchnaam en pull request
//   RESULTAAT_BESTAND  hier komt de uitkomst als tekst voor de reactie onder het issue
//   GH_TOKEN, GH_REPO  voor de pull request (gh)
//   GEEN_PULL_REQUEST=true  alleen de bestanden wijzigen (voor proefruns), geen git of gh

"use strict";

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const gemeenten = require("../basis/gemeenten");
const rubrieken = require("../basis/rubrieken");
const { beoordeel } = require("./bron-verwijderbaar");
const { leesVerwijderIssue } = require("./bron-formulier");

const REPO_ROOT = path.join(__dirname, "..", "..");
const STATUS_ICOON = { verwijderd: "✓", geweigerd: "✗", onbekend: "✗", mislukt: "✗" };

const schrijfJson = (pad, doc) => fs.writeFileSync(pad, `${JSON.stringify(doc, null, 2)}\n`, "utf-8");
const leesJsonBestand = (pad) => JSON.parse(fs.readFileSync(pad, "utf-8"));

// Haalt één bron weg uit alle bestanden. Geeft altijd een uitkomst terug, gooit nooit. Gaat er iets mis,
// dan zijn alle bestanden van deze bron teruggezet zoals ze waren.
function verwijderBron(id) {
  const b = beoordeel(id);
  if (b.reden) return { id, status: b.gevonden ? "geweigerd" : "onbekend", reden: b.reden, wijzigingen: [] };

  const origineel = new Map(); // pad -> tekst vóór de wijziging
  const wijzigingen = [];
  const bewaar = (pad) => {
    if (!origineel.has(pad)) origineel.set(pad, fs.readFileSync(pad, "utf-8"));
  };
  const relatief = (pad) => path.relative(path.dirname(gemeenten.GEMEENTEN_MAP), pad).split(path.sep).join("/");
  try {
    // 1. De bron zelf, op elke plek waar hij staat.
    for (const plek of b.plekken) {
      const pad = gemeenten.pad(plek.map, plek.bestand);
      bewaar(pad);
      const doc = leesJsonBestand(pad);
      doc.bronnen = (doc.bronnen || []).filter((x) => x.id !== id);
      schrijfJson(pad, doc);
      wijzigingen.push(`bron uit \`${relatief(pad)}\``);
    }

    // 2. Zijn regel in rubrieken.json, in elke map waar die staat.
    for (const map of gemeenten.alleMappen()) {
      const pad = rubrieken.profielPad(map);
      if (!fs.existsSync(pad)) continue;
      const doc = leesJsonBestand(pad);
      if (doc.bronnen && Object.prototype.hasOwnProperty.call(doc.bronnen, id)) {
        bewaar(pad);
        delete doc.bronnen[id];
        schrijfJson(pad, doc);
        wijzigingen.push(`instellingen uit \`${relatief(pad)}\``);
      }
    }

    // 3. De koppeling aan gemeenten.
    const dekkingPad = gemeenten.DEKKING_BESTAND;
    if (fs.existsSync(dekkingPad)) {
      const doc = leesJsonBestand(dekkingPad);
      if (doc.bronnen && Object.prototype.hasOwnProperty.call(doc.bronnen, id)) {
        bewaar(dekkingPad);
        delete doc.bronnen[id];
        schrijfJson(dekkingPad, doc);
        wijzigingen.push("koppeling uit `gemeenten.json`");
      }
    }

    // 4. Zijn plek in de bronvolgorde van een gemeente.
    for (const map of gemeenten.gemeenteIds()) {
      const pad = gemeenten.pad(map, "gemeente.json");
      if (!fs.existsSync(pad)) continue;
      const doc = leesJsonBestand(pad);
      if (Array.isArray(doc.bronvolgorde) && doc.bronvolgorde.includes(id)) {
        bewaar(pad);
        doc.bronvolgorde = doc.bronvolgorde.filter((x) => x !== id);
        schrijfJson(pad, doc);
        wijzigingen.push(`plek in bronvolgorde van \`${relatief(pad)}\``);
      }
    }

    // Controle: de bron is nergens meer, en de bronbestanden zijn nog geldig.
    if (gemeenten.alleBronnen().some((x) => x.bron.id === id)) throw new Error(`de bron "${id}" staat na het verwijderen nog in de bronbestanden`);
    const { valideerBronnen } = require("./valideer-bronnen");
    const fouten = valideerBronnen(gemeenten.gewoneBronnenAlle());
    if (fouten.length) throw new Error(`de bronbestanden zijn na het verwijderen ongeldig: ${fouten.join("; ")}`);
  } catch (fout) {
    for (const [pad, tekst] of origineel) fs.writeFileSync(pad, tekst, "utf-8");
    return { id, status: "mislukt", reden: `${fout.message} (alles is teruggezet zoals het was)`, wijzigingen: [] };
  }
  return { id, status: "verwijderd", reden: "", naam: b.naam, type: b.type, soort: b.soort, wijzigingen };
}

// Verwerkt de lijst, een voor een. Dubbele id's tellen één keer.
function verwijderBronnen(ids) {
  const gezien = new Set();
  const uit = [];
  for (const id of ids) {
    if (gezien.has(id)) continue;
    gezien.add(id);
    uit.push(verwijderBron(id));
  }
  return uit;
}

// De id's uit de omgeving. Geeft { ids, fouten }.
function leesInvoer(env) {
  const fouten = [];
  let ids = [];
  if (env.ISSUE_BODY) {
    const issue = leesVerwijderIssue(env.ISSUE_BODY);
    ids = issue.ids;
    fouten.push(...issue.fouten);
  } else {
    ids = String(env.VERWIJDER_BRONNEN || "").split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
  }
  for (const id of ids) if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)) fouten.push(`"${id.slice(0, 60)}" is geen geldig bron-id`);
  ids = ids.filter((id) => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id));
  if (!ids.length && !fouten.length) fouten.push("Er is geen bron gekozen om te verwijderen.");
  return { ids, fouten };
}

const cel = (tekst) => String(tekst || "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

// De uitkomst als tekst voor de reactie onder het issue. pr: { url, branch, vergelijk, reden } of null.
function maakResultaat(uitkomsten, pr) {
  const weg = uitkomsten.filter((u) => u.status === "verwijderd");
  const niet = uitkomsten.length - weg.length;
  const regels = [
    `### Bronnen verwijderen: ${weg.length} klaargezet${niet ? `, ${niet} niet` : ""}`,
    "",
    "| | Bron | Uitkomst |",
    "|---|---|---|",
  ];
  for (const u of uitkomsten) {
    const tekst = u.status === "verwijderd" ? `Wordt verwijderd: ${u.wijzigingen.join(", ")}.` : u.reden;
    regels.push(`| ${STATUS_ICOON[u.status] || "?"} ${cel(u.status)} | \`${cel(u.id)}\` | ${cel(tekst)} |`);
  }
  if (weg.length) {
    regels.push("");
    if (pr && pr.url) {
      regels.push(`**Nog niets is verwijderd.** Controleer en klik op "Merge" in de pull request: ${pr.url}`, "", "Sluit je de pull request zonder te mergen, dan blijft alles zoals het was.");
    } else if (pr && pr.branch) {
      regels.push(
        `**Nog niets is verwijderd, en er kon geen pull request worden gemaakt${pr.reden ? ` (${pr.reden})` : ""}.** De wijziging staat klaar op de branch \`${pr.branch}\`.`,
        "",
        `Open de pull request zelf: ${pr.vergelijk}`,
        "",
        'Wil je dat dit voortaan vanzelf gaat? Zet in de repo-instellingen "Allow GitHub Actions to create and approve pull requests" aan (Settings > Actions > General).'
      );
    }
    regels.push("", "De oude berichten van deze bronnen blijven in `data/` staan; ze krijgen de standaardinstellingen (zonder tag, alleen kop en link).");
  }
  return regels.join("\n");
}

function standaardGit() {
  // Bij een fout komt ook de uitvoer van het commando in de melding (git zet "nothing to commit" op stdout).
  const uitvoeren = (commando) => (...args) => {
    try {
      return execFileSync(commando, args, { cwd: REPO_ROOT, encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] }).trim();
    } catch (fout) {
      const uitvoer = `${fout.stderr || ""}${fout.stdout || ""}`.trim();
      throw Object.assign(new Error(`${commando} ${args[0]} mislukte${uitvoer ? `: ${uitvoer}` : ""}`), { stderr: uitvoer });
    }
  };
  return { git: uitvoeren("git"), gh: uitvoeren("gh") };
}

// De naam van de branch: verwijder/<id> voor één bron, anders verwijder/issue-<nr> of een tijdstempel.
function branchNaam(ids, { issueNummer, nu = new Date() } = {}) {
  if (ids.length === 1) return `verwijder/${ids[0].toLowerCase().replace(/[^a-z0-9._-]+/g, "-")}`;
  if (issueNummer) return `verwijder/issue-${issueNummer}`;
  return `verwijder/${nu.toISOString().replace(/[-:T]/g, "").slice(0, 12)}`;
}

function maakPrTekst(verwijderd, { issueNummer } = {}) {
  const titel = verwijderd.length === 1 ? `Bron verwijderen: ${verwijderd[0].id}` : `Bronnen verwijderen: ${verwijderd.length} bronnen`;
  const regels = [
    issueNummer ? `Gevraagd in #${issueNummer}. Closes #${issueNummer}` : "Gevraagd via de workflow \"Bron verwijderen\".",
    "",
    "Wat er verdwijnt:",
    "",
    ...verwijderd.map((u) => `- \`${u.id}\` (${u.type}, ${u.soort}): ${u.wijzigingen.join(", ")}`),
    "",
    "De oude berichten in `data/` blijven staan. Berichten van een bron die er niet meer is krijgen de standaardinstellingen.",
    "De bronstatus en een eventueel issue \"Bron kapot: …\" ruimen zichzelf op bij de eerstvolgende run.",
    "",
    "**Mergen = de bron(nen) zijn weg. Sluiten zonder mergen = er verandert niets.**",
  ];
  return { titel, tekst: regels.join("\n") };
}

// Zet de wijziging op een eigen branch en opent de pull request. Geeft { url } of { branch, vergelijk, reden }.
// deps: { git, gh } zodat de tests het zonder echte GitHub kunnen proberen.
function maakPullRequest(verwijderd, { deps = standaardGit(), issueNummer, repo, nu } = {}) {
  const { git, gh } = deps;
  const ids = verwijderd.map((u) => u.id);
  const branch = branchNaam(ids, { issueNummer, nu });
  const basis = git("rev-parse", "--abbrev-ref", "HEAD");
  const { titel, tekst } = maakPrTekst(verwijderd, { issueNummer });

  try {
    git("checkout", "-B", branch);
    git("add", "gemeenten", "gemeenten.json");
    git("commit", "-m", titel);
    git("push", "--force", "origin", branch);

    const vergelijk = repo ? `https://github.com/${repo}/compare/${basis}...${branch}?expand=1` : null;
    try {
      const url = gh("pr", "create", "--base", basis, "--head", branch, "--title", titel, "--body", tekst).split(/\s+/).filter((x) => /^https?:/.test(x)).pop();
      if (url) return { url, branch, vergelijk };
      throw new Error("gh gaf geen link terug");
    } catch (fout) {
      const tekstFout = String((fout && (fout.stderr || fout.message)) || fout);
      if (/already exists/i.test(tekstFout)) {
        try {
          const url = gh("pr", "list", "--head", branch, "--state", "open", "--json", "url", "--jq", ".[0].url");
          if (url) return { url, branch, vergelijk };
        } catch {
          /* val terug op de uitleg hieronder */
        }
      }
      return { branch, vergelijk, reden: tekstFout.split("\n")[0].slice(0, 160) };
    }
  } finally {
    // Altijd terug op de gewone branch (ook als iets hierboven mislukte); de stappen daarna verwachten die.
    try {
      git("checkout", basis);
    } catch {
      /* niet erg: de run is bijna klaar */
    }
  }
}

function main() {
  const env = process.env;
  const { ids, fouten } = leesInvoer(env);
  const uitkomsten = [];
  for (const f of fouten) uitkomsten.push({ id: "(invoer)", status: "mislukt", reden: f, wijzigingen: [] });
  uitkomsten.push(...verwijderBronnen(ids));

  const verwijderd = uitkomsten.filter((u) => u.status === "verwijderd");
  let pr = null;
  if (verwijderd.length && env.GEEN_PULL_REQUEST !== "true") {
    try {
      pr = maakPullRequest(verwijderd, { issueNummer: env.ISSUE_NUMMER, repo: env.GH_REPO });
    } catch (fout) {
      // De branch of push zelf mislukte: dan is er niets klaargezet en zeggen we dat ook.
      for (const u of verwijderd) {
        u.status = "mislukt";
        u.reden = `De wijziging kon niet op een branch worden gezet: ${String(fout.stderr || fout.message).split("\n")[0]}`;
        u.wijzigingen = [];
      }
      pr = null;
    }
  }

  for (const u of uitkomsten) console.log(`${STATUS_ICOON[u.status] || "?"} ${u.id}: ${u.status}${u.status === "verwijderd" ? ` - ${u.wijzigingen.join(", ")}` : ` - ${u.reden}`}`);
  if (pr) console.log(pr.url ? `Pull request: ${pr.url}` : `Geen pull request gemaakt (${pr.reden}); branch ${pr.branch} staat klaar.`);

  const markdown = maakResultaat(uitkomsten, pr);
  try {
    require("./bron-ontdekking").schrijfStapSamenvatting(markdown);
  } catch {
    /* de samenvatting is een extraatje */
  }
  if (env.RESULTAAT_BESTAND) fs.writeFileSync(env.RESULTAAT_BESTAND, `${markdown}\n`, "utf-8");

  const klaar = uitkomsten.some((u) => u.status === "verwijderd");
  const allesGoed = uitkomsten.length > 0 && uitkomsten.every((u) => u.status === "verwijderd");
  if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, `alles_gelukt=${allesGoed}\ngeslaagd=${klaar}\npr_url=${(pr && pr.url) || ""}\n`, "utf-8");
  if (klaar) process.exit(0);
  console.error("\n✗ Er is geen enkele bron verwijderd. Zie de uitkomst per bron hierboven.");
  process.exit(1);
}

if (require.main === module) {
  try {
    main();
  } catch (fout) {
    console.error(`\n✗ Onverwachte fout: ${fout.stack || fout.message}`);
    if (process.env.RESULTAAT_BESTAND) fs.writeFileSync(process.env.RESULTAAT_BESTAND, `### ✗ Onverwachte fout\n\n\`\`\`\n${fout.message}\n\`\`\`\n`, "utf-8");
    process.exit(1);
  }
}

module.exports = { verwijderBron, verwijderBronnen, leesInvoer, maakResultaat, maakPullRequest, branchNaam, maakPrTekst };
