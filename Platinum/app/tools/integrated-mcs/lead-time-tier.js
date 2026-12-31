/* ==================================================================
   Lead time tier — PROTOTYPE stand-in for a Platinum service.
   Pure functions, no DOM. The thresholds are the lead time calculator's
   (Bridge Tools/leadtime-calculator, determineTierFromState() in
   reference/shared.js). If they change there, change them here.

   This tool can't tell everything the calculator asks for, so the tier is
   an estimate that can only go up:
     COUNTED      quantity; Wood Shop (woodshop components, laser); Metal Shop
                  (metal, emboss); flatbed (Color Print); offset (4C Litho);
                  sewing; corners and tabs on 5+ panels; corners, tabs and
                  pockets that aren't Regular Black or Standard size
     ASKED        a material that's just "Printed": offset or flatbed?
     NOT COUNTED  material availability (the coordinator's part)
   ================================================================== */
(function () {
  'use strict';

  const TIERS = {
    1: { label: 'Tier 1', name: 'Fast track', days: 15 },
    2: { label: 'Tier 2', name: 'Standard', days: 25 },
    3: { label: 'Tier 3', name: 'Complex', days: 40 },
    4: { label: 'Tier 4', name: 'TBD', days: null },
  };

  /* facts: { quantity, woodshop: [what], metal: [what], tipIn: true|false,
              flatbed: [what], offset, sewing, printed: [what],
              holds: [{ label, panels, standard }] }   (corners, tabs, pockets)
     → { tier, label, name, days, reasons: [text], questions: [text] } */
  function estimate(facts) {
    let tier = 1;
    const reasons = [];
    const raise = (to, text) => { tier = Math.max(tier, to); reasons.push(text + ' (Tier ' + to + ')'); };

    const qty = facts.quantity;
    if (qty > 1000) raise(4, 'Quantity over 1,000');
    else if (qty > 250) raise(3, 'Quantity over 250');
    else if (qty > 100) raise(2, 'Quantity over 100');

    const what = list => list.join(', ').toLowerCase();
    if (facts.flatbed.length) raise(3, 'Flatbed print: ' + what(facts.flatbed));
    if (facts.woodshop.length) raise(3, 'Wood Shop: ' + what(facts.woodshop));
    if (facts.metal.length) raise(3, 'Metal Shop: ' + what(facts.metal));
    else if (facts.tipIn) raise(2, 'Metal Shop: tip-in only');
    if (facts.offset) raise(2, 'Offset print: 4C Litho');
    if (facts.sewing) raise(2, 'Sewing');

    facts.holds.forEach(h => {
      if (h.panels >= 5 && h.label !== 'Pockets') raise(3, h.label + ' on 5 or more panels');
      if (!h.standard) raise(3, 'Non-standard ' + h.label.toLowerCase());
    });

    // Only worth asking while the answer could still raise the tier
    const questions = tier < 3 ? facts.printed.map(name => name + ': ' + (tier < 2 ? 'offset makes it Tier 2, flatbed Tier 3.' : 'flatbed makes it Tier 3.')) : [];
    return { tier, ...TIERS[tier], reasons, questions };
  }

  window.LeadTimeTier = { TIERS, estimate };
})();
