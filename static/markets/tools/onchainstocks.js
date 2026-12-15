(function () {
      const table = document.getElementById('ocs-table');
      const tbody = table.tBodies[0];
      const headers = Array.from(table.tHead.rows[0].cells);
      const countNote = document.getElementById('ocs-count');
      const state = { provider: null, klass: 'all', type: 'all' };
      function applyFilters() {
        let visible = 0;
        Array.from(tbody.rows).forEach((row) => {
          const show = (state.provider === null || row.dataset.provider === state.provider)
            && (state.klass === 'all' || row.dataset.class === state.klass)
            && (state.type === 'all' || row.dataset.type === state.type);
          row.style.display = show ? '' : 'none';
          if (show) visible += 1;
        });
        countNote.textContent = 'Showing ' + visible + ' of ' + tbody.rows.length + ' listings in this snapshot';
      }
      document.querySelectorAll('.prov-bar').forEach((bar) => bar.addEventListener('click', () => {
        const next = state.provider === bar.dataset.provider ? null : bar.dataset.provider;
        state.provider = next;
        document.querySelectorAll('.prov-bar').forEach((b) =>
          b.setAttribute('aria-pressed', String(b.dataset.provider === next)));
        applyFilters();
      }));
      document.querySelectorAll('.ocs-filters button[data-class]').forEach((chip) => chip.addEventListener('click', () => {
        state.klass = chip.dataset.class;
        document.querySelectorAll('.ocs-filters button[data-class]').forEach((b) =>
          b.setAttribute('aria-pressed', String(b === chip)));
        applyFilters();
      }));
      document.querySelectorAll('.ocs-filters button[data-type]').forEach((chip) => chip.addEventListener('click', () => {
        state.type = chip.dataset.type;
        document.querySelectorAll('.ocs-filters button[data-type]').forEach((b) =>
          b.setAttribute('aria-pressed', String(b === chip)));
        applyFilters();
      }));
      let sortKey = 6, sortDir = -1;
      function applySort() {
        const type = headers[sortKey].dataset.type;
        const rows = Array.from(tbody.rows);
        rows.sort((a, b) => {
          const av = a.cells[sortKey].dataset.sort, bv = b.cells[sortKey].dataset.sort;
          if (type === 'num') {
            const an = av === '' ? -Infinity : parseFloat(av);
            const bn = bv === '' ? -Infinity : parseFloat(bv);
            return sortDir * (an - bn);
          }
          return sortDir * av.localeCompare(bv);
        });
        rows.forEach((row) => tbody.appendChild(row));
        headers.forEach((h, i) => h.setAttribute('aria-sort',
          i === sortKey ? (sortDir === -1 ? 'descending' : 'ascending') : 'none'));
      }
      headers.forEach((header, index) => header.addEventListener('click', () => {
        if (sortKey === index) { sortDir = -sortDir; }
        else { sortKey = index; sortDir = header.dataset.type === 'text' ? 1 : -1; }
        applySort();
      }));
      applyFilters();
    })();
