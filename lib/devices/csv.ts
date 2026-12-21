// 장비 CSV 글자 → 칸 배열. 새 의존성 없이 RFC 4180 수준만 처리
// - 앞 BOM(U+FEFF) 제거
// - 줄바꿈 CRLF · LF · 단독 CR 모두 줄 끝으로 봄. 큰따옴표 안 줄바꿈 · 구분자는 값의 일부
// - 따옴표 안 "" = 따옴표 1개
// - 구분자는 쉼표 · 세미콜론 · 탭 중 따옴표 밖에서 가장 많이 나온 것(앞 64KB 기준)

export type Delimiter = "," | ";" | "\t";

export function detectDelimiter(text: string): Delimiter {
  const counts: Record<Delimiter, number> = { ",": 0, ";": 0, "\t": 0 };
  let quoted = false;
  const end = Math.min(text.length, 65536);
  for (let i = 0; i < end; i++) {
    const c = text[i];
    if (c === '"') quoted = !quoted;
    else if (!quoted && (c === "," || c === ";" || c === "\t")) counts[c]++;
  }
  // 같으면 쉼표 우선(장비 파일 대부분)
  return (Object.keys(counts) as Delimiter[]).reduce((a, b) => (counts[b] > counts[a] ? b : a), ",");
}

// 줄마다 칸 배열. 완전히 빈 줄은 [""](머리말 뒤 빈 줄 위치 보존용)
export function parseCsv(input: string, delimiter: Delimiter = detectDelimiter(input)): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let i = 0;
  const endRow = () => {
    row.push(field);
    rows.push(row);
    row = [];
    field = "";
  };
  while (i < text.length) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else field += c;
      i++;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = "";
    } else if (c === "\r" || c === "\n") {
      endRow();
      if (c === "\r" && text[i + 1] === "\n") i++;
    } else field += c;
    i++;
  }
  // 마지막 줄에 줄바꿈이 없으면 남은 값으로 한 줄
  if (field !== "" || row.length) endRow();
  return rows;
}
