/* ==================================================================
   PlusMinusNumberInput — prototype behavior. PROTOTYPE ONLY.
   Angular: PlusMinusNumberInput
     (libs/shared/special-input-elements/plus-minus-number-input)

   − / + step the value by 1 and stop at 0. Typing takes whole or
   decimal numbers only; an empty field goes back to 0 on blur unless
   it has data-allow-blank (bulk edit).
   Every change fires a bubbling "valueChange" event on the input
   (Angular: (valueChange)).
   ================================================================== */
(function () {
  const STEP = 1;
  const MIN = 0;
  const inputOf = el => el.closest('.this-containing-element')?.querySelector('.this-input-elem');

  function setValue(input, value) {
    input.value = value;
    input.dataset.lastValid = value;
    input.dispatchEvent(new CustomEvent('valueChange', { bubbles: true }));
  }

  document.addEventListener('click', e => {
    const button = e.target.closest('[data-step]');
    const input = button && inputOf(button);
    if (!input) return;
    const next = Number(input.value || 0) + (button.dataset.step === 'up' ? STEP : -STEP);
    if (next >= MIN) setValue(input, next);
  });

  document.addEventListener('input', e => {
    if (!e.target.matches('.this-input-elem')) return;
    if (/^\d*\.?\d*$/.test(e.target.value)) setValue(e.target, e.target.value);
    else e.target.value = e.target.dataset.lastValid || '';
  });

  document.addEventListener('focusin', e => {
    if (!e.target.matches('.this-input-elem')) return;
    e.target.dataset.lastValid = e.target.value;
    e.target.select();
  });

  document.addEventListener('focusout', e => {
    if (!e.target.matches('.this-input-elem')) return;
    if (e.target.value === '' && 'allowBlank' in e.target.dataset) return;
    if (e.target.value === '' || e.target.value === '.') setValue(e.target, MIN);
  });
})();
