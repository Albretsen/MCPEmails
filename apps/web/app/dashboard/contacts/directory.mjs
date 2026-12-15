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
