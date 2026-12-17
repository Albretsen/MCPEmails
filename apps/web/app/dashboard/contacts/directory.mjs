export function filterRows(rows, query, book, access) {
  const words = query.normalize('NFKC').trim().toLowerCase().split(/\s+/);
  return rows.filter(row => {
    if (book && row.book !== book) return false;
    if (access && (access === 'edit') !== row.editable) return false;
    const text = (row.name + ' ' + row.email).normalize('NFKC').toLowerCase();
    return words.every(word => text.includes(word));
  });
}

export function cards(rows) {
  const escape = value => value.replace(/[\\;,]/g,'\\$&').replace(/\r\n?|\n/g,'\\n');
  return rows.map(({name,email}) =>
    ['BEGIN:VCARD','VERSION:4.0','FN:' + escape(name || email),'EMAIL:' + escape(email),'END:VCARD',''].join('\r\n')
  ).join('');
}

// Show one copy per multi-key connection in the combined list. Never merge
// people by name or email. A specific key selection always uses its own rows.
export function directoryRows(sources,book,access) {
  if (book) return sources.find(source=>source.id===book)?.rows ?? [];
  const visible=new Map();
  function rank(source) {
    if (source.error) return -1;
    const editable=source.rows.some(row=>row.editable);
    return Number(!source.partial)*2 + Number(access==='read' ? !editable : editable);
  }
  for (const source of sources) {
    const id=source.group ?? source.id;
    const current=visible.get(id);
    if (!current || rank(source)>rank(current)) visible.set(id,source);
  }
  return Array.from(visible.values()).flatMap(source=>source.rows);
}
