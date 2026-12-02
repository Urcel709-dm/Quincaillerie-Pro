// Lecture d'un fichier CSV (export d'Excel ou d'un tableur) : séparateur
// détecté, guillemets et retours à la ligne dans les cellules pris en compte.

// Octet de marque d'ordre (BOM) que certains tableurs ajoutent en tête de fichier.
const BOM = String.fromCharCode(0xfeff);

const DELIMITERS = [';', ',', '\t'] as const;

/** Le séparateur le plus fréquent dans la première ligne ; « ; » par défaut (Excel en français). */
export function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  let best: string = ';';
  let bestCount = 0;
  for (const delimiter of DELIMITERS) {
    const count = firstLine.split(delimiter).length - 1;
    if (count > bestCount) {
      best = delimiter;
      bestCount = count;
    }
  }
  return best;
}

export function parseCsv(input: string): string[][] {
  const text = input.startsWith(BOM) ? input.slice(1) : input;
  const delimiter = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;

  const endCell = () => {
    row.push(cell);
    cell = '';
  };
  const endRow = () => {
    endCell();
    // Les lignes entièrement vides (fin de fichier, séparateurs seuls) sont ignorées.
    if (row.some((value) => value.trim() !== '')) rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
    } else if (char === '"' && cell === '') {
      quoted = true;
    } else if (char === delimiter) {
      endCell();
    } else if (char === '\n') {
      endRow();
    } else if (char === '\r') {
      if (text[i + 1] !== '\n') endRow();
    } else {
      cell += char;
    }
  }
  endRow();
  return rows;
}

/** Écrit une cellule : entre guillemets si elle contient un séparateur, un guillemet ou une ligne. */
export function csvCell(value: string): string {
  return /[";\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}
