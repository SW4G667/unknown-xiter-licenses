const MAX_DAYS = 3650;
const MAX_HOURS = MAX_DAYS * 24;
const MAX_BATCH = 50;

export function parseIssueInput(body) {
  const count = body.count === undefined ? 1 : body.count;
  if (!Number.isInteger(count) || count < 1 || count > MAX_BATCH) {
    return { ok: false, error: `Quantidade deve ser um número inteiro entre 1 e ${MAX_BATCH}.` };
  }

  const hasDays = body.days !== undefined;
  const hasHours = body.hours !== undefined;
  if (hasDays === hasHours) {
    return { ok: false, error: "Informe a validade em dias ou em horas (não ambos)." };
  }
  const unit = hasDays ? "days" : "hours";
  const duration = hasDays ? body.days : body.hours;
  const max = hasDays ? MAX_DAYS : MAX_HOURS;
  if (!Number.isInteger(duration) || duration < 1 || duration > max) {
    return { ok: false, error: hasDays
      ? `Validade deve ser de 1 a ${MAX_DAYS} dias.`
      : `Validade deve ser de 1 a ${MAX_HOURS} horas.` };
  }

  const label = typeof body.label === "string" ? body.label.trim() : "";
  if ([...label].length > 80 || label.includes("\u0000")) {
    return { ok: false, error: "Rótulo inválido (máximo 80 caracteres)." };
  }
  return { ok: true, count, duration, unit, label };
}

export const ISSUE_LIMITS = Object.freeze({ maxDays: MAX_DAYS, maxHours: MAX_HOURS, maxBatch: MAX_BATCH });
