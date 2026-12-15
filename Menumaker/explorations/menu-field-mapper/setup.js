/* ==========================================================
   Setup tabs — prototype behavior for Rules, Library
   and Settings.
   Field Mapping lives in app.js (it also owns tab switching).
   Everything here is simulated; in Angular it becomes component
   state + event handlers.
   ========================================================== */

const setup = {
  tree: document.getElementById('structure-tree'),
  treePages: document.getElementById('tree-pages'),
  projectNode: document.querySelector('.structure-tree__node[data-node="project"]'),
  previewPages: document.getElementById('rules-pages'),
  previewEmpty: document.getElementById('rules-preview-empty'),
  rulesScope: document.getElementById('rules-scope'),
  rulesTitle: document.getElementById('rules-panel-heading'),
  projectChecks: document.getElementById('project-checks'),
  ruleList: document.getElementById('rule-list'),
  ruleListEmpty: document.getElementById('rule-list-empty'),
  addRule: document.getElementById('add-rule'),
  ruleEditor: document.getElementById('rule-editor'),
  ruleType: document.getElementById('rule-type'),
  ruleOptions: [...document.querySelectorAll('.rule-options')],
  conditionList: document.getElementById('condition-list'),
  addCondition: document.getElementById('add-condition'),
  cancelRule: document.getElementById('cancel-rule'),
  libraryKinds: [...document.querySelectorAll('input[name="library-kind"]')],
  librarySearch: document.getElementById('library-search'),
  libraryGroups: document.getElementById('library-groups'),
  libraryFilterEmpty: document.getElementById('library-filter-empty'),
  tplRuleCard: document.getElementById('tpl-rule-card'),
  tplRuleCount: document.getElementById('tpl-rule-count'),
  tplTreeBranch: document.getElementById('tpl-tree-branch'),
  tplTreeLeaf: document.getElementById('tpl-tree-leaf'),
};

const SCOPE_LABELS = { project: 'Project', page: 'Page', section: 'Section', item: 'Item' };

/* A page may leave out Rules and Settings (banquet.html has Field Mapping + Library only) */
const hasRules = Boolean(setup.projectNode);

let nodes = new Map([['project', { scope: 'project', title: setup.projectNode?.textContent.trim() || '', pageId: 'page-1', paragraphIds: [] }]]); // node id → { scope, title, pageId, paragraphIds }
let selectedId = 'project';

/* ---------- Rules: structure tree + preview from the real menu ---------- */

/** Called by showView('rules') in app.js. Rebuilt each time so mapping edits show up. */
function renderRulesView() {
  setup.previewEmpty.hidden = Boolean(model);
  if (!model) return;
  renderTree(inferStructure());
  renderMenuPages(setup.previewPages);
  updateRuleCounts();
  selectNode(nodes.has(selectedId) ? selectedId : 'project');
}

function renderTree(structure) {
  nodes = new Map([['project', nodes.get('project')]]);
  setup.treePages.textContent = '';

  for (const page of structure) {
    const pageBranch = treeBranch(page.id, 'page', page.title, true);
    nodes.set(page.id, { scope: 'page', title: page.title, pageId: page.id, paragraphIds: [] });

    for (const section of page.sections) {
      const sectionBranch = treeBranch(section.id, 'section', section.title, false);
      nodes.set(section.id, { scope: 'section', title: section.title, pageId: page.id, paragraphIds: section.paragraphIds });

      for (const item of section.items) {
        const leaf = setup.tplTreeLeaf.content.firstElementChild.cloneNode(true);
        fillNode(leaf.querySelector('.structure-tree__node'), item.id, 'item', item.title);
        nodes.set(item.id, { scope: 'item', title: item.title, pageId: page.id, paragraphIds: item.paragraphIds });
        sectionBranch.querySelector('.structure-tree__list').append(leaf);
      }
      pageBranch.querySelector('.structure-tree__list').append(sectionBranch);
    }
    setup.treePages.append(pageBranch);
  }
}

function treeBranch(id, scope, title, open) {
  const branch = setup.tplTreeBranch.content.firstElementChild.cloneNode(true);
  branch.querySelector('.structure-tree__branch').open = open;
  fillNode(branch.querySelector('.structure-tree__node'), id, scope, title);
  return branch;
}

function fillNode(button, id, scope, title) {
  button.dataset.node = id;
  button.dataset.scope = scope;
  button.querySelector('.structure-tree__name').textContent = title;
}

/* ---------- Rules: select a node ---------- */

function selectNode(id) {
  selectedId = id;
  const node = nodes.get(id);

  setup.tree.querySelectorAll('.structure-tree__node').forEach((button) => {
    const selected = button.dataset.node === id;
    button.classList.toggle('structure-tree__node--selected', selected);
    if (selected) {
      // Open the branches above it so it's visible
      for (let d = button.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
      if (button.closest('summary')) button.closest('details').open = true;
    }
  });

  highlightPreview(node);

  setup.rulesScope.textContent = SCOPE_LABELS[node.scope];
  setup.rulesTitle.textContent = node.title;
  setup.projectChecks.hidden = node.scope !== 'project';

  filterRules();
  closeRuleEditor();
}

/** Page: outline the page. Section / item: tint its paragraphs. Project: nothing. */
function highlightPreview(node) {
  const ids = new Set(node.paragraphIds);
  setup.previewPages.querySelectorAll('.menu-page').forEach((page) => {
    page.classList.toggle('menu-page--rule-target', node.scope === 'page' && page.dataset.page === node.pageId);
  });
  setup.previewPages.querySelectorAll('.menu-paragraph').forEach((para) => {
    para.classList.toggle('menu-paragraph--rule-target', ids.has(para.dataset.paragraph));
  });

  const target = node.scope === 'project' ? null
    : node.scope === 'page' ? setup.previewPages.querySelector(`[data-page="${node.pageId}"]`)
    : setup.previewPages.querySelector('.menu-paragraph--rule-target');
  if (target) target.scrollIntoView({ block: node.scope === 'page' ? 'start' : 'center', behavior: 'smooth' });
}

function filterRules() {
  let shown = 0;
  setup.ruleList.querySelectorAll('.rule-card').forEach((card) => {
    const match = card.dataset.node === selectedId;
    card.hidden = !match;
    if (match) shown += 1;
  });
  setup.ruleListEmpty.hidden = shown > 0;
}

/** Keep the count badges in the tree in step with the rule cards. */
function updateRuleCounts() {
  setup.tree.querySelectorAll('.structure-tree__node').forEach((node) => {
    const count = setup.ruleList.querySelectorAll(`.rule-card[data-node="${node.dataset.node}"]`).length;
    let badge = node.querySelector('.rule-count');
    if (!count) { badge?.remove(); return; }
    if (!badge) {
      badge = setup.tplRuleCount.content.firstElementChild.cloneNode(true);
      node.append(badge);
    }
    badge.textContent = count;
  });
}

/* ---------- Rules: rule editor ---------- */

function openRuleEditor() {
  setup.ruleEditor.reset();
  const scopeRadio = setup.ruleEditor.querySelector(`input[name="scope"][value="${nodes.get(selectedId).scope}"]`);
  if (scopeRadio) scopeRadio.checked = true;
  showRuleOptions();
  setup.ruleEditor.hidden = false;
  setup.addRule.hidden = true;
  setup.ruleType.focus();
}

function closeRuleEditor() {
  setup.ruleEditor.hidden = true;
  setup.addRule.hidden = false;
}

function showRuleOptions() {
  setup.ruleOptions.forEach((fs) => { fs.hidden = fs.dataset.ruleOptions !== setup.ruleType.value; });
}

function saveRule(event) {
  event.preventDefault();
  const card = setup.tplRuleCard.content.firstElementChild.cloneNode(true);
  const mode = setup.ruleEditor.querySelector('input[name="org-mode"]:checked').value;
  card.dataset.node = selectedId;
  card.querySelector('.rule-card__type').textContent = setup.ruleType.selectedOptions[0].textContent;
  card.querySelector('.rule-card__summary').textContent = 'New rule (details not summarized in this prototype)';
  card.querySelector('.rule-card__meta').textContent = mode === 'include' ? 'Selected organizations' : 'Excludes selected organizations';
  setup.ruleList.append(card);
  filterRules();
  updateRuleCounts();
  closeRuleEditor();
}

/* ---------- Library: content-type and search filters ---------- */

/** Hide cards (and then empty sections) that don't match. Called by renderLibrary in app.js too. */
function filterLibrary() {
  const kind = setup.libraryKinds.find((r) => r.checked).value;
  const q = setup.librarySearch.value.trim().toLowerCase();
  let total = 0;

  setup.libraryGroups.querySelectorAll('.library-section').forEach((section) => {
    let shown = 0;
    section.querySelectorAll('.library-card').forEach((card) => {
      const match = (kind === 'all' || card.dataset.kind === kind) && (!q || card.textContent.toLowerCase().includes(q));
      card.hidden = !match;
      if (match) shown += 1;
    });
    section.hidden = shown === 0;
    total += shown;
  });
  setup.libraryFilterEmpty.hidden = total > 0 || !setup.libraryGroups.children.length;
}

/* ---------- Events ---------- */

if (hasRules) {
  setup.tree.addEventListener('click', (event) => {
    const button = event.target.closest('.structure-tree__node');
    if (button) selectNode(button.dataset.node);
  });

  setup.addRule.addEventListener('click', openRuleEditor);
  setup.cancelRule.addEventListener('click', closeRuleEditor);
  setup.ruleType.addEventListener('change', showRuleOptions);
  setup.ruleEditor.addEventListener('submit', saveRule);

  setup.addCondition.addEventListener('click', () => {
    const row = setup.conditionList.querySelector('.condition-row').cloneNode(true);
    setup.conditionList.append(row);
  });

  setup.conditionList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="remove-condition"]');
    if (!button || setup.conditionList.children.length === 1) return;
    button.closest('.condition-row').remove();
  });
}

setup.libraryKinds.forEach((radio) => radio.addEventListener('change', filterLibrary));
setup.librarySearch.addEventListener('input', filterLibrary);

/* ---------- Settings ----------
   The nav links are plain anchors, so scrolling is native.
   This only marks the link for the section at the top of the view. */
const settingsView = document.querySelector('.settings-view');
if (settingsView) {
  const settingsForm = settingsView.querySelector('.settings-form');
  const settingsSections = [...settingsView.querySelectorAll('.settings-section')];
  const settingsLinks = [...settingsView.querySelectorAll('.settings-nav__link')];

  function updateSettingsNav() {
    const top = settingsView.getBoundingClientRect().top + 48;
    const atBottom = settingsView.scrollTop + settingsView.clientHeight >= settingsView.scrollHeight - 2;
    let current = settingsSections[0];
    settingsSections.forEach((section) => {
      if (section.getBoundingClientRect().top <= top) current = section;
    });
    if (atBottom) current = settingsSections[settingsSections.length - 1];

    settingsLinks.forEach((link) => {
      const active = link.getAttribute('href') === `#${current.id}`;
      link.classList.toggle('settings-nav__link--active', active);
      if (active) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    });
  }

  settingsView.addEventListener('scroll', updateSettingsNav);

  // Settings doesn't save anywhere in this prototype
  settingsForm.addEventListener('submit', (event) => event.preventDefault());
}
