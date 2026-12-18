// Konfigurasi figur postur 2D (PRD §8). Ubah angka di sini untuk menyetel pose; tidak perlu menyentuh kode lain.
//
// Konvensi sudut (derajat): 0 = tegak lurus ke atas, positif = condong ke DEPAN (arah figur menghadap).
// Sudut segmen tulang belakang bersifat RELATIF terhadap segmen di bawahnya (pelvis → lumbar → thoracic → neck → head),
// sehingga total kemiringan dada = pelvis + lumbar + thoracic.

export interface Pose {
  /** Kemiringan panggul (dasar tulang belakang) terhadap tegak. */
  pelvis: number;
  /** Punggung bawah, relatif ke pelvis. */
  lumbar: number;
  /** Punggung atas / dada, relatif ke lumbar. */
  thoracic: number;
  /** Leher, relatif ke thoracic. */
  neck: number;
  /** Kepala, relatif ke leher. */
  head: number;
  /** Geser panggul maju(+)/mundur(−) dari atas telapak kaki, dalam unit SVG. */
  hipShift: number;
  /** Lengan atas terhadap arah gravitasi (bukan relatif ke badan): + = tangan ke depan. */
  arm: number;
  /** Tekuk siku (+ = lengan bawah ke depan). */
  elbow: number;
}

export type PoseKey = 'netral' | 'bungkuk' | 'belakang';

export const POSES: Record<PoseKey, Pose> = {
  // Tegak: lengkung alami ringan (lordosis lumbar, kifosis thoracic).
  netral: { pelvis: 0, lumbar: -4, thoracic: 6, neck: -2, head: 0, hipShift: 0, arm: 0, elbow: 8 },
  // Fleksi ke depan ±45° di dada, kepala turun, panggul sedikit mundur untuk keseimbangan.
  bungkuk: { pelvis: 14, lumbar: 14, thoracic: 18, neck: 10, head: 12, hipShift: -10, arm: 4, elbow: 12 },
  // Condong ke belakang ±32° di dada (target awal PRD ±20° kurang terbaca dari jauh), panggul maju, kepala mengimbangi.
  belakang: { pelvis: -8, lumbar: -16, thoracic: -8, neck: 12, head: 6, hipShift: 12, arm: 8, elbow: 10 },
};

/** Opsi voting → pose yang diperagakan figurnya. Opsi tanpa pemetaan memakai pose netral. */
export const OPTION_POSE: Record<string, PoseKey> = {
  bungkuk: 'bungkuk',
  belakang: 'belakang',
};

/** Panjang segmen (unit SVG). Figur berdiri di viewBox 0 0 260 300. */
export const BODY = {
  groundY: 288,
  footX: 115,
  thigh: 57,
  shin: 57,
  foot: 24,
  lumbar: 42,
  thoracic: 58,
  neck: 14,
  headR: 17,
  upperArm: 44,
  forearm: 40,
  /** Bahu: titik pada segmen thoracic (0 = bawah, 1 = atas). */
  shoulderAt: 0.82,
  torsoWidth: 30,
  limbWidth: 13,
  legWidth: 18,
};

/** Siklus animasi (ms): tahan tegak → menuju pose → tahan pose → kembali tegak. */
export const TIMING = {
  holdNeutral: 700,
  toPose: 1300,
  holdPose: 1800,
  toNeutral: 1300,
};
