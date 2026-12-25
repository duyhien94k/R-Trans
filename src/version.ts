/**
 * So sánh phiên bản dạng "0.1.0" theo từng đoạn số (không so chuỗi,
 * vì "0.10.0" > "0.9.0" nhưng so chuỗi thì ngược lại).
 * Trả số âm nếu a < b, 0 nếu bằng, số dương nếu a > b.
 * Đoạn không phải số (vd hậu tố "-beta") được coi như 0.
 */
export function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/i, "").split(".");
  const pb = b.replace(/^v/i, "").split(".");
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const na = parseInt(pa[i] ?? "0", 10) || 0;
    const nb = parseInt(pb[i] ?? "0", 10) || 0;
    if (na !== nb) return na - nb;
  }
  return 0;
}

/** Gói trên mạng có mới hơn bản đã cài không. */
export function hasPackUpdate(installedVersion: string, remoteVersion: string): boolean {
  return compareVersions(remoteVersion, installedVersion) > 0;
}
