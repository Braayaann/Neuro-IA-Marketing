export const STATUS = {
  draft: "Preparada",
  calibrating: "Calibrando",
  ready: "Calibrada",
  running: "En curso",
  completed: "Finalizada",
  cancelled: "Cancelada",
};
export const EMO = {
  Alegria: "Alegría",
  Enojo: "Enojo",
  Tristeza: "Tristeza",
  Disgusto: "Disgusto",
  Sorpresa: "Sorpresa",
  Miedo: "Miedo",
  Neutral: "Neutral",
};
export const REASONS = {
  sin_rostro: "No se detecta un rostro",
  varios_rostros: "Debe haber una sola persona",
  ojo_cerrado: "Ojo cerrado",
  apertura_insuficiente: "La cámara apenas distingue la abertura de los ojos",
  ojos_pequenos: "Los ojos se ven demasiado pequeños en la imagen",
  iris_invalido: "Iris no disponible",
  fuera_de_pantalla: "Mirada fuera del área",
  sin_anuncio: "Área sin anuncio",
};
export const fmtDate = (s) =>
  new Date(s).toLocaleDateString("es-CL", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
const secondsFormat = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 });
export const secs = (n) => `${secondsFormat.format(n || 0)} s`;
export const FORM_LIMITS = {
  adTitle: 60,
  studyName: 80,
  accountName: 80,
  adDescription: 500,
  email: 254,
  password: 256,
};
