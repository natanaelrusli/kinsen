/** Equal split of a bill plus extra percent (tax/tip), rounded up so the group never underpays. */
export function splitBill(total: number, people: number, extraPercent: number) {
  const grand = Math.round(total * (1 + extraPercent / 100))
  return { grand, perPerson: people > 0 ? Math.ceil(grand / people) : 0 }
}

/** Annuity loan payment; a 0% rate is a straight division. */
export function loanPayment(principal: number, annualPercent: number, months: number) {
  if (principal <= 0 || months <= 0) return { monthly: 0, total: 0, interest: 0 }
  const r = annualPercent / 100 / 12
  const monthly = Math.round(r === 0 ? principal / months : (principal * r) / (1 - (1 + r) ** -months))
  return { monthly, total: monthly * months, interest: monthly * months - principal }
}

/** Monthly saving needed to reach target from what is already saved. */
export function savingsPerMonth(target: number, saved: number, months: number) {
  const remaining = Math.max(0, target - saved)
  return { remaining, monthly: months > 0 ? Math.ceil(remaining / months) : 0 }
}

export const installmentTenors = [3, 6, 12, 18, 24, 36] as const

/** Flat-rate installment (credit card, paylater, store credit): interest is charged on the full principal for the whole tenor. */
export function installmentPlan(price: number, downPaymentPercent: number, flatAnnualPercent: number, adminFee: number, months: number) {
  const principal = Math.max(0, price - Math.round((price * downPaymentPercent) / 100))
  const interest = Math.round((principal * flatAnnualPercent * months) / 1200)
  const monthly = months > 0 ? Math.ceil((principal + interest) / months) : 0
  const total = monthly * months + adminFee
  return { principal, monthly, total, extra: Math.max(0, total - principal) }
}
