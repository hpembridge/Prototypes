/* ==================================================================
   TargetDate — PROTOTYPE ONLY. The color and wording of a target date
   pill, shared by the dashboard and shipping boards. Angular: a pipe or
   small component used by both cards.

   Best-guess rules, in business days (change them here):
     past the date          → .pill-error     "Overdue 10/26/2026"
     within DUE_SOON_DAYS   → .pill-warning   "Due today", "Due tomorrow", "Due 10/30/2026"
     later                  → plain .pill     "Target 11/4/2026"
     already shipped        → plain .pill     never overdue

   TODAY is fixed so the mock dates always show every state.
   In Angular use the real date.
   ================================================================== */
(function () {
  const TODAY = new Date(2026, 9, 28);   // Wed 10/28/2026
  const DUE_SOON_DAYS = 2;

  function businessDaysUntil(date) {
    let days = 0;
    for (const d = new Date(TODAY); d < date;) {
      d.setDate(d.getDate() + 1);
      if (d.getDay() !== 0 && d.getDay() !== 6) days++;
    }
    return days;
  }

  function describe(targetDate, shipped) {
    if (!targetDate) return { label: 'No target date', tone: '' };
    const date = new Date(targetDate);
    if (shipped) return { label: `Target ${targetDate}`, tone: '' };
    if (date < TODAY) return { label: `Overdue ${targetDate}`, tone: 'pill-error' };
    const days = businessDaysUntil(date);
    if (days > DUE_SOON_DAYS) return { label: `Target ${targetDate}`, tone: '' };
    const label = days === 0 ? 'Due today' : days === 1 ? 'Due tomorrow' : `Due ${targetDate}`;
    return { label, tone: 'pill-warning' };
  }

  window.TargetDate = {
    show(pill, targetDate, shipped) {
      const { label, tone } = describe(targetDate, shipped);
      pill.textContent = label;
      pill.classList.remove('pill-error', 'pill-warning');
      if (tone) pill.classList.add(tone);
    },
  };
})();
