function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Exports tabular data as a Microsoft Excel (.xls) XML Spreadsheet 2003 file.
 * Preserves UTF-8 symbols (₹) and treats numeric/text cells cleanly without extra npm deps.
 */
export function exportToExcelSheet({
  fileName = 'export.xls',
  sheetName = 'Sheet1',
  columns = [],
  rows = [],
}) {
  const safeSheet = escapeXml(String(sheetName || 'Sheet1').slice(0, 31).replace(/[\\/?*[\]:]/g, ' '));
  const normalizedName = fileName.endsWith('.xls') ? fileName : `${fileName.replace(/\.csv$/i, '')}.xls`;

  const headerXml = columns
    .map((col) => `<Cell ss:StyleID="Header"><Data ss:Type="String">${escapeXml(col.label)}</Data></Cell>`)
    .join('');

  const bodyXml = rows
    .map((row) => {
      const cells = columns
        .map((col) => {
          const raw = typeof col.value === 'function' ? col.value(row) : row?.[col.key];
          const isNumeric = col.type === 'number' && raw !== '' && raw !== null && raw !== undefined && Number.isFinite(Number(raw));
          if (isNumeric) {
            return `<Cell><Data ss:Type="Number">${Number(raw)}</Data></Cell>`;
          }
          return `<Cell><Data ss:Type="String">${escapeXml(raw ?? '')}</Data></Cell>`;
        })
        .join('');
      return `<Row>${cells}</Row>`;
    })
    .join('\n      ');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="Header">
      <Font ss:Bold="1" ss:Color="#0F172A"/>
      <Interior ss:Color="#EFF6FF" ss:Pattern="Solid"/>
      <Borders>
        <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/>
      </Borders>
    </Style>
  </Styles>
  <Worksheet ss:Name="${safeSheet}">
    <Table>
      <Row>${headerXml}</Row>
      ${bodyXml}
    </Table>
  </Worksheet>
</Workbook>`;

  const blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = normalizedName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
