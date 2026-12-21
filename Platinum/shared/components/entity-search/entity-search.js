/* ==================================================================
   Entity search — prototype behavior. PROTOTYPE ONLY.
   Angular: <pt-entity-search> (apps/platinum/src/app/shared/search).
   The real one calls the search API; this one searches the mock data.

   Markup: shared/components/entity-search/entity-search.html.
   Every .pt-entity-search on the page is wired up. Optional:
     data-active-kind="job|customer|managementgroup" data-active-id="…"
   shows that record as the selected hit (Core's [activeHit]).

   Needs: shared/prototype/mock-data.js and proto.js on the page.
   ================================================================== */
(function () {
  const KIND_LABEL = { job: 'Job', customer: 'Customer', managementgroup: 'Management Group' };
  const KIND_FILTER = { all: null, jobs: 'job', customers: 'customer', managementgroups: 'managementgroup' };
  const MAX_HITS = 25;

  function hitsFrom(db) {
    const jobs = db.all('jobs').map(j => ({ kind: 'job', id: j.id, primaryLabel: j.jobDescription }));
    const customers = db.all('customers').map(c => ({
      kind: c.managementGroupFlag ? 'managementgroup' : 'customer', id: c.id, primaryLabel: c.name,
    }));
    return jobs.concat(customers);
  }

  function hitUrl(hit) {
    return hit.kind === 'job' ? Proto.url('job', { jobId: hit.id }) : Proto.url('customer', { custId: hit.id });
  }

  /* Wraps the matching part of the label in <mark class="highlight">. */
  function setHighlighted(el, label, term) {
    el.textContent = '';
    const i = term ? label.toLowerCase().indexOf(term.toLowerCase()) : -1;
    if (i < 0) { el.textContent = label; return; }
    const mark = document.createElement('mark');
    mark.className = 'highlight';
    mark.textContent = label.slice(i, i + term.length);
    el.append(label.slice(0, i), mark, label.slice(i + term.length));
  }

  function setBadge(row, kind) {
    row.classList.add(kind);
    const badge = row.querySelector('.badge');
    badge.title = KIND_LABEL[kind];
    badge.querySelector('i').className = 'fa-regular ' + (kind === 'job' ? 'fa-folder' : 'fa-users');
  }

  function wire(rootEl, allHits) {
    const input = rootEl.querySelector('.search-input');
    const selected = rootEl.querySelector('.selected-hit');
    const clearBtn = rootEl.querySelector('.clear-btn');
    const dropList = rootEl.querySelector('.drop-list');
    const results = rootEl.querySelector('.results-wrapper');
    const template = rootEl.querySelector('.result-template');
    const searching = rootEl.querySelector('[data-search-searching]');
    const empty = rootEl.querySelector('[data-search-empty]');
    const footer = rootEl.querySelector('.results-footer');
    const count = rootEl.querySelector('[data-search-count]');
    const kindSelect = rootEl.querySelector('.result-type-select');
    let activeIndex = -1;

    /* Selected hit (Core's [activeHit]) */
    const activeKind = rootEl.dataset.activeKind;
    const activeHit = activeKind && allHits.find(h => h.kind === activeKind && h.id === Number(rootEl.dataset.activeId));
    function showSelected(hit) {
      Proto.show(selected, !!hit);
      Proto.show(input, !hit);
      Proto.show(rootEl.querySelector('.search-icon'), !hit);
      if (hit) {
        setBadge(selected, hit.kind);
        selected.querySelector('.id-number').textContent = hit.id;
        selected.querySelector('.description').textContent = hit.primaryLabel;
      }
      Proto.show(clearBtn, !!hit || !!input.value);
    }
    showSelected(activeHit);

    function render() {
      const term = input.value.trim();
      Proto.show(clearBtn, !!term);
      if (!term) { Proto.show(dropList, false); return; }
      const kind = KIND_FILTER[kindSelect.value];
      const t = term.toLowerCase();
      const hits = allHits
        .filter(h => !kind || h.kind === kind)
        .filter(h => String(h.id).startsWith(t) || h.primaryLabel.toLowerCase().includes(t))
        .slice(0, MAX_HITS);
      activeIndex = -1;
      Proto.list(results, template, hits, (row, hit) => {
        setBadge(row, hit.kind);
        row.querySelector('.id-number').textContent = hit.id;
        setHighlighted(row.querySelector('.description'), hit.primaryLabel, term);
        row.addEventListener('click', () => { location.href = hitUrl(hit); });
      });
      Proto.show(searching, false);
      Proto.show(empty, hits.length === 0);
      Proto.show(footer, hits.length > 0);
      count.textContent = hits.length;
      Proto.show(dropList, true);
    }

    function move(step) {
      const rows = [...results.querySelectorAll('.result')];
      if (!rows.length) return;
      rows[activeIndex]?.classList.remove('active');
      activeIndex = (activeIndex + step + rows.length) % rows.length;
      rows[activeIndex].classList.add('active');
      rows[activeIndex].scrollIntoView({ block: 'nearest' });
    }

    input.addEventListener('input', render);
    kindSelect.addEventListener('change', render);
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter') results.querySelectorAll('.result')[Math.max(activeIndex, 0)]?.click();
      else if (e.key === 'Escape') {
        // Clear what was typed and leave the field (the compact header collapses again)
        input.value = '';
        render();
        showSelected(activeHit);
        input.blur();
      }
    });
    clearBtn.addEventListener('click', () => { input.value = ''; showSelected(null); render(); input.focus(); });
    document.addEventListener('click', e => { if (!rootEl.contains(e.target)) Proto.show(dropList, false); });
  }

  MockData.ready.then(db => {
    const hits = hitsFrom(db);
    document.querySelectorAll('.pt-entity-search').forEach(el => wire(el, hits));
  });
})();
