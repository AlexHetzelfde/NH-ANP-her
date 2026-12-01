// beoordeel.js
//
// Hoe gezond is een bron? Eén bron op basis van de tellers die zanp.js al bijhoudt
// (zanp-status.json). Een enkele storing telt niet: de status springt pas na meerdere
// scrapes achter elkaar, anders raak je gewend aan meldingen die vanzelf weer weggaan.
//
// Let op: een bron die steeds niets oplevert wordt minder vaak opgehaald (zie bronInterval in
// zanp.js). "3 keer achter elkaar" kan dus dagen duren. Aanpassen kan hieronder.

const { classificeer } = require("./classificeer");
const { korteFout } = require("./voorbeeld");

const FOUT_STUK = 3; // aantal fouten achter elkaar vanaf waar een bron "stuk" heet
const LEEG = {
  normaal: { letOp: 3, stuk: 10 }, // aantal lege scrapes achter elkaar
  rustig: { letOp: 14, stuk: 30 }, // rustige bronnen en agenda's publiceren nu eenmaal weinig
};

// Geeft { status, reden }. status: "gezond", "letop", "stuk" of "onbekend".
// reden is null bij een gezonde bron, anders { categorie, tekst, tijdelijk, nu?, hint? }.
function beoordeelBron({ tellers, bron }) {
  if (!tellers || !tellers.laatsteScrape) return { status: "onbekend", reden: null };
  const rustig = Boolean(bron && (bron.rustig || bron.soort === "agenda"));
  const drempel = rustig ? LEEG.rustig : LEEG.normaal;
  const fouten = Number(tellers.opeenvolgendFout) || 0;
  const leeg = Number(tellers.opeenvolgendLeeg) || 0;
  const laatsteFout = tellers.laatsteFout || null;

  if (fouten > 0 && laatsteFout) {
    const c = classificeer(laatsteFout.bericht);
    return {
      status: fouten >= FOUT_STUK ? "stuk" : "letop",
      reden: { ...c, nu: korteFout(laatsteFout.bericht), aantal: fouten },
    };
  }
  if (leeg >= drempel.letOp) {
    const c = classificeer(null);
    // De foutmelding van een eerdere keer (die blijft in de status staan) is vaak de aanwijzing.
    const hint = laatsteFout ? classificeer(laatsteFout.bericht) : null;
    return {
      status: leeg >= drempel.stuk ? "stuk" : "letop",
      reden: {
        ...c,
        // Met een bekende foutmelding is "de site antwoordde maar niets gevonden" niet het hele verhaal.
        ...(hint && hint.categorie !== "onbekend" ? { tekst: `Levert al een tijd niets op. De laatst bekende foutmelding: ${hint.tekst.charAt(0).toLowerCase()}${hint.tekst.slice(1)}` } : {}),
        aantal: leeg,
        ...(hint ? { hint: { categorie: hint.categorie, tekst: hint.tekst, bericht: korteFout(laatsteFout.bericht), tijd: laatsteFout.tijd || null } } : {}),
      },
    };
  }
  return { status: "gezond", reden: null };
}

module.exports = { beoordeelBron, FOUT_STUK, LEEG };
