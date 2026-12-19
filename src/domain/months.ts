// Harcamalar ay ay eşitlenir: sunucu her ayın içeriğinin özetini verir, yalnız özeti değişen aylar yeniden istenir.
export type Month = { month: string; count: number; hash: string }; // month: 2026-12 (UTC)
export type Hashes = Record<string, string>;

const same = (months: Month[], hashes: Hashes, iso: string) => {
  const m = months.find((x) => x.month === iso.slice(0, 7));
  return !!m && hashes[m.month] === m.hash;
};

// Cihazda duran harcamalardan hâlâ geçerli olanlar: özeti değişmemiş ayların kayıtları.
export const keepCurrent = <T extends { date: string }>(months: Month[], hashes: Hashes, saved: T[]): T[] =>
  saved.filter((e) => same(months, hashes, e.date));

// İstenecek ayların parçaları, en yeniden eskiye. Parça en çok ~300 kayıt: uzun geçmişi olan grubun tek cevabı büyümesin.
export function missing(months: Month[], hashes: Hashes, limit = 300): string[][] {
  const parts: string[][] = [];
  let size = 0;
  for (const m of months.filter((x) => hashes[x.month] !== x.hash)) {
    if (parts.length === 0 || size + m.count > limit || parts.at(-1)!.length === 60) {
      parts.push([]);
      size = 0;
    }
    parts.at(-1)!.push(m.month);
    size += m.count;
  }
  return parts;
}
